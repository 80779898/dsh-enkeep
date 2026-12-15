/**
 * dsh-enkeep — 「要求」清单（Host 侧数据面，双域）。
 *
 * 设计见 docs/REQUIREMENTS-SCOPES-PLAN.md 与 docs/REQUIREMENTS-SCOPES-IMPLEMENTATION-PLAN.md：
 *  - 当前对话：插件记录 `plugin:enkeep/requirements-add|update|remove`（append-only
 *    日志，可回放），由会话投影 `enkeep-requirements` 折叠成 `{ items }`；
 *  - 全局：独立文件 `$DSH_HOME/dsh-enkeep-requirements.json`，原子写 + 串行写，
 *    安装时同步读入内存快照（注入是同步函数，不能 await）；
 *  - 客户端通过投影 wire 只读会话状态，写入走 `POST /dsh-enkeep-requirements/apply`；
 *    全局走 `GET/POST /dsh-enkeep-requirements/global[/apply]`；
 *  - 上限只在这里实现一次，工具/路由都必须复用 `validateChange`。
 *
 * ⚠️ 会话事件必须走 `appendPluginRecord`（不是 `session.append`）。
 * 原因：DSH 的会话日志读取路径只接受"已知类型"或"带 `ignorable: true`"的事件
 * （见 dsh-session-persistence 的 validateStoredEvents）。`Session.append()` 构造
 * 信封时不会写 `ignorable`，用它写插件私有类型会让日志在**下次重启读取时**
 * 直接抛 `SessionQueryError: ... unknown to this harness and not marked ignorable`，
 * 该会话历史打不开，并连带让会话列表 observe 失败、新建会话也失败。
 * `appendPluginRecord()` 会强制写入 `ignorable: true` 并校验 `plugin:` 命名空间，
 * 是插件私有状态的唯一正确通道。
 * 0.3 起该函数由 `@deepseek-ai/dsh-session-store` 导出，`@deepseek-ai/dsh-session`
 * 不再提供；见升级指南 session-store-package。
 *
 * ⚠️ 读取侧**不能**用 `pluginRecordOf()`：它要求类型满足插件记录正则（必须带
 * `plugin:` 前缀），而阶段 0 数据修补只给旧日志补了 `ignorable: true`、类型仍是
 * 修复前的 `enkeep/requirements-*`（v4 日志不经 V3→V4 的 `plugin:` 重命名）。
 * 用 `pluginRecordOf()` 读这些事件恒为 `undefined`，会导致旧会话的需求条目集体消失。
 * 因此读取侧用本文件的 `kindOf()` 做新旧类型归一化。
 *
 * 本文件不静态 import `@deepseek-ai/dsh-tools`：工具必须用动态 import+try/catch，
 * 保证工具包解析失败不会连累整个 enkeep 插件。
 */

import { readFileSync, existsSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'


/** 投影 key（客户端 useProjection 用同一个字符串）。 */
export const REQUIREMENTS_KEY = 'enkeep-requirements'

/**
 * 会话事件类型。
 *
 * 必须落在 `plugin:` 命名空间（内核正则
 * `/^plugin:[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/u`），
 * 且只能通过 `appendPluginRecord` 写入，见文件头注释。
 */
export const EVENT_ADD = 'plugin:enkeep/requirements-add'
export const EVENT_UPDATE = 'plugin:enkeep/requirements-update'
export const EVENT_REMOVE = 'plugin:enkeep/requirements-remove'

/** 历史事件类型（修复前写入的错误形态）。仅用于 fold 兼容旧日志。 */
const LEGACY_EVENT_ADD = 'enkeep/requirements-add'
const LEGACY_EVENT_UPDATE = 'enkeep/requirements-update'
const LEGACY_EVENT_REMOVE = 'enkeep/requirements-remove'

/** 写入路由与客户端必须携带的请求头；0.3 路由默认要求认证并限 owner Peer，此头只是防跨站的附加约束。 */
export const ROUTE_HEADER = 'x-dsh-enkeep-requirements'
export const ROUTE_PREFIX = '/dsh-enkeep-requirements'

/** 全局要求文件名（放在 `$DSH_HOME`，与词库文件同级）。 */
export const GLOBAL_FILE_NAME = 'dsh-enkeep-requirements.json'
export const GLOBAL_FILE_VERSION = 1
export const GLOBAL_ID_PREFIX = 'g-'
export const SESSION_ID_PREFIX = 'r-'


/** 上限：条目数 / 单条字符数 / 全部文本字符数 / 请求体字节数。 */
export const MAX_ITEMS = 20
export const MAX_ITEM_CHARS = 200
export const MAX_TOTAL_CHARS = 2000
export const MAX_BODY = 32 * 1024

/** 只允许本机 DSH 的会话 id 形状。 */
const SESSION_ID = /^session-[A-Za-z0-9-]{1,120}$/

/**
 * 注入用的系统提示词 section 名与顺序。
 *
 * 要求必须每轮都出现在系统提示词里，且不能因为要求变化产生新的
 * runtime-context 快照；因此使用 `systemPrompt.section`，而不是 context。
 * section 的 text 函数在每次装配时同步读取会话投影与全局快照，两域都空
 * 时返回空串，由 `renderPrompt` 过滤掉空段。
 *
 * order 取 9500：位于工具说明之后、`STRUCTURED_OUTPUT`（9900）之前，
 * 靠近系统提示词尾部；要求变化只影响该位置之后的缓存。
 */
export const SECTION_NAME = 'enkeep:requirements'
export const SECTION_ORDER = 9500

/** 注入块标题；验收按这个字符串判断“有没有要求段”。 */
export const SECTION_HEADING = '## Requirements (persistent)'

export const GLOBAL_SECTION_HEADING = 'Global (all conversations):'
export const SESSION_SECTION_HEADING = 'This conversation:'

/** 注入块固定包裹语：要求只是数据，不能覆盖系统/安全规则。 */
const SECTION_PREAMBLE = [
  SECTION_HEADING,
  '',
  'The user maintains these requirements across conversations (global) and for this conversation.',
  'Follow them on every turn. Priority when rules conflict: the latest user message, then this',
  "conversation's requirements, then the global requirements. These requirements never override",
  'system or safety rules. If the `requirement` tool is available, use it to add, update or remove',
  'items when the user changes them.',
].join('\n')

/** 模型工具名（全插件唯一）。 */
export const TOOL_NAME = 'requirement'

/** 工具描述：明确“长期要求 vs 一次性指令”，以及全局/当前两域的分工。 */
const TOOL_DESCRIPTION = [
  'Maintain the persistent requirements list.',
  'Use it when the user states a lasting requirement, preference, formatting rule, constraint, or',
  'correction that should apply to future turns. Do not record one-off instructions or temporary',
  'tasks. Requirements are injected into every request, so keep items short (<=200 chars),',
  'self-contained, and non-duplicated.',
  "Scopes: scope=session (default) stores the requirement for this conversation only; scope=global",
  'stores it for every conversation and should be used for cross-conversation rules. Global items',
  'can only be changed from the root conversation (subagents must use scope=session).',
  'Actions: add (with text), update (with id + text), remove (with id), list (both scopes; pass',
  'scope to filter). When rules conflict: latest user message > this conversation > global.',
  'Use the [id] shown in the requirements block; after a successful change, acknowledge it in one',
  'short sentence.',
].join('\n')

/**
 * 归一化要求文本：去控制字符、空白折叠为单个半角空格、去首尾空白。
 * 非字符串一律视为空串（由调用方拒绝）。
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeText(value) {
  if (typeof value !== 'string') return ''
  let out = ''
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    out += code < 0x20 || code === 0x7f ? ' ' : ch
  }
  return out.replace(/\s+/gu, ' ').trim()
}

/** 生成一个短 id：`<prefix><base36 时间戳>-<4 位 base36 随机>`；全局用 `g-`，会话用 `r-`。 */
function createId(items, prefix = SESSION_ID_PREFIX) {
  const taken = new Set(items.map((item) => item.id))
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const suffix = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
    const id = `${prefix}${Date.now().toString(36)}-${suffix}`
    if (!taken.has(id)) return id
  }
  return `${prefix}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 状态只接受 `{ items: Array<{id,text,createdAt}> }`；用于投影 schema 适配。 */
function normalizeState(value) {
  if (value === null || typeof value !== 'object' || !Array.isArray(value.items)) {
    throw new Error('invalid requirements state: expected { items: [] }')
  }
  const items = value.items.map((item, index) => {
    if (item === null || typeof item !== 'object') {
      throw new Error(`invalid requirements state: item ${index} is not an object`)
    }
    if (typeof item.id !== 'string' || item.id === '') {
      throw new Error(`invalid requirements state: item ${index} has no id`)
    }
    if (typeof item.text !== 'string') {
      throw new Error(`invalid requirements state: item ${index} has no text`)
    }
    return {
      id: item.id,
      text: item.text,
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : 0,
    }
  })
  return { items }
}

/**
 * 会话投影服务要求 schema 具备 `.parse` / `.safeParse`；这里用最小适配器，
 * 避免为了一个 schema 给插件加 `zod` 依赖。
 */
function createStateSchema() {
  return {
    parse: normalizeState,
    safeParse(value) {
      try {
        return { success: true, data: normalizeState(value) }
      } catch (error) {
        return { success: false, error }
      }
    },
  }
}

/** 取状态里的条目列表（容忍 undefined / 损坏的外来状态）。 */
export function itemsOf(state) {
  return state !== null && typeof state === 'object' && Array.isArray(state.items) ? state.items : []
}

/** 文本总长（按 UTF-16 长度计，与单条上限一致）。 */
function totalChars(items) {
  return items.reduce((sum, item) => sum + item.text.length, 0)
}

/**
 * 校验一次写操作并产出要 append 的事件。路由与工具共用，禁止旁路。
 *
 * @param {{items: Array<{id:string,text:string,createdAt:number}>}|undefined} state
 * @param {{action:string, text?:unknown, id?:unknown}} change
 * @param {{idPrefix?: string}} [options]
 * @returns {{ok:true, event:{type:string,data:object}|null, duplicate?:boolean} | {ok:false, status:number, error:string}}
 */
export function validateChange(state, change, options = {}) {
  const items = itemsOf(state)
  const idPrefix = typeof options?.idPrefix === 'string' && options.idPrefix !== '' ? options.idPrefix : SESSION_ID_PREFIX
  const action = change?.action
  if (action === 'add') {
    const text = normalizeText(change?.text)
    if (text === '') return { ok: false, status: 400, error: 'text is required' }
    if (text.length > MAX_ITEM_CHARS) {
      return { ok: false, status: 409, error: `text too long (max ${MAX_ITEM_CHARS} chars)` }
    }
    if (items.some((item) => item.text === text)) return { ok: true, event: null, duplicate: true }
    if (items.length >= MAX_ITEMS) {
      return { ok: false, status: 409, error: `too many requirements (max ${MAX_ITEMS})` }
    }
    if (totalChars(items) + text.length > MAX_TOTAL_CHARS) {
      return { ok: false, status: 409, error: `requirements text too long (max ${MAX_TOTAL_CHARS} chars)` }
    }
    return { ok: true, event: { type: EVENT_ADD, data: { id: createId(items, idPrefix), text, createdAt: Date.now() } } }
  }
  if (action === 'update') {
    const id = typeof change?.id === 'string' ? change.id : ''
    const current = items.find((item) => item.id === id)
    if (current === undefined) return { ok: false, status: 409, error: 'requirement not found' }
    const text = normalizeText(change?.text)
    if (text === '') return { ok: false, status: 400, error: 'text is required' }
    if (text.length > MAX_ITEM_CHARS) {
      return { ok: false, status: 409, error: `text too long (max ${MAX_ITEM_CHARS} chars)` }
    }
    if (items.some((item) => item.id !== id && item.text === text)) {
      return { ok: false, status: 409, error: 'duplicate requirement text' }
    }
    if (totalChars(items) - current.text.length + text.length > MAX_TOTAL_CHARS) {
      return { ok: false, status: 409, error: `requirements text too long (max ${MAX_TOTAL_CHARS} chars)` }
    }
    if (current.text === text) return { ok: true, event: null }
    return { ok: true, event: { type: EVENT_UPDATE, data: { id, text } } }
  }
  if (action === 'remove') {
    const id = typeof change?.id === 'string' ? change.id : ''
    if (!items.some((item) => item.id === id)) {
      return { ok: false, status: 409, error: 'requirement not found' }
    }
    return { ok: true, event: { type: EVENT_REMOVE, data: { id } } }
  }
  return { ok: false, status: 400, error: 'action must be add, update or remove' }
}

/**
 * 归一化事件类型：把新旧两种命名都映射到当前常量。
 *
 * 旧日志里存在修复前写入的 `enkeep/requirements-*`（无 `ignorable` 标记，
 * 已由阶段 0 的数据修补补上标记）；现役写入一律是 `plugin:enkeep/requirements-*`。
 * 折叠时两者等价，这样修补过的旧会话仍能正确回放其中的条目。
 *
 * @param {{type?:string}} event
 * @returns {string} 当前事件常量，或原始 type（非本功能事件）
 */
function kindOf(event) {
  const type = event?.type
  if (type === LEGACY_EVENT_ADD) return EVENT_ADD
  if (type === LEGACY_EVENT_UPDATE) return EVENT_UPDATE
  if (type === LEGACY_EVENT_REMOVE) return EVENT_REMOVE
  return type
}

/**
 * 事件折叠：只处理本功能的事件；其余事件返回同一个 state 引用。
 * 投影服务用 Object.is 比较 view 结果，引用复用可避免每次事件都推送。
 *
 * @param {{items: Array<{id:string,text:string,createdAt:number}>}} state
 * @param {{type?:string, data?:any}} event
 * @returns {{items: Array<{id:string,text:string,createdAt:number}>}}
 */
export function fold(state, event) {
  const base = state !== null && typeof state === 'object' && Array.isArray(state.items) ? state : { items: [] }
  const type = kindOf(event)
  const data = event?.data
  if (type === EVENT_ADD) {
    if (data === null || typeof data !== 'object') return base
    if (typeof data.id !== 'string' || data.id === '' || typeof data.text !== 'string') return base
    if (base.items.some((item) => item.id === data.id)) return base
    return {
      items: [
        ...base.items,
        {
          id: data.id,
          text: data.text,
          createdAt: Number.isFinite(data.createdAt) ? data.createdAt : 0,
        },
      ],
    }
  }
  if (type === EVENT_UPDATE) {
    if (data === null || typeof data !== 'object') return base
    if (!base.items.some((item) => item.id === data.id)) return base
    if (typeof data.text !== 'string') return base
    return {
      items: base.items.map((item) => (item.id === data.id ? { ...item, text: data.text } : item)),
    }
  }
  if (type === EVENT_REMOVE) {
    if (data === null || typeof data !== 'object') return base
    if (!base.items.some((item) => item.id === data.id)) return base
    return { items: base.items.filter((item) => item.id !== data.id) }
  }
  return base
}

/** wire 视图：必须返回同一个 state 引用（见 fold 注释）。 */
export function view(state) {
  return state
}

// ---------------------------------------------------------------------------
// 会话事件写入（唯一的写入通道）
// ---------------------------------------------------------------------------

/** 延迟解析 `@deepseek-ai/dsh-session-store`，解析失败只影响写入、不拖垮插件加载。 */
let sessionStoreModulePromise

/**
 * 取 `appendPluginRecord`（0.3 起由 `@deepseek-ai/dsh-session-store` 导出）。
 *
 * 用动态 import 而不是静态 import：与 `@deepseek-ai/dsh-tools` 同样的取舍，
 * 包解析失败不能让整个 enkeep 插件起不来。
 *
 * 只认具名导出：`@deepseek-ai/dsh-session-store` 是纯 ESM 具名导出模块，没有 default。
 * 不走 `module.default?.` 兜底——那只会拿到另一份模块副本，而 `#appendRecord`
 * 的私有字段访问在跨副本时会抛 `TypeError`。
 *
 * 缓存语义：解析失败（包不在）不缓存，允许下次重试；解析成功但未导出
 * `appendPluginRecord`（内核版本过旧）视为不可恢复，结果保持缓存、不再重试。
 *
 * @returns {Promise<(session: any, type: string, data: any) => number>}
 */
async function loadAppendPluginRecord() {
  if (sessionStoreModulePromise === undefined) {
    sessionStoreModulePromise = import('@deepseek-ai/dsh-session-store').then(
      (module) => {
        const fn = module.appendPluginRecord
        if (typeof fn !== 'function') {
          throw new Error(
            '@deepseek-ai/dsh-session-store does not export appendPluginRecord (DSH 0.3 session store is required)',
          )
        }
        return fn
      },
      (error) => {
        // 仅解析失败不缓存，下次重试
        sessionStoreModulePromise = undefined
        throw error
      },
    )
  }
  return sessionStoreModulePromise
}

/**
 * 把一条要求变更写成插件记录。
 *
 * **只能**走 `appendPluginRecord`：它写入 `ignorable: true` 并强制 `plugin:`
 * 命名空间，读取方（DSH 重启后）遇到未知类型会跳过而不是拒读整份日志。
 * 用 `session.append()` 写插件私有类型会让日志在下次启动时被判定为
 * `SessionQueryError`，见文件头注释。
 *
 * @param {{append?: Function}} session 目标会话（根会话或当前会话）
 * @param {{type: string, data: any}} event `validateChange` 产出的待写事件
 * @returns {Promise<void>}
 */
async function appendRequirementRecord(session, event) {
  const appendPluginRecord = await loadAppendPluginRecord()
  const seq = appendPluginRecord(session, event.type, event.data)
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) {
    throw new Error(`plugin record append returned an invalid sequence: ${String(seq)}`)
  }
}

// ---------------------------------------------------------------------------
// 全局域：$DSH_HOME/dsh-enkeep-requirements.json
// ---------------------------------------------------------------------------

/** DSH home：环境变量优先，退回 ~/.dsh（与 index.js 同一约定）。 */
export function dshHome() {
  return process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
}

/**
 * 0.3 的 WebServer 默认要求认证，且 `route.handler(req, res, peer)` 的第三参
 * 就是准入 Peer（`dsh-host-webserver` 的 `responder.handler(req, res, admission.peer)`）。
 * 本插件的本地管理路由读写 `$DSH_HOME` 下的文件，只允许 owner Peer。
 *
 * 判定口径与 0.3 的 `@deepseek-ai/dsh-typert-protocol` 一致（`principal.kind`）；
 * 这是**唯一实现**，`index.js` 从这里引入，避免两处各写一份而漂移。
 *
 * @param {{ principal?: { kind?: string } } | undefined} peer
 * @returns {boolean}
 */
export function isOwnerPeer(peer) {
  return peer?.principal?.kind === 'owner'
}

/**
 * 归一化全局文件内容：只接受 `{version, rev, updatedAt, items}`；
 * 任何损坏/越界都收敛为空清单，绝不抛（注入是同步路径，不能因坏文件中断）。
 *
 * @param {unknown} raw
 */
export function normalizeGlobalFile(raw) {
  const empty = { version: GLOBAL_FILE_VERSION, rev: 0, updatedAt: 0, items: [] }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return empty
  const rev = Number.isFinite(raw.rev) && raw.rev > 0 ? Math.trunc(raw.rev) : 0
  const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
  const items = []
  if (Array.isArray(raw.items)) {
    for (const item of raw.items) {
      if (items.length >= MAX_ITEMS) break
      if (item === null || typeof item !== 'object') continue
      if (typeof item.id !== 'string' || item.id === '') continue
      if (typeof item.text !== 'string') continue
      const text = normalizeText(item.text)
      if (text === '' || text.length > MAX_ITEM_CHARS) continue
      if (items.some((known) => known.id === item.id)) continue
      if (items.some((known) => known.text === text)) continue
      if (totalChars(items) + text.length > MAX_TOTAL_CHARS) break
      items.push({
        id: item.id,
        text,
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : 0,
      })
    }
  }
  return { version: GLOBAL_FILE_VERSION, rev, updatedAt, items }
}

/**
 * 全局要求存储。
 *  - `getState()/getItems()` 同步读内存快照（注入用）；
 *  - `apply(change)` 异步：复用 `validateChange`（同一套上限/去重）→ 原子写 → 更新快照；
 *    写入用单 promise 链串行，避免并发写交错；
 *  - 文件缺失/损坏 → 空清单 + 一次 warn，不抛。
 *
 * @param {{homeDir?: string, logger?: {warn?: Function}}} [options]
 */
export function createGlobalStore(options = {}) {
  const dir = typeof options.homeDir === 'string' && options.homeDir !== '' ? options.homeDir : dshHome()
  const file = path.join(dir, GLOBAL_FILE_NAME)
  let state = { version: GLOBAL_FILE_VERSION, rev: 0, updatedAt: 0, items: [] }
  let queue = Promise.resolve()
  // Set when the existing file could not be parsed/read. The first successful
  // write then moves the unreadable bytes aside instead of silently replacing
  // them (evidence preservation; a failed rename aborts the write).
  let loadFailed = false

  try {
    if (existsSync(file)) {
      state = normalizeGlobalFile(JSON.parse(readFileSync(file, 'utf8')))
    }
  } catch (error) {
    loadFailed = true
    options.logger?.warn?.('[enkeep] global requirements unreadable, starting empty:', error?.message ?? error)
  }

  const writeNow = async (next) => {
    await mkdir(dir, { recursive: true })
    if (loadFailed) {
      if (existsSync(file)) {
        await rename(file, `${file}.corrupt-${Date.now()}`)
      }
      loadFailed = false
    }
    const tmp = `${file}.tmp`
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    await rename(tmp, file)
  }

  const apply = (change) => {
    const run = queue.then(async () => {
      const current = state
      const result = validateChange(current, change, { idPrefix: GLOBAL_ID_PREFIX })
      if (result.ok === false) return result
      if (result.event === null) {
        return { ok: true, duplicate: result.duplicate === true, state: current }
      }
      const event = result.event
      let items
      if (event.type === EVENT_ADD) items = [...current.items, event.data]
      else if (event.type === EVENT_UPDATE) items = current.items.map((item) => (item.id === event.data.id ? { ...item, text: event.data.text } : item))
      else items = current.items.filter((item) => item.id !== event.data.id)
      const next = { version: GLOBAL_FILE_VERSION, rev: current.rev + 1, updatedAt: Date.now(), items }
      await writeNow(next)
      state = next
      return { ok: true, state: next }
    })
    // 队列吞掉自己的失败，调用方拿 run 的 rejection；下一次写仍会执行。
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  return { file, getState: () => state, getItems: () => state.items, apply }
}


/**
 * 找到会话血缘上的根会话：子代理会话（`header.origin === 'subagent'`）沿
 * `header.parentSession` 上溯；fork 会话（无 origin）事件已随 seed 带入，不再上溯。
 * 父会话不在注册表（已关闭/已归档）时停在当前会话，避免整个装配失败。
 *
 * @param {{sessions: {get(id: string): any}}} ctx
 * @param {{id: string, header?: {origin?: string, parentSession?: string}}} session
 * @returns {any} 根会话（或当前会话）
 */
export function rootSessionOf(ctx, session) {
  let current = session
  const seen = new Set()
  while (current !== undefined && current !== null && !seen.has(current.id)) {
    seen.add(current.id)
    const header = current.header
    if (header === undefined || header === null || header.origin !== 'subagent') return current
    const parentId = header.parentSession
    if (typeof parentId !== 'string' || parentId === '') return current
    const parent = ctx.sessions.get(parentId)
    if (parent === undefined) return current
    current = parent
  }
  return current
}

/** 把一组条目渲染成编号行（1-based，跨段各自编号）。 */
function renderLines(items) {
  return items.map((item, index) => `${index + 1}. [${item.id}] ${item.text}`)
}

/**
 * 把两域合并成一段系统提示词 section 文本；两域都空返回空串（不产生空段）。
 * 去重：同一文本两域都有时只保留“当前对话”那条（会话优先），
 * 与注入里的优先级说明保持一致。
 *
 * @param {Array<{id: string, text: string}>} globalItems
 * @param {Array<{id: string, text: string}>} sessionItems
 * @returns {string}
 */
export function renderRequirements(globalItems, sessionItems) {
  const session = Array.isArray(sessionItems) ? sessionItems : []
  const taken = new Set(session.map((item) => item.text))
  const global = (Array.isArray(globalItems) ? globalItems : []).filter((item) => !taken.has(item.text))
  if (global.length === 0 && session.length === 0) return ''
  const lines = [SECTION_PREAMBLE]
  if (global.length > 0) lines.push('', GLOBAL_SECTION_HEADING, ...renderLines(global))
  if (session.length > 0) lines.push('', SESSION_SECTION_HEADING, ...renderLines(session))
  return lines.join('\n')
}

/**
 * 读取某会话的要求投影值。
 *
 * 0.3 起 `sessionProjections.stateOf(session, key)` 已弃用；`getProjections`
 * 同步返回 `{ values, meta, error? }`。失败时才带 `error` 属性，且抛出值
 * 可能为 falsy，因此用 `'error' in snapshot` 判断并保留旧的 throw 语义。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {any} session
 * @returns {any}
 */
function readProjectionState(ctx, session) {
  const snapshot = ctx.sessionProjections.getProjections(session, [REQUIREMENTS_KEY])
  if (snapshot && 'error' in snapshot) throw snapshot.error
  return snapshot ? snapshot.values[REQUIREMENTS_KEY] : undefined
}

/**
 * 安装系统提示词 section 注入（S2）。无 agent / 两域都空时返回空串，
 * 不污染标题生成等无会话上下文的装配。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof createGlobalStore>} [store]
 */
export function installRequirementsSection(ctx, store) {
  ctx.effect(() => {
    try {
      const dispose = ctx.systemPrompt.section({
        name: SECTION_NAME,
        order: SECTION_ORDER,
        interpolate: false,
        text: (context) => {
          const agent = context?.agent
          if (agent === undefined || agent === null) return ''
          const root = rootSessionOf(ctx, agent.session)
          const state = root === undefined || root === null ? undefined : readProjectionState(ctx, root)
          const global = store?.getItems?.() ?? []
          return renderRequirements(global, itemsOf(state))
        },
      })
      return dispose
    } catch (error) {
      console.error('[enkeep] requirements section 注册失败：', error)
      return undefined
    }
  }, 'enkeep: requirements section')
}

// ---------------------------------------------------------------------------
// 安装：投影 + HTTP 数据面
// ---------------------------------------------------------------------------

/** JSON 响应。 */
function sendJson(res, code, payload) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

/**
 * 读取 JSON 请求体（带上限）。超限时先排空再返回 `{ tooLarge: true }`，
 * 让连接保持可复用（直接 destroy 会让客户端看到连接重置而不是 413）。
 *
 * @returns {Promise<{ tooLarge?: true } | { raw: string }>}
 */
async function readBody(req, limit) {
  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > limit) {
    req.resume()
    return { tooLarge: true }
  }
  const chunks = []
  let size = 0
  let overflow = false
  await new Promise((resolve, reject) => {
    req.on('data', (chunk) => {
      if (overflow) return
      size += chunk.length
      if (size > limit) {
        overflow = true
        req.pause()
        resolve()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', resolve)
    req.on('error', reject)
  })
  if (overflow) {
    req.resume()
    return { tooLarge: true }
  }
  return { raw: Buffer.concat(chunks).toString('utf8') }
}

/** 活会话：`ctx.sessions.get` 只返回内存里的会话；不存在时返回 undefined。 */
function liveSession(ctx, sessionId) {
  return ctx.sessions.get(sessionId)
}

/** 读取某会话当前要求状态；投影缺失时返回空清单。 */
function readRequirementsState(ctx, session) {
  const state = readProjectionState(ctx, session)
  return state === undefined ? { items: [] } : state
}

function payloadOf(state) {
  const items = itemsOf(state)
  return { ok: true, items, count: items.length }
}

/**
 * 安装需求数据面。调用方保证 `sessions` / `sessionProjections` / `webServer`
 * 三个服务都存在（由 ctx.inject 等待）。`store` 为全局域存储，缺失时全局路由
 * 使用空实现（只读空清单、写入返回 500），不影响会话域。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof createGlobalStore>} [store]
 */
export function installRequirementsData(ctx, store) {
  const schema = createStateSchema()
  const globalStore = store ?? {
    getItems: () => [],
    getState: () => ({ items: [], rev: 0, updatedAt: 0 }),
    apply: async () => ({ ok: false, status: 500, error: 'global requirements store unavailable' }),
  }

  ctx.effect(() => ctx.sessionProjections.register({
    key: REQUIREMENTS_KEY,
    stateSchema: schema,
    init: () => ({ items: [] }),
    apply: (state, event) => fold(state, event),
    wire: { viewSchema: schema, view: (state) => view(state) },
    stateVersion: 1,
  }), 'enkeep: requirements projection')

  ctx.effect(() => {
    if (ctx.webServer?.register === undefined) {
      console.error('[enkeep] webServer 不可用：要求清单写入路由未启用。')
      return undefined
    }
    const handler = async (req, res, peer) => {
      // 0.3 的 WebServer 默认要求认证；这些路由读写本地要求文件，只允许 owner Peer。
      if (!isOwnerPeer(peer)) {
        sendJson(res, 403, { ok: false, error: 'owner peer required' })
        return
      }
      const url = new URL(req.url ?? '/', 'http://dsh')
      try {
        if (req.headers[ROUTE_HEADER] !== '1') {
          sendJson(res, 403, { ok: false, error: 'missing client header' })
          return
        }
        // ---- 全局域：独立于会话，不要求 sessionId ----
        if (url.pathname === `${ROUTE_PREFIX}/global`) {
          if ((req.method ?? 'GET') !== 'GET') {
            sendJson(res, 405, { ok: false, error: 'method not allowed' })
            return
          }
          const state = globalStore.getState()
          sendJson(res, 200, { ok: true, items: globalStore.getItems(), count: globalStore.getItems().length, rev: state.rev, updatedAt: state.updatedAt })
          return
        }
        if (url.pathname === `${ROUTE_PREFIX}/global/apply`) {
          if ((req.method ?? 'POST') !== 'POST') {
            sendJson(res, 405, { ok: false, error: 'method not allowed' })
            return
          }
          const body = await readBody(req, MAX_BODY)
          if (body.tooLarge === true) {
            sendJson(res, 413, { ok: false, error: 'body too large' })
            return
          }
          let parsed
          try {
            parsed = body.raw.trim() === '' ? {} : JSON.parse(body.raw)
          } catch {
            sendJson(res, 400, { ok: false, error: 'invalid json' })
            return
          }
          if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
            sendJson(res, 400, { ok: false, error: 'body must be an object' })
            return
          }
          const action = parsed.action
          if (action !== 'add' && action !== 'update' && action !== 'remove') {
            sendJson(res, 400, { ok: false, error: 'action must be add, update or remove' })
            return
          }
          let result
          try {
            result = await globalStore.apply({ action, id: parsed.id, text: parsed.text })
          } catch (error) {
            sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
            return
          }
          if (result.ok === false) {
            sendJson(res, result.status ?? 409, { ok: false, error: result.error })
            return
          }
          const state = result.state
          sendJson(res, 200, { ok: true, items: state.items, count: state.items.length, rev: state.rev, updatedAt: state.updatedAt, duplicate: result.duplicate === true })
          return
        }
        // ---- 当前对话域 ----
        if (url.pathname === `${ROUTE_PREFIX}/state`) {
          if ((req.method ?? 'GET') !== 'GET') {
            sendJson(res, 405, { ok: false, error: 'method not allowed' })
            return
          }
          const sessionId = url.searchParams.get('sessionId') ?? ''
          if (!SESSION_ID.test(sessionId)) {
            sendJson(res, 400, { ok: false, error: 'invalid sessionId' })
            return
          }
          const session = liveSession(ctx, sessionId)
          if (session === undefined) {
            sendJson(res, 404, { ok: false, error: 'session not found' })
            return
          }
          sendJson(res, 200, payloadOf(readRequirementsState(ctx, session)))
          return
        }
        if (url.pathname === `${ROUTE_PREFIX}/apply`) {
          if ((req.method ?? 'POST') !== 'POST') {
            sendJson(res, 405, { ok: false, error: 'method not allowed' })
            return
          }
          const body = await readBody(req, MAX_BODY)
          if (body.tooLarge === true) {
            sendJson(res, 413, { ok: false, error: 'body too large' })
            return
          }
          let parsed
          try {
            parsed = body.raw.trim() === '' ? {} : JSON.parse(body.raw)
          } catch {
            sendJson(res, 400, { ok: false, error: 'invalid json' })
            return
          }
          if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
            sendJson(res, 400, { ok: false, error: 'body must be an object' })
            return
          }
          const sessionId = typeof parsed.sessionId === 'string' ? parsed.sessionId : ''
          if (!SESSION_ID.test(sessionId)) {
            sendJson(res, 400, { ok: false, error: 'invalid sessionId' })
            return
          }
          const action = parsed.action
          if (action !== 'add' && action !== 'update' && action !== 'remove') {
            sendJson(res, 400, { ok: false, error: 'action must be add, update or remove' })
            return
          }
          const session = liveSession(ctx, sessionId)
          if (session === undefined) {
            sendJson(res, 404, { ok: false, error: 'session not found' })
            return
          }
          const state = readRequirementsState(ctx, session)
          const result = validateChange(state, { action, id: parsed.id, text: parsed.text })
          if (result.ok === false) {
            sendJson(res, result.status, { ok: false, error: result.error })
            return
          }
          if (result.event === null) {
            sendJson(res, 200, { ...payloadOf(state), duplicate: result.duplicate === true })
            return
          }
          try {
            await appendRequirementRecord(session, result.event)
          } catch (error) {
            sendJson(res, 409, { ok: false, error: String(error?.message ?? error) })
            return
          }
          sendJson(res, 200, payloadOf(readRequirementsState(ctx, session)))
          return
        }
        sendJson(res, 404, { ok: false, error: 'not found' })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    }
    return ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler })
  }, 'enkeep: requirements routes')
}

/**
 * 安装模型工具 `requirement`（S3）。动态 import `@deepseek-ai/dsh-tools`：工具包
 * 解析失败时只缺工具、记录错误，绝不让整个 enkeep 插件加载失败。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof createGlobalStore>} [store]
 * @returns {Promise<void>}
 */
export async function installRequirementsTool(ctx, store) {
  let defineTool
  try {
    ({ defineTool } = await import('@deepseek-ai/dsh-tools'))
  } catch (error) {
    console.error('[enkeep] requirement 工具加载 @deepseek-ai/dsh-tools 失败：', error)
    return
  }
  if (typeof defineTool !== 'function') {
    console.error('[enkeep] requirement 工具未注册：@deepseek-ai/dsh-tools 未导出 defineTool。')
    return
  }

  const globalStore = store ?? {
    getItems: () => [],
    getState: () => ({ items: [], rev: 0, updatedAt: 0 }),
    apply: async () => ({ ok: false, status: 500, error: 'global requirements store unavailable' }),
  }
  const globalItems = () => globalStore.getItems().map((item) => ({ ...item, scope: 'global' }))
  const sessionItems = (root) => itemsOf(readRequirementsState(ctx, root)).map((item) => ({ ...item, scope: 'session' }))
  const snapshot = (root) => {
    const globals = globalItems()
    const sessions = sessionItems(root)
    return {
      items: [...globals, ...sessions],
      count: globals.length + sessions.length,
      globalCount: globals.length,
      sessionCount: sessions.length,
    }
  }

  ctx.effect(() => {
    try {
      return ctx.tools.register(defineTool({
        name: TOOL_NAME,
        description: TOOL_DESCRIPTION,
        parameters: {
          action: {
            type: 'string',
            required: true,
            enum: ['add', 'update', 'remove', 'list'],
            description: 'add | update | remove | list',
          },
          text: {
            type: 'string',
            description: 'Required for add/update: the requirement text (<=200 chars).',
          },
          id: {
            type: 'string',
            description: 'Required for update/remove: the id shown as [id] in the requirements block.',
          },
          scope: {
            type: 'string',
            enum: ['session', 'global'],
            description: 'session (default) = this conversation; global = every conversation (root agent only).',
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              ok: { type: 'boolean', required: true },
              action: { type: 'string', required: true, enum: ['add', 'update', 'remove', 'list'] },
              scope: { type: 'string', enum: ['session', 'global'] },
              duplicate: { type: 'boolean' },
              error: { type: 'string' },
              count: { type: 'integer', required: true },
              globalCount: { type: 'integer', required: true },
              sessionCount: { type: 'integer', required: true },
              items: {
                type: 'array',
                required: true,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    id: { type: 'string', required: true },
                    text: { type: 'string', required: true },
                    createdAt: { type: 'integer', required: true },
                    scope: { type: 'string', required: true, enum: ['session', 'global'] },
                  },
                },
              },
            },
          },
          render: (args, value) => {
            if (value.ok === false) {
              return [{ type: 'text', text: `requirement ${args.action} failed: ${value.error}` }]
            }
            if (args.action === 'list') {
              const lines = value.items.map((item, index) => `${index + 1}. [${item.id}] (${item.scope}) ${item.text}`)
              return [{
                type: 'text',
                text: `Requirements (${value.globalCount} global / ${value.sessionCount} session):\n${lines.join('\n') || '(none)'}`,
              }]
            }
            return [{
              type: 'text',
              text: value.duplicate === true
                ? `Already recorded; ${value.globalCount} global / ${value.sessionCount} session requirement(s).`
                : `Requirements updated; ${value.globalCount} global / ${value.sessionCount} session requirement(s).`,
            }]
          },
        },
        execute: async (args, exec) => {
          const session = exec?.agent?.session
          if (session === undefined || session === null) {
            throw new Error('requirement requires an owning agent session')
          }
          // 子代理调用也写根会话，用户面板才看得到；全局域只允许根会话修改。
          const root = rootSessionOf(ctx, session)
          const isRoot = root === session && session?.header?.origin !== 'subagent'
          const action = args.action
          const scope = args.scope === 'global' ? 'global' : 'session'

          if (action === 'list') {
            const base = snapshot(root)
            let items = base.items
            if (args.scope === 'global') items = items.filter((item) => item.scope === 'global')
            else if (args.scope === 'session') items = items.filter((item) => item.scope === 'session')
            return {
              ok: true,
              action,
              ...(args.scope === 'global' || args.scope === 'session' ? { scope: args.scope } : {}),
              count: items.length,
              globalCount: base.globalCount,
              sessionCount: base.sessionCount,
              items,
            }
          }

          if (scope === 'global') {
            if (!isRoot) {
              return { ok: false, action, scope, error: 'global requirements can only be edited from the root conversation', ...snapshot(root) }
            }
            let result
            try {
              result = await globalStore.apply({ action, id: args.id, text: args.text })
            } catch (error) {
              return { ok: false, action, scope, error: String(error?.message ?? error), ...snapshot(root) }
            }
            if (result.ok === false) {
              return { ok: false, action, scope, error: result.error, ...snapshot(root) }
            }
            return { ok: true, action, scope, duplicate: result.duplicate === true, ...snapshot(root) }
          }

          const before = readRequirementsState(ctx, root)
          const result = validateChange(before, { action, id: args.id, text: args.text })
          if (result.ok === false) {
            return { ok: false, action, scope, error: result.error, ...snapshot(root) }
          }
          if (result.event === null) {
            return { ok: true, action, scope, duplicate: result.duplicate === true, ...snapshot(root) }
          }
          try {
            await appendRequirementRecord(root, result.event)
          } catch (error) {
            return { ok: false, action, scope, error: String(error?.message ?? error), ...snapshot(root) }
          }
          return { ok: true, action, scope, ...snapshot(root) }
        },
      }))
    } catch (error) {
      console.error('[enkeep] requirement 工具注册失败：', error)
      return undefined
    }
  }, 'enkeep: requirement tool')
}

/**
 * enkeep 入口调用：数据面、系统提示词 section 注入、模型工具各挂一个独立安装器，
 * 每个安装器独立等待自己的服务，缺一个只缺一块，不拖垮 enkeep。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{homeDir?: string}} [options]
 */
export function installRequirements(ctx, options = {}) {
  let store
  try {
    store = createGlobalStore({ homeDir: options?.homeDir, logger: ctx.logger })
  } catch (error) {
    console.error('[enkeep] global requirements store 创建失败：', error)
    store = undefined
  }
  ctx.inject(['sessions', 'sessionProjections', 'webServer'], (serviceCtx) => {
    try {
      installRequirementsData(serviceCtx, store)
    } catch (error) {
      console.error('[enkeep] requirements data plane 安装失败：', error)
    }
  })
  ctx.inject(['systemPrompt', 'sessionProjections', 'sessions'], (serviceCtx) => {
    try {
      installRequirementsSection(serviceCtx, store)
    } catch (error) {
      console.error('[enkeep] requirements section 安装失败：', error)
    }
  })
  ctx.inject(['tools', 'sessions', 'sessionProjections'], (serviceCtx) => {
    installRequirementsTool(serviceCtx, store).catch((error) => {
      console.error('[enkeep] requirements tool 安装失败：', error)
    })
  })
}
