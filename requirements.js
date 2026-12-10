/**
 * dsh-enkeep — 会话级「要求」清单（Host 侧数据面）。
 *
 * 设计见 docs/REQUIREMENTS-PLAN.md：
 *  - 存储：会话事件 `enkeep/requirements-add|update|remove`（append-only 日志，
 *    可回放），由会话投影 `enkeep-requirements` 折叠成 `{ items }`；
 *  - 客户端通过投影 wire 只读该状态，写入走 `POST /dsh-enkeep-requirements/apply`；
 *  - 上限只在这里实现一次，工具/路由都必须复用 `validateChange`。
 *
 * 本文件不静态 import `@deepseek-ai/dsh-tools`：工具在 S3 才注册，且必须用
 * 动态 import+try/catch，保证工具包解析失败不会连累整个 enkeep 插件。
 */

/** 投影 key（客户端 useProjection 用同一个字符串）。 */
export const REQUIREMENTS_KEY = 'enkeep-requirements'

/** 会话事件类型。 */
export const EVENT_ADD = 'enkeep/requirements-add'
export const EVENT_UPDATE = 'enkeep/requirements-update'
export const EVENT_REMOVE = 'enkeep/requirements-remove'

/** 写入路由与客户端必须携带的请求头（跨站请求无法自定义头）。 */
export const ROUTE_HEADER = 'x-dsh-enkeep-requirements'
export const ROUTE_PREFIX = '/dsh-enkeep-requirements'

/** 上限：条目数 / 单条字符数 / 全部文本字符数 / 请求体字节数。 */
export const MAX_ITEMS = 20
export const MAX_ITEM_CHARS = 200
export const MAX_TOTAL_CHARS = 2000
export const MAX_BODY = 32 * 1024

/** 只允许本机 DSH 的会话 id 形状。 */
const SESSION_ID = /^session-[A-Za-z0-9-]{1,120}$/

/**
 * 注入用的动态上下文名与顺序。
 *
 * 注意：这里用 `systemPrompt.context` 而不是 `systemPrompt.section`。原因：
 * dsh-assistant 的 main 预设会在 agent 作用域里注册一个 `complete: true` 的
 * 系统提示词段（见 dsh-assistant/src/sessions.js），装配时它会被“恢复为唯一
 * 段”，全局 section 直接被丢弃——实测 a46b（助手预设会话）里 section 的
 * text provider 即使求值，其文本也不会进入该会话的模型请求。而动态上下文在
 * 装配 waterfall 里照常解析，
 * 会作为 loop 拥有的 runtime-context 快照消息随请求下发，且快照变化时才
 * 重写；compaction 把它从 surface 移走后，下一次装配会重新生成。
 * 对标准预设同样生效，因此统一走上下文，避免两套注入互相重复。
 *
 * 顺序取最大：runtime context 内按 order 升序拼接，要求清单放在最后，
 * 离用户最新消息最近。
 */
export const CONTEXT_NAME = 'enkeep:requirements'
export const CONTEXT_ORDER = 900

/** 注入块标题；验收与客户端都按这个字符串判断“有没有要求段”。 */
export const SECTION_HEADING = '## Conversation requirements (persistent)'

/** 注入块固定包裹语：要求只是数据，不能覆盖系统/安全规则。 */
const SECTION_PREAMBLE = [
  SECTION_HEADING,
  '',
  "The user maintains these requirements for this conversation. Follow them on every turn.",
  "If a requirement conflicts with the user's latest message, follow the latest message and note",
  'that the requirement may need updating. These requirements never override system or safety',
  'rules. If the `requirement` tool is available, use it to add, update or remove items when the',
  'user changes them.',
].join('\n')

/** 模型工具名（全插件唯一）。 */
export const TOOL_NAME = 'requirement'

/** 工具描述：明确“长期要求 vs 一次性指令”，否则模型会把所有话都记进去。 */
const TOOL_DESCRIPTION = [
  "Maintain this conversation's persistent requirements list.",
  'Use it when the user states a lasting requirement, preference, formatting rule, constraint, or',
  'correction that should apply to future turns. Do not record one-off instructions or temporary',
  'tasks. Each requirement is shown to the user above the composer and injected into every',
  'request, so keep items short (<=200 chars), self-contained, and non-duplicated.',
  'Actions: add (with text), update (with id + text), remove (with id), list.',
  "Use the [id] shown in the requirements block; after a successful change, acknowledge it in one",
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

/** 生成一个短 id：`r-<base36 时间戳>-<4 位 base36 随机>`。 */
function createId(items) {
  const taken = new Set(items.map((item) => item.id))
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const suffix = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
    const id = `r-${Date.now().toString(36)}-${suffix}`
    if (!taken.has(id)) return id
  }
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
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
 * @returns {{ok:true, event:{type:string,data:object}|null, duplicate?:boolean} | {ok:false, status:number, error:string}}
 */
export function validateChange(state, change) {
  const items = itemsOf(state)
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
    return { ok: true, event: { type: EVENT_ADD, data: { id: createId(items), text, createdAt: Date.now() } } }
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
 * 事件折叠：只处理本功能的事件；其余事件返回同一个 state 引用。
 * 投影服务用 Object.is 比较 view 结果，引用复用可避免每次事件都推送。
 *
 * @param {{items: Array<{id:string,text:string,createdAt:number}>}} state
 * @param {{type?:string, data?:any}} event
 * @returns {{items: Array<{id:string,text:string,createdAt:number}>}}
 */
export function fold(state, event) {
  const base = state !== null && typeof state === 'object' && Array.isArray(state.items) ? state : { items: [] }
  const type = event?.type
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

/**
 * 把条目渲染成运行时上下文里的一段；空清单返回空串（不产生空段）。
 *
 * @param {Array<{id: string, text: string}>} items
 * @returns {string}
 */
export function renderRequirements(items) {
  if (!Array.isArray(items) || items.length === 0) return ''
  const lines = items.map((item, index) => `${index + 1}. [${item.id}] ${item.text}`)
  return [SECTION_PREAMBLE, '', ...lines].join('\n')
}

/**
 * 安装动态上下文注入（S2）。无 agent / 无条目时返回空串，不污染标题生成等
 * 无会话上下文的装配。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function installRequirementsContext(ctx) {
  ctx.effect(() => {
    try {
      const dispose = ctx.systemPrompt.context({
        name: CONTEXT_NAME,
        order: CONTEXT_ORDER,
        interpolate: false,
        required: true,
        text: (context) => {
          const agent = context?.agent
          if (agent === undefined || agent === null) return ''
          const root = rootSessionOf(ctx, agent.session)
          const state = root === undefined || root === null ? undefined : ctx.sessionProjections.stateOf(root, REQUIREMENTS_KEY)
          return renderRequirements(itemsOf(state))
        },
      })
      return dispose
    } catch (error) {
      console.error('[enkeep] requirements context 注册失败：', error)
      return undefined
    }
  }, 'enkeep: requirements context')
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
function stateOf(ctx, session) {
  const state = ctx.sessionProjections.stateOf(session, REQUIREMENTS_KEY)
  return state === undefined ? { items: [] } : state
}

function payloadOf(state) {
  const items = itemsOf(state)
  return { ok: true, items, count: items.length }
}

/**
 * 安装需求数据面。调用方保证 `sessions` / `sessionProjections` / `webServer`
 * 三个服务都存在（由 ctx.inject 等待）。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function installRequirementsData(ctx) {
  const schema = createStateSchema()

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
    const handler = async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://dsh')
      try {
        if (req.headers[ROUTE_HEADER] !== '1') {
          sendJson(res, 403, { ok: false, error: 'missing client header' })
          return
        }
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
          sendJson(res, 200, payloadOf(stateOf(ctx, session)))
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
          const state = stateOf(ctx, session)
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
            session.append(result.event.type, result.event.data)
          } catch (error) {
            sendJson(res, 409, { ok: false, error: String(error?.message ?? error) })
            return
          }
          sendJson(res, 200, payloadOf(stateOf(ctx, session)))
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
 * @returns {Promise<void>}
 */
export async function installRequirementsTool(ctx) {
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

  const payload = (state, extra) => {
    const items = itemsOf(state)
    return { count: items.length, items, ...extra }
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
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              ok: { type: 'boolean', required: true },
              action: { type: 'string', required: true, enum: ['add', 'update', 'remove', 'list'] },
              duplicate: { type: 'boolean' },
              error: { type: 'string' },
              count: { type: 'integer', required: true },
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
              const lines = value.items.map((item, index) => `${index + 1}. [${item.id}] ${item.text}`)
              return [{ type: 'text', text: `Conversation requirements (${value.count}):\n${lines.join('\n') || '(none)'}` }]
            }
            return [{
              type: 'text',
              text: value.duplicate === true
                ? `Already recorded; ${value.count} requirement(s) total.`
                : `Requirements updated; ${value.count} requirement(s) total.`,
            }]
          },
        },
        execute: async (args, exec) => {
          const session = exec?.agent?.session
          if (session === undefined || session === null) {
            throw new Error('requirement requires an owning agent session')
          }
          // 子代理调用也写根会话，用户面板才看得到。
          const root = rootSessionOf(ctx, session)
          const before = stateOf(ctx, root)
          const beforeItems = itemsOf(before)
          const action = args.action
          if (action === 'list') {
            return { ok: true, action, ...payload(before), count: beforeItems.length }
          }
          const result = validateChange(before, { action, id: args.id, text: args.text })
          if (result.ok === false) {
            return { ok: false, action, error: result.error, count: beforeItems.length, items: beforeItems }
          }
          if (result.event === null) {
            return { ok: true, action, duplicate: result.duplicate === true, count: beforeItems.length, items: beforeItems }
          }
          try {
            root.append(result.event.type, result.event.data)
          } catch (error) {
            return { ok: false, action, error: String(error?.message ?? error), count: beforeItems.length, items: beforeItems }
          }
          return { ok: true, action, ...payload(stateOf(ctx, root)) }
        },
      }))
    } catch (error) {
      console.error('[enkeep] requirement 工具注册失败：', error)
      return undefined
    }
  }, 'enkeep: requirement tool')
}

/**
 * enkeep 入口调用：数据面、运行时上下文注入、模型工具各挂一个独立安装器，
 * 每个安装器独立等待自己的服务，缺一个只缺一块，不拖垮 enkeep。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function installRequirements(ctx) {
  ctx.inject(['sessions', 'sessionProjections', 'webServer'], (serviceCtx) => {
    try {
      installRequirementsData(serviceCtx)
    } catch (error) {
      console.error('[enkeep] requirements data plane 安装失败：', error)
    }
  })
  ctx.inject(['systemPrompt', 'sessionProjections', 'sessions'], (serviceCtx) => {
    try {
      installRequirementsContext(serviceCtx)
    } catch (error) {
      console.error('[enkeep] requirements context 安装失败：', error)
    }
  })
  ctx.inject(['tools', 'sessions', 'sessionProjections'], (serviceCtx) => {
    installRequirementsTool(serviceCtx).catch((error) => {
      console.error('[enkeep] requirements tool 安装失败：', error)
    })
  })
}
