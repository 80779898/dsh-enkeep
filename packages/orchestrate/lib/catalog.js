/**
 * v1 module catalog. Six primitives, engine semantics fixed.
 * Manifest nodes reference `${name}@${version}` and may only narrow, never
 * widen, the capability defaults declared here.
 */

export const MODULES = {
  'core/plan': {
    version: 1,
    input: [],
    output: ['plan'],
    tools: ['read', 'grep', 'glob'],
    params: {
      contextTools: { type: 'array', default: ['read', 'grep', 'glob'] },
      maxStepsHint: { type: 'number', default: 12 },
    },
    failure: 'abort',
  },
  'core/critique': {
    version: 1,
    input: ['plan'],
    output: ['plan', 'issues'],
    tools: ['read', 'grep', 'glob'],
    params: {
      maxRounds: { type: 'number', default: 2 },
      threshold: { type: 'string', default: 'blocker' },
    },
    failure: 'abort',
  },
  'core/gate': {
    version: 1,
    input: ['*'],
    output: ['decision'],
    tools: [],
    params: {
      title: { type: 'string', default: '人工确认' },
      risk: { type: 'string', default: 'low' },
    },
    failure: 'gate',
  },
  'core/execute': {
    version: 1,
    input: ['plan-step'],
    output: ['changes'],
    tools: ['read', 'grep', 'glob', 'edit', 'write', 'bash'],
    params: {
      tools: { type: 'array', default: ['read', 'grep', 'glob', 'edit', 'write', 'bash'] },
      persona: { type: 'string', default: '' },
      maxAttempts: { type: 'number', default: 2 },
      onFail: { type: 'string', default: 'gate' },
      checks: { type: 'array', default: [] },
      expand: { type: 'string', default: '' },
    },
    failure: 'gate',
    expandable: true,
  },
  'core/verify': {
    version: 1,
    input: ['changes'],
    output: ['verdict'],
    tools: [],
    params: {
      checks: { type: 'array', default: [] },
      timeoutMs: { type: 'number', default: 600000 },
      semantic: { type: 'boolean', default: false },
    },
    failure: 'gate',
  },
  'core/report': {
    version: 1,
    input: ['verdict'],
    output: ['report'],
    tools: [],
    params: {
      includeRisks: { type: 'boolean', default: true },
    },
    failure: 'abort',
  },
};

export const MODULE_NAMES = Object.keys(MODULES);

/** Tools the engine is willing to hand to step agents (no orchestration tools). */
export const ALLOWED_STEP_TOOLS = new Set([
  'read', 'grep', 'glob', 'edit', 'write', 'bash',
  'pwsh', 'str_replace', 'web_search', 'web_fetch', 'todo', 'present',
  'apply_patch', 'ls', 'find', 'search',
]);

export const ORCHESTRATE_TOOLS = [
  'orchestrate_compose',
  'orchestrate_save',
  'orchestrate_run',
  'orchestrate_control',
  'orchestrate_status',
  'orchestrate_relay',
];

export const FAILURE_POLICIES = new Set(['abort', 'gate', 'skip-with-note', 'continue']);
export const GATE_RISKS = new Set(['low', 'high']);

export function moduleSpec(ref) {
  if (typeof ref !== 'string') return undefined;
  const match = /^([a-z0-9/_.-]+)@(\d+)$/i.exec(ref.trim());
  if (!match) return undefined;
  const spec = MODULES[match[1]];
  if (!spec) return undefined;
  if (Number(match[2]) !== spec.version) return undefined;
  return { name: match[1], version: spec.version, spec };
}

/** Merge defaults with the instance `with` block. */
export function effectiveParams(ref, withBlock = {}) {
  const found = moduleSpec(ref);
  if (!found) return {};
  const out = {};
  for (const [key, decl] of Object.entries(found.spec.params)) {
    out[key] = Object.prototype.hasOwnProperty.call(withBlock, key)
      ? withBlock[key]
      : decl.default;
  }
  return out;
}
