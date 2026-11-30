import { MODULES, ALLOWED_STEP_TOOLS, FAILURE_POLICIES, GATE_RISKS, moduleSpec, effectiveParams } from './catalog.js';

const MAX_NODES = 32;
const FLOW_NAME = /^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)?$/;

function err(code, path, message) {
  return { code, path, message };
}

/**
 * Structural validation of a flow manifest. Every rule is deterministic and
 * runs before a manifest can be saved or executed (invariant I2).
 */
export function validateManifest(manifest) {
  const errors = [];
  const warnings = [];

  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, errors: [err('manifest/type', 'manifest', 'manifest 必须是对象')], warnings };
  }

  const flow = manifest.flow;
  if (typeof flow !== 'string' || !FLOW_NAME.test(flow)) {
    errors.push(err('flow/name', 'flow', 'flow 名不合法（小写、可用 / 分隔，如 my/flow）'));
  }
  if (manifest.version !== undefined && !Number.isInteger(manifest.version)) {
    errors.push(err('flow/version', 'version', 'version 必须是整数'));
  }

  const params = manifest.params ?? {};
  if (params && typeof params !== 'object') {
    errors.push(err('params/type', 'params', 'params 必须是对象'));
  }
  const paramNames = new Set(Object.keys(params ?? {}));
  for (const [name, decl] of Object.entries(params ?? {})) {
    if (!decl || typeof decl !== 'object') {
      errors.push(err('params/decl', `params.${name}`, '参数声明必须是对象'));
      continue;
    }
    if (!['string', 'number', 'boolean', 'array', 'object'].includes(decl.type)) {
      errors.push(err('params/type', `params.${name}.type`, '参数类型必须是 string|number|boolean|array|object'));
    }
    if (decl.required !== undefined && typeof decl.required !== 'boolean') {
      errors.push(err('params/required', `params.${name}.required`, 'required 必须是布尔值'));
    }
  }

  const nodes = manifest.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { ok: false, errors: [...errors, err('nodes/empty', 'nodes', 'nodes 至少需要一个模块节点')], warnings };
  }
  if (nodes.length > MAX_NODES) {
    errors.push(err('nodes/size', 'nodes', `节点数不能超过 ${MAX_NODES}`));
  }

  const ids = new Set();
  const seen = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const at = `nodes[${i}]`;
    if (!node || typeof node !== 'object') {
      errors.push(err('node/type', at, '节点必须是对象'));
      continue;
    }
    const found = moduleSpec(node.use);
    if (!found) {
      errors.push(err('node/module', `${at}.use`, `目录中没有模块 ${String(node.use)}`));
      continue;
    }
    seen.push({ index: i, name: found.name, node, spec: found.spec });

    const id = node.id ?? node.as;
    if (id !== undefined) {
      if (typeof id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id)) {
        errors.push(err('node/id', `${at}.id`, '节点 id 必须是字母开头的标识符'));
      } else if (ids.has(id)) {
        errors.push(err('node/duplicate', `${at}.id`, `节点 id 重复：${id}`));
      } else {
        ids.add(id);
      }
    }

    const withBlock = node.with ?? {};
    if (withBlock && typeof withBlock !== 'object') {
      errors.push(err('node/with', `${at}.with`, 'with 必须是对象'));
      continue;
    }

    // Rule: only declared params; values typed; $params references resolvable.
    for (const key of Object.keys(withBlock)) {
      const decl = found.spec.params[key];
      const atKey = `${at}.with.${key}`;
      const value = withBlock[key];
      if (typeof value === 'string' && value.startsWith('$params.')) {
        const ref = value.slice('$params.'.length);
        if (!paramNames.has(ref)) errors.push(err('ref/missing', atKey, `引用了未声明的参数 ${ref}`));
        continue;
      }
      if (!decl) {
        errors.push(err('param/unknown', atKey, `模块 ${found.name} 没有参数 ${key}`));
        continue;
      }
      if (!checkType(value, decl.type)) {
        errors.push(err('param/type', atKey, `参数 ${key} 期望 ${decl.type}`));
      }
    }

    const params_effective = effectiveParams(node.use, withBlock);
    validateEffective(found.name, params_effective, at, errors, warnings);
  }

  // Rule: protocol ordering (v1 linear): plan → critique → gate → execute/verify → report.
  const firstPlan = seen.findIndex((n) => n.name === 'core/plan');
  if (firstPlan !== 0) {
    errors.push(err('order/plan', 'nodes[0]', '流程必须以 core/plan 开始'));
  }
  const executeIndexes = seen.filter((n) => n.name === 'core/execute').map((n) => n.index);
  if (executeIndexes.length !== 1) {
    errors.push(err('order/execute', 'nodes', 'v1 线性流程要求且仅要求一个 core/execute 节点'));
  }
  for (const entry of seen) {
    if (entry.name === 'core/execute') {
      const next = seen.find((n) => n.index === entry.index + 1);
      if (!next || next.name !== 'core/verify') {
        errors.push(err('order/verify', `nodes[${entry.index + 1}]`, 'core/execute 之后必须紧跟 core/verify'));
      }
      if (entry.node.expand !== 'per-plan-step') {
        errors.push(err('expand/required', `nodes[${entry.index}].expand`, 'v1 的 execute 节点必须声明 expand: per-plan-step'));
      }
      if (entry.node.expand === 'per-plan-step' && next && next.name === 'core/verify' && next.node.expand !== undefined) {
        errors.push(err('expand/duplicate', `nodes[${next.index}].expand`, '成对节点只需在 execute 上声明 expand'));
      }
    }
    if (entry.name === 'core/verify' && entry.node.expand !== undefined) {
      errors.push(err('expand/verify', `nodes[${entry.index}].expand`, 'verify 不单独声明 expand'));
    }
  }
  const last = seen[seen.length - 1];
  if (!last || last.name !== 'core/report') {
    errors.push(err('order/report', 'nodes', '流程必须以 core/report 结束'));
  }
  const gateIndexes = seen.filter((n) => n.name === 'core/gate').map((n) => n.index);
  if (gateIndexes.length === 0) {
    errors.push(err('order/gate', 'nodes', '执行前必须有至少一个 core/gate 节点（冻结/批准）'));
  } else if (executeIndexes.length === 1 && !gateIndexes.some((index) => index < executeIndexes[0])) {
    errors.push(err('order/gate', 'nodes', 'core/gate 必须出现在 core/execute 之前'));
  }
  const critiques = seen.filter((n) => n.name === 'core/critique');
  if (critiques.length > 1) {
    errors.push(err('order/critique', 'nodes', 'v1 只允许一个 core/critique 节点'));
  }
  for (const entry of seen) {
    if (entry.name === 'core/critique' && firstPlan >= 0 && entry.index < firstPlan) {
      errors.push(err('order/critique', `nodes[${entry.index}]`, 'critique 必须在 plan 之后'));
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

function checkType(value, type) {
  switch (type) {
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'array': return Array.isArray(value);
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value);
    default: return true;
  }
}

function validateEffective(name, params, at, errors, warnings) {
  if (name === 'core/execute') {
    const tools = params.tools;
    if (!Array.isArray(tools) || tools.length === 0) {
      errors.push(err('tools/empty', `${at}.with.tools`, 'execute 至少需要一个工具'));
    } else {
      const defaults = new Set(MODULES['core/execute'].tools);
      for (const tool of tools) {
        if (typeof tool !== 'string') {
          errors.push(err('tools/type', `${at}.with.tools`, '工具名必须是字符串'));
        } else if (tool.startsWith('orchestrate_')) {
          errors.push(err('tools/forbidden', `${at}.with.tools`, '步骤 agent 不允许持有编排工具'));
        } else if (!defaults.has(tool) && !ALLOWED_STEP_TOOLS.has(tool)) {
          errors.push(err('tools/unknown', `${at}.with.tools`, `未知工具 ${tool}`));
        }
      }
    }
    if (!Number.isInteger(params.maxAttempts) || params.maxAttempts < 1 || params.maxAttempts > 5) {
      errors.push(err('attempts/range', `${at}.with.maxAttempts`, 'maxAttempts 必须是 1..5 的整数'));
    }
    if (!FAILURE_POLICIES.has(params.onFail)) {
      errors.push(err('onFail/value', `${at}.with.onFail`, 'onFail 必须是 abort|gate|skip-with-note|continue'));
    }
    const checks = params.checks;
    if (!Array.isArray(checks)) {
      errors.push(err('checks/type', `${at}.with.checks`, 'checks 必须是数组'));
    } else if (checks.length === 0) {
      warnings.push(`${at}.with.checks 为空：该步只能人工签收`);
    } else {
      for (let i = 0; i < checks.length; i += 1) {
        const check = checks[i];
        const cat = `${at}.with.checks[${i}]`;
        if (!check || typeof check !== 'object' || typeof check.run !== 'string' || check.run.trim() === '') {
          errors.push(err('check/run', cat, '检查项必须有非空 run 字符串'));
          continue;
        }
        if (check.expectExit !== undefined && !Number.isInteger(check.expectExit)) {
          errors.push(err('check/expectExit', cat, 'expectExit 必须是整数'));
        }
        if (check.expect !== undefined && typeof check.expect !== 'string') {
          errors.push(err('check/expect', cat, 'expect 必须是字符串（文本包含匹配）'));
        }
        if (check.timeoutMs !== undefined && (!Number.isInteger(check.timeoutMs) || check.timeoutMs <= 0 || check.timeoutMs > 3600000)) {
          errors.push(err('check/timeout', cat, 'timeoutMs 必须在 1..3600000'));
        }
        if (/\b(rm\s+-rf|del\s+\/s|format\s+|shutdown|git\s+push\s+--force|npm\s+publish|pnpm\s+publish)\b/i.test(check.run)) {
          errors.push(err('check/dangerous', cat, '检查命令包含破坏性/发布类操作，禁止写入模板'));
        }
      }
    }
  }
  if (name === 'core/verify') {
    if (params.checks !== undefined && !Array.isArray(params.checks)) {
      errors.push(err('checks/type', `${at}.with.checks`, 'checks 必须是数组'));
    }
  }
  if (name === 'core/gate') {
    if (!GATE_RISKS.has(params.risk)) {
      errors.push(err('gate/risk', `${at}.with.risk`, 'gate risk 必须是 low|high'));
    }
    if (typeof params.title !== 'string' || params.title.trim() === '') {
      errors.push(err('gate/title', `${at}.with.title`, 'gate 需要非空 title'));
    }
  }
  if (name === 'core/critique') {
    if (!Number.isInteger(params.maxRounds) || params.maxRounds < 1 || params.maxRounds > 3) {
      errors.push(err('critique/rounds', `${at}.with.maxRounds`, 'maxRounds 必须是 1..3 的整数'));
    }
  }
}
