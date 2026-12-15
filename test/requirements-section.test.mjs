import assert from 'node:assert/strict'
import test from 'node:test'

import {
  GLOBAL_SECTION_HEADING,
  REQUIREMENTS_KEY,
  SECTION_HEADING,
  SECTION_NAME,
  SECTION_ORDER,
  SESSION_SECTION_HEADING,
  installRequirementsSection,
} from '../requirements.js'

function makeHarness({ sessions = new Map(), states = new Map(), globalItems = [], errors = new Map() } = {}) {
  const sections = []
  const contexts = []
  const global = { items: globalItems }
  const fakeCtx = {
    effect(fn) {
      return fn()
    },
    systemPrompt: {
      section(options) {
        sections.push(options)
        return () => {}
      },
      context(options) {
        contexts.push(options)
        return () => {}
      },
    },
    sessions: {
      get(id) {
        return sessions.get(id)
      },
    },
    sessionProjections: {
      getProjections(session) {
        if (errors.has(session.id)) {
          return { values: {}, meta: {}, error: errors.get(session.id) }
        }
        const state = states.get(session.id)
        return {
          values: state === undefined ? {} : { [REQUIREMENTS_KEY]: state },
          meta: {},
        }
      },
    },
  }
  const store = {
    getItems() {
      return global.items
    },
  }
  installRequirementsSection(fakeCtx, store)
  return { contexts, errors, fakeCtx, global, sections, sessions, states }
}

function textOf(harness, context = {}) {
  return harness.sections[0].text(context)
}

function countHeading(text) {
  return text.split(SECTION_HEADING).length - 1
}

test('registers exactly one section and no context', () => {
  const harness = makeHarness()

  assert.equal(harness.sections.length, 1)
  assert.equal(harness.contexts.length, 0)

  const section = harness.sections[0]
  assert.equal(SECTION_NAME, 'enkeep:requirements')
  assert.equal(SECTION_ORDER, 9500)
  assert.equal(section.name, 'enkeep:requirements')
  assert.equal(section.order, 9500)
  assert.equal(section.interpolate, false)
  assert.equal(typeof section.text, 'function')
  assert.equal(Object.hasOwn(section, 'required'), false)
})

test('returns empty text without an agent', () => {
  const harness = makeHarness()

  assert.equal(textOf(harness), '')
})

test('renders global-only requirements', () => {
  const session = { id: 'session-global', header: { origin: 'main' } }
  const harness = makeHarness({
    sessions: new Map([[session.id, session]]),
    globalItems: [{ id: 'g-1', text: 'global rule' }],
  })

  const text = textOf(harness, { agent: { session } })
  assert.equal(countHeading(text), 1)
  assert.ok(text.includes(GLOBAL_SECTION_HEADING))
  assert.equal(text.includes(SESSION_SECTION_HEADING), false)
})

test('renders session-only requirements', () => {
  const session = { id: 'session-only', header: { origin: 'main' } }
  const harness = makeHarness({
    sessions: new Map([[session.id, session]]),
    states: new Map([[session.id, { items: [{ id: 'r-1', text: 'session rule' }] }]]),
  })

  const text = textOf(harness, { agent: { session } })
  assert.equal(countHeading(text), 1)
  assert.ok(text.includes(SESSION_SECTION_HEADING))
  assert.equal(text.includes(GLOBAL_SECTION_HEADING), false)
})

test('renders both scopes in global then session order', () => {
  const session = { id: 'session-both', header: { origin: 'main' } }
  const harness = makeHarness({
    sessions: new Map([[session.id, session]]),
    states: new Map([[session.id, { items: [{ id: 'r-1', text: 'session rule' }] }]]),
    globalItems: [{ id: 'g-1', text: 'global rule' }],
  })

  const text = textOf(harness, { agent: { session } })
  assert.equal(countHeading(text), 1)
  assert.ok(text.indexOf(GLOBAL_SECTION_HEADING) < text.indexOf(SESSION_SECTION_HEADING))
  assert.match(text, /g-1/)
  assert.match(text, /r-1/)
})

test('deduplicates global text already present in the session scope', () => {
  const session = { id: 'session-dedupe', header: { origin: 'main' } }
  const harness = makeHarness({
    sessions: new Map([[session.id, session]]),
    states: new Map([[session.id, { items: [{ id: 'r-1', text: 'same rule' }] }]]),
    globalItems: [{ id: 'g-1', text: 'same rule' }],
  })

  const text = textOf(harness, { agent: { session } })
  assert.match(text, /r-1/)
  assert.doesNotMatch(text, /g-1/)
  assert.equal((text.match(/same rule/g) ?? []).length, 1)
})

test('returns empty text when both scopes are empty', () => {
  const session = { id: 'session-empty', header: { origin: 'main' } }
  const harness = makeHarness({ sessions: new Map([[session.id, session]]) })

  assert.equal(textOf(harness, { agent: { session } }), '')
})

test('preserves literal special characters', () => {
  const session = { id: 'session-special', header: { origin: 'main' } }
  const special = 'keep {{name}} `code` #tag 😀'
  const harness = makeHarness({
    sessions: new Map([[session.id, session]]),
    states: new Map([[session.id, { items: [{ id: 'r-1', text: special }] }]]),
  })

  const text = textOf(harness, { agent: { session } })
  assert.match(text, /\{\{name\}\}/)
  assert.match(text, /`code`/)
  assert.match(text, /#tag/)
  assert.match(text, /😀/)
})

test('uses the root session for a subagent', () => {
  const root = { id: 'root', header: { origin: 'main' } }
  const child = { id: 'child', header: { origin: 'subagent', parentSession: 'root' } }
  const harness = makeHarness({
    sessions: new Map([
      ['root', root],
      ['child', child],
    ]),
    states: new Map([['root', { items: [{ id: 'r-root', text: 'root rule' }] }]]),
  })

  const text = textOf(harness, { agent: { session: child } })
  assert.match(text, /r-root/)
  assert.match(text, /root rule/)
})

test('falls back to the current session when the parent is unavailable', () => {
  const child = { id: 'orphan', header: { origin: 'subagent', parentSession: 'missing' } }
  const harness = makeHarness({
    sessions: new Map([[child.id, child]]),
    states: new Map([[child.id, { items: [{ id: 'r-orphan', text: 'orphan rule' }] }]]),
    globalItems: [{ id: 'g-1', text: 'global rule' }],
  })

  const text = textOf(harness, { agent: { session: child } })
  assert.match(text, /r-orphan/)
  assert.match(text, /g-1/)
})

test('re-reads projection and global state without re-registering', () => {
  const session = { id: 'session-dynamic', header: { origin: 'main' } }
  const harness = makeHarness({ sessions: new Map([[session.id, session]]) })

  harness.states.set(session.id, { items: [{ id: 'r-1', text: 'first' }] })
  const first = textOf(harness, { agent: { session } })
  assert.match(first, /first/)

  harness.states.set(session.id, { items: [{ id: 'r-1', text: 'second' }] })
  harness.global.items = [{ id: 'g-1', text: 'new global' }]
  const second = textOf(harness, { agent: { session } })
  assert.match(second, /second/)
  assert.match(second, /g-1/)
  assert.doesNotMatch(second, /first/)
  assert.equal(harness.sections.length, 1)
})

test('rethrows a projection error, including falsy thrown values', () => {
  const session = { id: 'session-error', header: { origin: 'main' } }
  const harness = makeHarness({
    sessions: new Map([[session.id, session]]),
    errors: new Map([[session.id, 0]]),
  })

  let thrown
  try {
    textOf(harness, { agent: { session } })
  } catch (error) {
    thrown = error
  }
  assert.equal(thrown, 0)
})
