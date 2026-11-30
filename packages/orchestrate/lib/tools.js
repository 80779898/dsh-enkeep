import { ORCHESTRATE_TOOLS } from './catalog.js';

function text(value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

function output(schema) {
  return { schema, render: (args, value) => text(value) };
}

function assertRoot(exec, engine) {
  if (!exec?.agent) throw new Error('编排工具必须在会话 agent 内调用');
  if (exec.agent.parentAgent) throw new Error('编排工具只允许根 agent 调用（子代理/被注入的 agent 无权操作 Run）');
  engine.bindAgent(exec.agent);
}

const objectSchema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: true });

/**
 * Six tools, deliberately small. Everything is declarative; the engine owns
 * state. High-risk decisions never accept an NL relay.
 */
export function toolDefinitions(engine) {
  return [
    {
      name: 'orchestrate_compose',
      description: '起草或修订编排流程清单（声明式 JSON）。只允许引用模块目录：core/plan@1、core/critique@1、core/gate@1、core/execute@1（必须 expand: per-plan-step）、core/verify@1、core/report@1，顺序为 plan → critique → gate → execute+verify → report。返回校验结果、草稿 draftId、确认卡 cardId 与机器渲染的 changelog。校验不通过时按 errors 修，最多 3 轮。',
      parameters: objectSchema({
        manifest: { type: 'object', description: '完整流程清单对象（flow/params/nodes）' },
        templateId: { type: 'string', description: '要修订的已有模板 id（提供时以其 manifest 为底稿）' },
        note: { type: 'string', description: '给用户看的补充说明（非权威，不进入 changelog 正文）' },
      }),
      output: output({ type: 'object', properties: { ok: { type: 'boolean' }, draftId: { type: 'string' }, cardId: { type: 'string' }, changelogText: { type: 'string' } }, additionalProperties: true }),
      async execute(args, exec) {
        assertRoot(exec, engine);
        return engine.createDraft({ manifest: args?.manifest, templateId: args?.templateId, note: args?.note, author: 'agent' });
      },
    },
    {
      name: 'orchestrate_save',
      description: '把已通过校验的草稿保存为可复用模板（需要 draftId 与确认卡 cardId）。用户确认后调用；保存内置模板会自动 fork 为 my/ 前缀。',
      parameters: objectSchema({ draftId: { type: 'string' }, cardId: { type: 'string' } }, ['draftId', 'cardId']),
      output: output({ type: 'object', properties: { ok: { type: 'boolean' }, templateId: { type: 'string' }, version: { type: 'number' } }, additionalProperties: true }),
      async execute(args, exec) {
        assertRoot(exec, engine);
        return engine.saveDraft({ draftId: args?.draftId, cardId: args?.cardId, channel: 'nl' });
      },
    },
    {
      name: 'orchestrate_run',
      description: '用模板创建一次运行（立项）。返回 runId 与 intake 摘要；默认 start=true 时立即确认立项开跑。params 必须包含模板声明的必填参数（如 task）。',
      parameters: objectSchema({
        templateId: { type: 'string' },
        params: { type: 'object' },
        start: { type: 'boolean', description: '默认 true：确认立项并立即开始' },
      }, ['templateId']),
      output: output({ type: 'object', properties: { ok: { type: 'boolean' }, runId: { type: 'string' }, cardId: { type: 'string' } }, additionalProperties: true }),
      async execute(args, exec) {
        assertRoot(exec, engine);
        const created = await engine.createRun({ templateId: args?.templateId, params: args?.params ?? {}, agent: exec.agent });
        if (args?.start !== false) {
          await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'nl', agent: exec.agent });
        }
        return created;
      },
    },
    {
      name: 'orchestrate_control',
      description: '控制运行：action=pause|resume|cancel|revalidate。cancel 属高危，必须由用户在面板按钮确认（此处会被拒绝）。revalidate 仅在人工接管后使用：只重跑该步检查，不重跑执行。',
      parameters: objectSchema({
        runId: { type: 'string' },
        action: { type: 'string', enum: ['pause', 'resume', 'cancel', 'revalidate'] },
        note: { type: 'string' },
      }, ['runId', 'action']),
      output: output({ type: 'object', additionalProperties: true }),
      async execute(args, exec) {
        assertRoot(exec, engine);
        return engine.control({ runId: args?.runId, action: args?.action, channel: 'nl', agent: exec.agent, note: args?.note ?? null });
      },
    },
    {
      name: 'orchestrate_status',
      description: '查询编排状态：不传 runId 返回运行与模板列表；传 runId 返回该运行的完整详情（计划、步骤、卡片、证据、报告）。',
      parameters: objectSchema({ runId: { type: 'string' } }),
      output: output({ type: 'object', additionalProperties: true }),
      async execute(args, exec) {
        assertRoot(exec, engine);
        return engine.status({ runId: args?.runId });
      },
    },
    {
      name: 'orchestrate_relay',
      description: '转达用户对 low 风险卡片的口头决定（批准计划、签收报告、确认启动）。高危卡（步骤失败处理、取消、放宽、跳过）会被拒绝，必须让用户在面板点按钮。decision 取值按卡片类型：approve|reject|retry|skip|takeover|abort。',
      parameters: objectSchema({
        cardId: { type: 'string' },
        decision: { type: 'string' },
        note: { type: 'string', description: '转述用户原话或理由' },
      }, ['cardId', 'decision']),
      output: output({ type: 'object', additionalProperties: true }),
      async execute(args, exec) {
        assertRoot(exec, engine);
        return engine.resolveCard({ cardId: args?.cardId, decision: args?.decision, channel: 'nl', note: args?.note ?? null, agent: exec.agent });
      },
    },
  ];
}

export { ORCHESTRATE_TOOLS };
