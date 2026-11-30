import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/** Resolve $DSH_HOME the same way the harness does. */
export function dshHome(env = process.env) {
  return env.DSH_HOME && env.DSH_HOME.length > 0
    ? env.DSH_HOME
    : path.join(os.homedir(), '.dsh');
}

/**
 * Tiny atomic JSON store. One file per logical table, writes serialized per
 * file, tmp+rename so a crash never leaves a half-written record.
 *
 * We deliberately avoid @deepseek-ai/dsh-storage-domain here: a third-party
 * bundle that has no runtime dependencies loads reliably from any profile
 * layout (including linked checkouts whose node_modules are not the profile's).
 * The public contract is the same: validated, durable, per-run records.
 */
export class JsonStore {
  constructor(dir) {
    this.dir = dir;
    this.tails = new Map();
    fs.mkdirSync(dir, { recursive: true });
  }

  pathOf(table) {
    return path.join(this.dir, `${table}.json`);
  }

  readSync(table, fallback) {
    const p = this.pathOf(table);
    let text;
    try {
      text = fs.readFileSync(p, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') return fallback;
      throw error;
    }
    try {
      const value = JSON.parse(text);
      return value ?? fallback;
    } catch {
      // Corrupted state must never brick plugin loading: keep the evidence and start clean.
      try {
        fs.renameSync(p, `${p}.corrupt-${Date.now()}`);
      } catch {
        // ignore secondary failures
      }
      return fallback;
    }
  }

  writeSync(table, value) {
    const p = this.pathOf(table);
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(tmp, p);
  }

  async read(table, fallback) {
    return this.serialize(table, () => this.readSync(table, fallback));
  }

  async write(table, value) {
    return this.serialize(table, () => { this.writeSync(table, value); return value; });
  }

  /** Serialize read-modify-write cycles on one table. */
  serialize(table, fn) {
    const prev = this.tails.get(table) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    this.tails.set(table, run.then(() => undefined, () => undefined));
    return run;
  }
}

export function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
