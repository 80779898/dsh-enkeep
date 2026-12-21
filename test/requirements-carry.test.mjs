import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import os from 'node:os'
import path from 'node:path'

import {
  EVENT_ADD,
  EVENT_REMOVE,
  MAX_BODY,
  MAX_TOTAL_CHARS,
  REQUIREMENTS_KEY,
  appendRequirementEvents,
  buildAddEvents,
  buildCarryPlan,
  createGlobalStore,
  handleCarryRequest,
  installRequirementsData,
} from '../requirements.js'

const SOURCE_ID = 'session-source-1'
const TARGET_ID = 'session-target-1'

function item(id, text) {
  return { id, text, createdAt: 0 }
}

function makeCtx({
  sourceItems = [],
  sourceHeader = {},
  currentPreset = 'preset-current',
  includeController = true,
  workspaceList = [{ id: 'ws-1', sessionIds: [SOURCE_ID] }],
} = {}) {
  const sessions = new Map()
  const states = new Map()
  const source = {
    id: SOURCE_ID,
    header: { cwd: 'C:/work/demo', agentPreset: 'preset-initial', ...sourceHeader },
  }
  sessions.set(source.id, source)
  states.set(source.id, { items: sourceItems })

  const createCalls = []
  const sessionController = includeController
    ? {
      async create(request) {
        createCalls.push(request)
        const target = { id: TARGET_ID, header: { cwd: request.cwd ?? 'C:/work/demo' } }
        sessions.set(target.id, target)
        states.set(target.id, { items: [] })
        return { sessionId: target.id }
      },
      async resolveAgent() {
        return { agent: { session: sessions.get(TARGET_ID) } }
      },
    }
    : undefined

  const services = {
    sessionController,
    workspaceRegistry: {
      list: () => workspaceList,
    },
    agentPresets: {
      presetForSession: () => currentPreset,
    },
  }

  const ctx = {
    sessions: { get: (id) => sessions.get(id) },
    sessionProjections: {
      getProjections: (session) => {
        const state = states.get(session.id)
        return {
          values: state === undefined ? {} : { [REQUIREMENTS_KEY]: state },
          meta: {},
        }
      },
    },
    get: (name) => services[name],
  }

  return { ctx, source, sourceItems, sessions, states, createCalls, services }
}

function recordingAppend(states) {
  const calls = []
  const append = async (session, event) => {
    calls.push({ sessionId: session.id, event })
    const current = states.get(session.id) ?? { items: [] }
    if (event.type === EVENT_ADD) {
      states.set(session.id, { items: [...current.items, event.data] })
    } else if (event.type === EVENT_REMOVE) {
      states.set(session.id, { items: current.items.filter((entry) => entry.id !== event.data.id) })
    }
  }
  return { append, calls }
}

function makeGlobalStub(items = []) {
  const state = { version: 1, rev: 1, updatedAt: 1, items }
  const calls = []
  return {
    calls,
    store: {
      getItems: () => state.items,
      getState: () => state,
      apply: async () => ({ ok: false, status: 500, error: 'not used' }),
      addMany: async (texts) => {
        calls.push(texts)
        const added = texts.map((text, index) => item(`g-new-${index}`, text))
        const next = { ...state, rev: state.rev + 1, items: [...state.items, ...added] }
        return { ok: true, copied: added.length, skipped: 0, state: next }
      },
    },
  }
}

function installRouteHarness(options = {}, store = makeGlobalStub().store) {
  const harness = makeCtx(options)
  const routes = []
  harness.ctx.effect = (setup) => setup()
  harness.ctx.sessionProjections.register = () => () => {}
  harness.ctx.webServer = {
    register: (route) => {
      routes.push(route)
      return () => {}
    },
  }
  installRequirementsData(harness.ctx, store)
  return { ...harness, routes, handler: routes[0]?.handler }
}

async function callCarryRoute(handler, {
  method = 'POST',
  headers = {},
  body = '',
  peer = { principal: { kind: 'owner' } },
} = {}) {
  const req = Readable.from(body === '' ? [] : [Buffer.from(body)])
  req.method = method
  req.url = '/dsh-enkeep-requirements/carry'
  req.headers = headers
  let status = 0
  let raw = ''
  const res = {
    writeHead(code) {
      status = code
    },
    end(chunk) {
      raw += chunk === undefined || chunk === null ? '' : String(chunk)
    },
  }
  await handler(req, res, peer)
  return { status, payload: raw === '' ? null : JSON.parse(raw) }
}

test('buildCarryPlan preserves order and skips global/internal duplicates', () => {
  const plan = buildCarryPlan(
    [item('r1', 'one'), item('r2', 'two'), item('r3', 'two'), item('r4', '  '), item('r5', 'three')],
    [item('g1', 'three')],
  )
  assert.deepEqual(plan.texts, ['one', 'two'])
  assert.equal(plan.skipped, 3)
})

test('buildAddEvents validates cumulative limits across entries', () => {
  const state = { items: Array.from({ length: 19 }, (_, index) => item(`r${index}`, 'x')) }
  const plan = buildAddEvents(state, ['a', 'b'])
  assert.equal(plan.ok, false)
  assert.equal(plan.status, 409)

  const long = (index) => `${String(index).padStart(3, '0')}${'x'.repeat(197)}`
  const totalPlan = buildAddEvents({ items: [] }, Array.from({ length: 11 }, (_, index) => long(index)))
  assert.equal(totalPlan.ok, false)
  assert.equal(totalPlan.status, 409)
  assert.ok(11 * long(0).length > MAX_TOTAL_CHARS)
})

test('appendRequirementEvents appends in order and returns count', async () => {
  const events = buildAddEvents({ items: [] }, ['one', 'two']).events
  const states = new Map([[TARGET_ID, { items: [] }]])
  const { append, calls } = recordingAppend(states)
  const result = await appendRequirementEvents({ id: TARGET_ID }, events, append)
  assert.deepEqual(result, { ok: true, appended: 2 })
  assert.equal(calls.length, 2)
  assert.equal(states.get(TARGET_ID).items.length, 2)
})

test('appendRequirementEvents cleans up already appended entries on failure', async () => {
  const events = buildAddEvents({ items: [] }, ['one', 'two', 'three']).events
  const calls = []
  let added = 0
  const append = async (session, event) => {
    calls.push(event)
    if (event.type === EVENT_ADD && ++added === 2) throw new Error('disk full')
  }
  const result = await appendRequirementEvents({ id: TARGET_ID }, events, append)
  assert.equal(result.ok, false)
  assert.equal(result.status, 500)
  const removes = calls.filter((event) => event.type === EVENT_REMOVE)
  assert.equal(removes.length, 1)
  assert.equal(removes[0].data.id, events[0].data.id)
})

test('global addMany writes once, increments rev once, and skips duplicates', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'enkeep-carry-'))
  try {
    const store = createGlobalStore({ homeDir: dir })
    const first = await store.addMany(['one', 'two'])
    assert.equal(first.ok, true)
    assert.equal(first.copied, 2)
    assert.equal(first.state.rev, 1)
    assert.equal(first.state.items.length, 2)
    assert.ok(first.state.items.every((entry) => entry.id.startsWith('g-')))
    assert.equal((await readFile(store.file, 'utf8')).includes('"one"'), true)

    const second = await store.addMany(['one', 'two'])
    assert.equal(second.ok, true)
    assert.equal(second.copied, 0)
    assert.equal(second.skipped, 2)
    assert.equal(store.getState().rev, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('global addMany rejects the whole batch when cumulative limits fail', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'enkeep-carry-'))
  try {
    const store = createGlobalStore({ homeDir: dir })
    const longTexts = Array.from({ length: 11 }, (_, index) => `${String(index).padStart(3, '0')}${'x'.repeat(197)}`)
    const result = await store.addMany(longTexts)
    assert.equal(result.ok, false)
    assert.equal(result.status, 409)
    assert.equal(store.getItems().length, 0)
    assert.equal(store.getState().rev, 0)
    assert.equal(existsSync(store.file), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('global addMany serializes with apply and preserves both operations', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'enkeep-carry-'))
  try {
    const store = createGlobalStore({ homeDir: dir })
    const [batch, single] = await Promise.all([
      store.addMany(['batch-one', 'batch-two']),
      store.apply({ action: 'add', text: 'single' }),
    ])
    assert.equal(batch.ok, true)
    assert.equal(single.ok, true)
    assert.equal(store.getItems().length, 3)
    assert.equal(store.getState().rev, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('handleCarryRequest creates a blank session and copies non-global duplicates', async () => {
  const harness = makeCtx({ sourceItems: [item('r1', 'one'), item('r2', 'two')] })
  const { append, calls } = recordingAppend(harness.states)
  const globalStore = { getItems: () => [item('g1', 'two')], getState: () => ({ items: [] }) }
  const outcome = await handleCarryRequest(
    harness.ctx,
    globalStore,
    { sourceSessionId: SOURCE_ID, mode: 'new-session' },
    { append },
  )

  assert.equal(outcome.status, 200)
  assert.equal(outcome.payload.ok, true)
  assert.equal(outcome.payload.sessionId, TARGET_ID)
  assert.equal(outcome.payload.copied, 1)
  assert.equal(outcome.payload.skipped, 1)
  assert.equal(harness.createCalls.length, 1)
  assert.equal(harness.createCalls[0].workspaceId, 'ws-1')
  assert.equal('cwd' in harness.createCalls[0], false)
  assert.equal(harness.createCalls[0].agentPreset, 'preset-current')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].event.type, EVENT_ADD)
  assert.equal(harness.states.get(TARGET_ID).items[0].text, 'one')
  assert.equal(harness.states.get(SOURCE_ID).items.length, 2)
})

test('handleCarryRequest still creates a blank session when all source items are global', async () => {
  const harness = makeCtx({ sourceItems: [item('r1', 'same')] })
  const { append, calls } = recordingAppend(harness.states)
  const globalStore = { getItems: () => [item('g1', 'same')], getState: () => ({ items: [] }) }
  const outcome = await handleCarryRequest(
    harness.ctx,
    globalStore,
    { sourceSessionId: SOURCE_ID, mode: 'new-session' },
    { append },
  )

  assert.equal(outcome.status, 200)
  assert.equal(outcome.payload.copied, 0)
  assert.equal(outcome.payload.skipped, 1)
  assert.equal(harness.createCalls.length, 1)
  assert.equal(calls.length, 0)
  assert.equal(harness.states.get(TARGET_ID).items.length, 0)
})

test('handleCarryRequest matches a workspace by source cwd before falling back to cwd', async () => {
  const harness = makeCtx({
    sourceItems: [item('r1', 'one')],
    workspaceList: [{ id: 'ws-cwd', path: 'C:\\work\\demo', sessionIds: [] }],
  })
  const { append } = recordingAppend(harness.states)
  const outcome = await handleCarryRequest(
    harness.ctx,
    { getItems: () => [] },
    { sourceSessionId: SOURCE_ID, mode: 'new-session' },
    { append },
  )
  assert.equal(outcome.status, 200)
  assert.equal(harness.createCalls.length, 1)
  assert.equal(harness.createCalls[0].workspaceId, 'ws-cwd')
  assert.equal('cwd' in harness.createCalls[0], false)
})

test('handleCarryRequest rejects empty source before creating a session', async () => {
  const harness = makeCtx({ sourceItems: [] })
  const outcome = await handleCarryRequest(
    harness.ctx,
    { getItems: () => [], getState: () => ({ items: [] }) },
    { sourceSessionId: SOURCE_ID, mode: 'new-session' },
  )
  assert.equal(outcome.status, 409)
  assert.equal(harness.createCalls.length, 0)
})

test('handleCarryRequest rejects invalid mode and subagent sources', async () => {
  const harness = makeCtx({ sourceItems: [item('r1', 'one')] })
  const invalidMode = await handleCarryRequest(harness.ctx, { getItems: () => [] }, {
    sourceSessionId: SOURCE_ID,
    mode: 'sideways',
  })
  assert.equal(invalidMode.status, 400)

  const subagentHarness = makeCtx({ sourceItems: [item('r1', 'one')], sourceHeader: { origin: 'subagent' } })
  const subagent = await handleCarryRequest(subagentHarness.ctx, { getItems: () => [] }, {
    sourceSessionId: SOURCE_ID,
    mode: 'new-session',
  })
  assert.equal(subagent.status, 400)
  assert.equal(subagentHarness.createCalls.length, 0)
})

test('handleCarryRequest returns 501 when session creation is unavailable', async () => {
  const harness = makeCtx({ sourceItems: [item('r1', 'one')], includeController: false })
  const outcome = await handleCarryRequest(harness.ctx, { getItems: () => [] }, {
    sourceSessionId: SOURCE_ID,
    mode: 'new-session',
  })
  assert.equal(outcome.status, 501)
})

test('handleCarryRequest preflight rejects an oversized source without creating', async () => {
  const harness = makeCtx({ sourceItems: [item('r1', 'x'.repeat(201))] })
  const outcome = await handleCarryRequest(harness.ctx, { getItems: () => [] }, {
    sourceSessionId: SOURCE_ID,
    mode: 'new-session',
  })
  assert.equal(outcome.status, 409)
  assert.equal(harness.createCalls.length, 0)
})

test('handleCarryRequest reports target id and cleans up when append fails', async () => {
  const harness = makeCtx({ sourceItems: [item('r1', 'one'), item('r2', 'two')] })
  const calls = []
  let added = 0
  const append = async (session, event) => {
    calls.push(event)
    if (event.type === EVENT_ADD && ++added === 2) throw new Error('append failed')
  }
  const outcome = await handleCarryRequest(
    harness.ctx,
    { getItems: () => [] },
    { sourceSessionId: SOURCE_ID, mode: 'new-session' },
    { append },
  )
  assert.equal(outcome.status, 500)
  assert.equal(outcome.payload.ok, false)
  assert.equal(outcome.payload.sessionId, TARGET_ID)
  assert.equal(calls.filter((event) => event.type === EVENT_REMOVE).length, 1)
})

test('handleCarryRequest global mode uses addMany actual counts', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'enkeep-carry-'))
  try {
    const store = createGlobalStore({ homeDir: dir })
    await store.addMany(['two'])
    const harness = makeCtx({ sourceItems: [item('r1', 'one'), item('r2', 'two')] })
    const outcome = await handleCarryRequest(harness.ctx, store, {
      sourceSessionId: SOURCE_ID,
      mode: 'global',
    })
    assert.equal(outcome.status, 200)
    assert.equal(outcome.payload.ok, true)
    assert.equal(outcome.payload.copied, 1)
    assert.equal(outcome.payload.skipped, 1)
    assert.equal(outcome.payload.count, 2)
    assert.equal(outcome.payload.rev, 2)
    assert.equal(harness.createCalls.length, 0)
    assert.deepEqual(store.getItems().map((entry) => entry.text), ['two', 'one'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('carry route enforces owner peer and client header', async () => {
  const global = makeGlobalStub()
  const { routes, handler } = installRouteHarness({ sourceItems: [item('r1', 'one')] }, global.store)
  assert.equal(routes.length, 1)

  const nonOwner = await callCarryRoute(handler, { peer: { principal: { kind: 'guest' } } })
  assert.equal(nonOwner.status, 403)

  const missingHeader = await callCarryRoute(handler, { headers: {} })
  assert.equal(missingHeader.status, 403)
  assert.equal(global.calls.length, 0)
})

test('carry route validates method, body size, and JSON', async () => {
  const global = makeGlobalStub()
  const { handler } = installRouteHarness({ sourceItems: [item('r1', 'one')] }, global.store)
  const headers = { 'x-dsh-enkeep-requirements': '1' }

  const get = await callCarryRoute(handler, { method: 'GET', headers })
  assert.equal(get.status, 405)

  const tooLarge = await callCarryRoute(handler, {
    headers: { ...headers, 'content-length': String(MAX_BODY + 1) },
  })
  assert.equal(tooLarge.status, 413)

  const invalid = await callCarryRoute(handler, { headers, body: '{' })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.payload.error, 'invalid json')

  const array = await callCarryRoute(handler, { headers, body: '[]' })
  assert.equal(array.status, 400)

  const badMode = await callCarryRoute(handler, {
    headers,
    body: JSON.stringify({ sourceSessionId: SOURCE_ID, mode: 'wat' }),
  })
  assert.equal(badMode.status, 400)
  assert.equal(global.calls.length, 0)
})

test('carry route forwards global mode and returns counts', async () => {
  const global = makeGlobalStub([item('g1', 'one')])
  const { handler } = installRouteHarness({ sourceItems: [item('r1', 'two')] }, global.store)
  const response = await callCarryRoute(handler, {
    headers: { 'x-dsh-enkeep-requirements': '1' },
    body: JSON.stringify({ sourceSessionId: SOURCE_ID, mode: 'global' }),
  })

  assert.equal(response.status, 200)
  assert.equal(response.payload.ok, true)
  assert.equal(response.payload.mode, 'global')
  assert.equal(response.payload.copied, 1)
  assert.equal(response.payload.skipped, 0)
  assert.equal(response.payload.count, 2)
  assert.deepEqual(global.calls, [['two']])
})

test('carry route exposes created session id from RemoteError details', async () => {
  const global = makeGlobalStub()
  const harness = installRouteHarness({ sourceItems: [item('r1', 'one')] }, global.store)
  harness.services.sessionController.create = async () => {
    const error = new Error(
      `session "${TARGET_ID}" was created but could not attach to workspace "ws-1": boom`,
    )
    error.details = { sessionId: TARGET_ID, workspaceId: 'ws-1' }
    throw error
  }

  const response = await callCarryRoute(harness.handler, {
    headers: { 'x-dsh-enkeep-requirements': '1' },
    body: JSON.stringify({ sourceSessionId: SOURCE_ID, mode: 'new-session' }),
  })

  assert.equal(response.status, 409)
  assert.equal(response.payload.ok, false)
  assert.equal(response.payload.sessionId, TARGET_ID)
  assert.ok(response.payload.error.includes(TARGET_ID))
})
