/**
 * dsh-enkeep — durable pinned-state file backend (Host half).
 *
 * Owns `$DSH_HOME/dsh-enkeep-state.json`: the pinned (置顶) session-id list that
 * used to live only in the browser's localStorage. Storing it next to
 * `dsh-enkeep-words.json` makes the list survive cache clears, browser changes
 * and profile switches, and lets every browser see the same value.
 *
 * Design rules (see STATE-PERSISTENCE-PLAN.md §2.3):
 *  - reads NEVER throw: a missing/corrupt/incompatible file degrades to an empty
 *    list plus a warning, because this is derived convenience data, not truth;
 *  - writes are atomic (tmp + rename) so a crash never leaves half a file;
 *  - writes are serialized through one promise chain: concurrent callers land in
 *    call order and the last write wins — they never interleave on disk.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** On-disk schema version. An unknown version is treated as empty (no migration). */
export const STATE_VERSION = 1
/** Hard ceiling so a corrupt/hostile payload can never grow the list unbounded. */
export const PINNED_LIMIT = 500
/** Default file name under DSH_HOME (sibling of dsh-enkeep-words.json). */
export const STATE_FILE = 'dsh-enkeep-state.json'

const EMPTY_STATE = { version: STATE_VERSION, pinned: [], updatedAt: 0 }

/**
 * Normalize one pinned list: keep only non-empty strings, trim, dedupe while
 * preserving first-seen order, and stop at {@link PINNED_LIMIT}.
 * @param {unknown} input
 * @returns {string[]}
 */
export function normalizePinned(input) {
  if (!Array.isArray(input)) return []
  const seen = new Set()
  const out = []
  for (const raw of input) {
    if (typeof raw !== 'string') continue
    const id = raw.trim()
    if (id === '' || seen.has(id)) continue
    seen.add(id)
    out.push(id)
    if (out.length >= PINNED_LIMIT) break
  }
  return out
}

/**
 * Normalize a whole state document.
 * @param {unknown} input
 * @returns {{ version: number, pinned: string[], updatedAt: number }}
 */
export function normalizeState(input) {
  const src = input && typeof input === 'object' ? input : {}
  return {
    version: STATE_VERSION,
    pinned: normalizePinned(src.pinned),
    updatedAt: Number.isFinite(src.updatedAt) ? Math.max(0, Math.trunc(src.updatedAt)) : 0,
  }
}

/**
 * Open the pinned-state store for one DSH home.
 * @param {{ homeDir: string, logger?: { warn?: (msg: string) => void }, fileName?: string }} options
 * @returns {{ read: () => Promise<{version:number,pinned:string[],updatedAt:number}>, write: (pinned: unknown) => Promise<{version:number,pinned:string[],updatedAt:number}>, file: string }}
 */
export function createStateStore({ homeDir, logger, fileName = STATE_FILE }) {
  const file = path.join(homeDir, fileName)
  // One chain for every write: serialization point for concurrent callers.
  let queue = Promise.resolve()

  /**
   * Read the current state. Never throws: any failure degrades to empty.
   * @returns {Promise<{version:number,pinned:string[],updatedAt:number}>}
   */
  async function read() {
    let raw
    try {
      raw = await readFile(file, 'utf8')
    } catch (error) {
      // A brand-new install has no file yet — that is not worth a warning.
      if (error?.code !== 'ENOENT') {
        logger?.warn?.(`[enkeep] pinned state unreadable, treating as empty: ${String(error?.message ?? error)}`)
      }
      return { ...EMPTY_STATE, pinned: [] }
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      logger?.warn?.(`[enkeep] pinned state is not valid JSON, treating as empty: ${String(error?.message ?? error)}`)
      return { ...EMPTY_STATE, pinned: [] }
    }
    if (parsed && parsed.version !== undefined && parsed.version !== STATE_VERSION) {
      logger?.warn?.(`[enkeep] pinned state version ${String(parsed.version)} is not ${STATE_VERSION}, treating as empty`)
      return { ...EMPTY_STATE, pinned: [] }
    }
    return normalizeState(parsed)
  }

  /**
   * Durable write of one pinned list; resolves only after the rename landed.
   * @param {unknown} pinned
   */
  async function writeNow(pinned) {
    const next = {
      version: STATE_VERSION,
      pinned: normalizePinned(pinned),
      updatedAt: Date.now(),
    }
    await mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    await rename(tmp, file)
    return next
  }

  /**
   * Queue one write behind every earlier write (success or failure alike, so a
   * single failed attempt cannot wedge the chain).
   * @param {unknown} pinned
   */
  function write(pinned) {
    queue = queue.then(() => writeNow(pinned), () => writeNow(pinned))
    return queue
  }

  return { read, write, file }
}
