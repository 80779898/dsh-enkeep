import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { JsonStore, newId, dshHome } from './store.js';
import { validateManifest } from './validate.js';
import { diffManifests, renderChangelog } from './changelog.js';
import { effectiveParams, moduleSpec } from './catalog.js';
import { callSubagent } from './agentops.js';
import * as P from './prompts.js';

const TERMINAL = new Set(['completed', 'cancelled', 'failed', 'blocked']);
const ACTIVE = new Set(['planning', 'plan_review', 'approved', 'running', 'acceptance']);
const TAIL_BYTES = 64 * 1024;
const DEFAULT_ID = 'core/plan-execute-verify';

export const DEFAULT_MANIFEST = {
  flow: DEFAULT_ID,
  version: 1,
  params: { task: { type: 'string', required: true } },
  nodes: [
    { id: 'plan', use: 'core/plan@1' },
    { id: 'critique', use: 'core/critique@1', with: { maxRounds: 2 } },
    { id: 'freeze', use: 'core/gate@1', with: { title: '批准并冻结计划', risk: 'low' } },
    {
      id: 'work',
      use: 'core/execute@1',
      expand: 'per-plan-step',
      with: {
        tools: ['read', 'grep', 'glob', 'edit', 'write', 'bash'],
        checks: [],
        maxAttempts: 2,
        onFail: 'gate',
      },
    },
    { id: 'verify', use: 'core/verify@1' },
    { id: 'report', use: 'core/report@1' },
  ],
};

const nowIso = () => new Date().toISOString();
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

function matchExpect(stdout, expect) {
  return String(stdout ?? '').includes(String(expect));
}

function normalizePlanStep(step, index) {
  return {
    id: `s${index + 1}`,
    index,
    title: String(step?.title ?? `步骤 ${index + 1}`),
    objective: String(step?.objective ?? ''),
    files: Array.isArray(step?.files) ? step.files.map(String) : [],
    checks: Array.isArray(step?.checks) ? step.checks : [],
  };
}

export class Orchestrator {
  constructor({ ctx, config = {}, storeDir } = {}) {
    this.ctx = ctx;
    this.config = {
      provider: config.provider ?? 'spawn',
      storageDir: storeDir ?? config.storageDir ?? path.join(dshHome(), 'storages', 'orchestrate'),
      maxSteps: config.maxSteps ?? 20,
      maxMinutes: config.maxMinutes ?? 180,
      rollback: config.rollback ?? true,
      ...config,
    };
    this.store = new JsonStore(this.config.storageDir);
    this.templates = { items: {} };
    this.runs = { items: {} };
    this.live = new Map();
    this.rootAgents = new Map();
    this.lastRootAgent = null;
    this.listeners = new Set();
    this.ready = this._init();
  }

  /** Subscribe to "state changed" notifications (SSE transport). */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _notify() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // a broken subscriber must not break the engine
      }
    }
  }

  /** Workspace exclusivity across runs (v1.1): one active run per workspace. */
  _activeRunOnWorkspace(workspace, exceptId = null) {
    if (!workspace) return null;
    const norm = (value) => path.resolve(value).replace(/\\/g, '/').toLowerCase();
    const target = norm(workspace);
    return (
      Object.values(this.runs.items).find(
        (run) =>
          run.id !== exceptId &&
          ['planning', 'plan_review', 'approved', 'running', 'acceptance'].includes(run.status) &&
          norm(run.workspace) === target,
      ) ?? null
    );
  }

  /** Remember live root agents so panel-started runs can bind to a session. */
  bindAgent(agent) {
    if (!agent || agent.parentAgent) return;
    const key = agent.session?.id ?? 'default';
    this.rootAgents.set(key, agent);
    this.lastRootAgent = agent;
  }

  async _init() {
    this.templates = await this.store.read('templates', { items: {} });
    this.runs = await this.store.read('runs', { items: {} });
    if (!this.templates.items[DEFAULT_ID]) {
      this.templates.items[DEFAULT_ID] = {
        id: DEFAULT_ID,
        version: 1,
        status: 'active',
        builtin: true,
        manifest: DEFAULT_MANIFEST,
        docs: '内置模板：计划 → 评审 → 冻结 → 逐步执行与验收 → 终验报告',
        provenance: { authoredBy: 'engine' },
        updatedAt: nowIso(),
      };
      await this.store.write('templates', this.templates);
    }
    let dirty = false;
    for (const run of Object.values(this.runs.items)) {
      if (ACTIVE.has(run.status)) {
        run.status = 'interrupted';
        run.error = '进程中断，等待恢复';
        run.updatedAt = nowIso();
        dirty = true;
      }
    }
    if (dirty) await this.store.write('runs', this.runs);
  }

  async _persistRuns() {
    for (const run of Object.values(this.runs.items)) run.updatedAt = nowIso();
    await this.store.write('runs', this.runs);
    this._notify();
  }

  async _persistTemplates() {
    await this.store.write('templates', this.templates);
    this._notify();
  }

  _live(runId) {
    let live = this.live.get(runId);
    if (!live) {
      live = { agent: null, driver: null, abort: null, waiters: new Map() };
      this.live.set(runId, live);
    }
    return live;
  }

  _get(runId) {
    const run = this.runs.items[runId];
    if (!run) throw new Error(`run ${runId} 不存在`);
    return run;
  }

  _template(templateId) {
    return this.templates.items[templateId];
  }

  listTemplates() {
    return Object.values(this.templates.items)
      .filter((t) => t.status !== 'deleted')
      .map((t) => ({
        id: t.id,
        version: t.version,
        status: t.status,
        builtin: Boolean(t.builtin),
        docs: t.docs ?? '',
        flow: t.manifest?.flow ?? t.id,
      }));
  }

  listRuns() {
    return Object.values(this.runs.items)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map((run) => this._summary(run));
  }

  _summary(run) {
    return {
      id: run.id,
      flow: run.flow,
      templateId: run.templateId,
      status: run.status,
      phase: run.phase,
      params: run.params,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      pendingCards: run.cards.filter((c) => c.status === 'pending').map((c) => this._cardView(run, c)),
      steps: (run.steps ?? []).map((s) => ({ id: s.id, index: s.index, title: s.title, status: s.status, attempts: s.attempts })),
      takeoverStepId: run.takeoverStepId ?? null,
      error: run.error ?? null,
    };
  }

  _cardView(run, card) {
    return {
      id: card.id,
      runId: run.id,
      kind: card.kind,
      risk: card.risk,
      title: card.title,
      detail: card.detail ?? null,
      status: card.status,
      decision: card.decision ?? null,
      createdAt: card.createdAt,
    };
  }

  detail(runId) {
    const run = this._get(runId);
    return {
      ...this._summary(run),
      manifest: run.manifest,
      plan: run.plan,
      cards: run.cards.map((c) => this._cardView(run, c)),
      exceptions: run.exceptions ?? [],
      evidences: (run.evidences ?? []).slice(-80),
      report: run.report ?? null,
      nodeIndex: run.nodeIndex,
    };
  }

  // ── templates / drafts ─────────────────────────────────────────────

  createDraft({ manifest, note, templateId, author = 'agent' }) {
    return this.ready.then(async () => {
      let base = null;
      if (templateId) base = this._template(templateId)?.manifest ?? null;
      if (!manifest && base) manifest = base;
      if (!manifest) throw new Error('缺少 manifest（流程清单）');
      const validation = validateManifest(manifest);
      if (!validation.ok) {
        return { ok: false, errors: validation.errors, warnings: validation.warnings };
      }
      const draftId = newId('draft');
      const cardId = newId('card');
      const changelog = diffManifests(base, manifest);
      this.templates.items[draftId] = {
        id: draftId,
        version: (base?.version ?? 0) + 1,
        status: 'draft',
        manifest,
        docs: note ?? '',
        changelog,
        changelogText: renderChangelog(changelog, note),
        cardId,
        provenance: { authoredBy: author, at: nowIso() },
        updatedAt: nowIso(),
      };
      await this._persistTemplates();
      return { ok: true, draftId, cardId, changelog, changelogText: renderChangelog(changelog, note), warnings: validation.warnings };
    });
  }

  saveDraft({ draftId, cardId, channel = 'nl' }) {
    return this.ready.then(async () => {
      const draft = this.templates.items[draftId];
      if (!draft || draft.status !== 'draft') throw new Error('草稿不存在或已保存');
      if (!cardId || draft.cardId !== cardId) throw new Error('确认卡不匹配：保存必须在确认卡上完成');
      const validation = validateManifest(draft.manifest);
      if (!validation.ok) throw new Error(`清单校验未通过：${validation.errors[0]?.message ?? ''}`);
      let flowId = draft.manifest.flow;
      const target = this.templates.items[flowId];
      // 内置模板只读：修改内置模板 = 自动 fork 为 my/…
      if (target?.builtin) flowId = `my/${String(flowId).replace(/^core\//, '')}`;
      const existing = this.templates.items[flowId];
      const version = existing ? (existing.version ?? 0) + 1 : 1;
      this.templates.items[flowId] = {
        id: flowId,
        version,
        status: 'active',
        builtin: false,
        manifest: { ...draft.manifest, flow: flowId, version },
        docs: draft.docs,
        provenance: { ...draft.provenance, authoredBy: draft.provenance?.authoredBy ?? 'agent' },
        updatedAt: nowIso(),
      };
      delete this.templates.items[draftId];
      await this._persistTemplates();
      return { ok: true, templateId: flowId, version, forked: flowId !== draft.manifest.flow, channel };
    });
  }

  // ── runs ───────────────────────────────────────────────────────────

  createRun({ templateId, params = {}, agent = null, sessionId = null }) {
    return this.ready.then(async () => {
      const tpl = this._template(templateId);
      if (!tpl || tpl.status !== 'active') throw new Error(`模板不存在：${templateId}`);
      const validation = validateManifest(tpl.manifest);
      if (!validation.ok) throw new Error(`模板未通过校验：${validation.errors[0]?.message ?? ''}`);
      for (const [name, decl] of Object.entries(tpl.manifest.params ?? {})) {
        const value = params[name];
        if (decl.required && (value === undefined || value === null || value === '')) {
          throw new Error(`缺少参数：${name}`);
        }
        if (value !== undefined) {
          const ok = decl.type === 'number' ? typeof value === 'number' : decl.type === 'boolean' ? typeof value === 'boolean' : decl.type === 'array' ? Array.isArray(value) : typeof value === 'string';
          if (!ok) throw new Error(`参数 ${name} 期望 ${decl.type}`);
        }
      }
      if (sessionId && !agent) {
        agent = this.ctx.agents?.get?.(sessionId) ?? agent;
      }
      const workspace = (agent && agent.session && agent.session.cwd) || this.config.workspace || process.cwd();
      const conflict = this._activeRunOnWorkspace(workspace);
      if (conflict) {
        throw new Error(`工作区正被运行 ${conflict.id} 占用（同一工作区同时只允许一个活跃运行）`);
      }
      const run = {
        id: newId('run'),
        templateId,
        templateVersion: tpl.version,
        flow: tpl.manifest.flow,
        manifest: tpl.manifest,
        params,
        workspace,
        sessionId: agent?.session?.id ?? sessionId ?? null,
        status: 'awaiting_intake',
        phase: 'intake',
        createdAt: nowIso(),
        updatedAt: nowIso(),
        plan: null,
        steps: [],
        cards: [],
        exceptions: [],
        evidences: [],
        planReviews: [],
        report: null,
        nodeIndex: 0,
        budgets: { maxSteps: this.config.maxSteps, maxMinutes: this.config.maxMinutes },
        pauseRequested: false,
        takeoverStepId: null,
        error: null,
      };
      const intake = { id: newId('card'), kind: 'intake', risk: 'low', status: 'pending', title: `开始运行：${run.flow}`, detail: { params, workspace }, createdAt: nowIso(), consumed: false, decision: null, note: null, channel: null };
      run.cards.push(intake);
      this.runs.items[run.id] = run;
      if (agent) this._live(run.id).agent = agent;
      await this._persistRuns();
      return { ok: true, runId: run.id, cardId: intake.id, intake: { flow: run.flow, params, workspace } };
    });
  }

  confirmIntake(runId, { agent = null, channel = 'ui' } = {}) {
    return this.ready.then(async () => {
      const run = this._get(runId);
      if (run.status !== 'awaiting_intake') throw new Error(`run 状态 ${run.status}，不能立项`);
      const conflict = this._activeRunOnWorkspace(run.workspace, run.id);
      if (conflict) throw new Error(`工作区正被运行 ${conflict.id} 占用，不能同时启动两个运行`);
      if (agent) this._live(run.id).agent = agent;
      const intake = run.cards.find((card) => card.kind === 'intake' && card.status === 'pending');
      if (intake) {
        intake.status = 'resolved';
        intake.decision = 'approve';
        intake.channel = channel;
        intake.resolvedAt = nowIso();
        intake.consumed = true;
      }
      run.status = 'planning';
      run.phase = 'planning';
      await this._persistRuns();
      this.drive(runId).catch(() => undefined);
      return { ok: true, runId, channel };
    });
  }

  resolveCard({ cardId, decision, channel = 'nl', note = null, agent = null }) {
    return this.ready.then(async () => {
      let run = null;
      let card = null;
      for (const candidate of Object.values(this.runs.items)) {
        const hit = candidate.cards.find((c) => c.id === cardId);
        if (hit) { run = candidate; card = hit; break; }
      }
      if (!run || !card) throw new Error(`卡片不存在：${cardId}`);
      if (card.status !== 'pending') throw new Error('卡片已处理');
      if (card.risk === 'high' && channel !== 'ui') throw new Error('高危卡片必须在面板按钮确认，自然语言转达无效');
      if (agent) this._live(run.id).agent = agent;
      card.status = 'resolved';
      card.decision = decision;
      card.channel = channel;
      card.note = note;
      card.resolvedAt = nowIso();

      if (card.kind === 'intake' && decision === 'approve') {
        run.status = 'planning';
        run.phase = 'planning';
      }
      if (card.kind === 'intake' && decision !== 'approve') {
        run.status = 'cancelled';
        run.error = '用户拒绝立项';
      }
      if (card.kind === 'plan_freeze' && decision !== 'approve') {
        run.status = 'cancelled';
        run.error = '计划被用户拒绝';
      }
      await this._persistRuns();

      const live = this._live(run.id);
      const waiter = live.waiters.get(card.id);
      if (waiter) {
        live.waiters.delete(card.id);
        waiter();
      } else if (card.kind === 'intake' && decision === 'approve') {
        this.drive(run.id).catch(() => undefined);
      } else {
        this.drive(run.id).catch(() => undefined);
      }
      return { ok: true, runId: run.id, cardId, decision, channel };
    });
  }

  control({ runId, action, channel = 'nl', agent = null, note = null }) {
    return this.ready.then(async () => {
      const run = this._get(runId);
      if (agent) this._live(run.id).agent = agent;
      if (action === 'pause') {
        if (TERMINAL.has(run.status)) throw new Error('run 已结束');
        run.pauseRequested = true;
        if (run.status === 'running') { run.status = 'paused'; run.phase = 'paused'; }
        await this._persistRuns();
        return { ok: true, status: run.status };
      }
      if (action === 'resume') {
        if (!['paused', 'interrupted'].includes(run.status)) throw new Error(`run 状态 ${run.status}，不能继续`);
        run.pauseRequested = false;
        run.status = 'running';
        run.phase = 'running';
        await this._persistRuns();
        this.drive(run.id).catch(() => undefined);
        return { ok: true, status: run.status };
      }
      if (action === 'cancel') {
        if (channel !== 'ui') throw new Error('取消是高危操作，必须在面板按钮确认');
        if (TERMINAL.has(run.status)) throw new Error('run 已结束');
        const live = this._live(run.id);
        live.abort?.abort();
        // v1.1: cancel = abort + best-effort rollback of the step in flight.
        const inFlight = (run.steps ?? []).find((s) => s.status === 'running' || s.status === 'gate_pending');
        if (inFlight?.snapshot) {
          const rolled = await this._gitRollback(run, inFlight.snapshot);
          this._evidence(run, inFlight, {
            kind: 'rollback',
            label: rolled ? 'rollback on cancel' : 'rollback unavailable on cancel',
            tail: String(inFlight.snapshot.hash ?? ''),
          });
        }
        run.status = 'cancelled';
        run.error = note ?? '用户取消';
        await this._persistRuns();
        return { ok: true, status: run.status };
      }
      if (action === 'revalidate') {
        return this.takeoverRevalidate(runId);
      }
      throw new Error(`未知控制动作：${action}`);
    });
  }

  takeoverRevalidate(runId) {
    return this.ready.then(async () => {
      const run = this._get(runId);
      if (run.status !== 'paused' || !run.takeoverStepId) throw new Error('当前没有处于接管中的步骤');
      const step = run.steps.find((s) => s.id === run.takeoverStepId);
      if (!step) throw new Error('接管步骤丢失');
      const verdict = await this._runChecks(run, step, step.checkList ?? []);
      if (verdict.pass) {
        step.status = 'done';
        run.takeoverStepId = null;
        run.status = 'running';
        run.phase = 'running';
        run.pauseRequested = false;
        await this._persistRuns();
        this.drive(run.id).catch(() => undefined);
        return { ok: true, passed: true, summary: '重新验证通过' };
      }
      await this._persistRuns();
      return { ok: true, passed: false, summary: verdict.summary };
    });
  }

  status({ runId } = {}) {
    return this.ready.then(async () => {
      if (runId) return this.detail(runId);
      return { runs: this.listRuns(), templates: this.listTemplates() };
    });
  }

  // ── driver ─────────────────────────────────────────────────────────

  drive(runId) {
    const live = this._live(runId);
    if (!live.abort) live.abort = new AbortController();
    if (live.driver) return live.driver;
    live.driver = (async () => {
      try {
        await this._drive(runId);
      } catch (error) {
        const run = this.runs.items[runId];
        if (run && !TERMINAL.has(run.status)) {
          run.status = 'failed';
          run.error = error?.message ?? String(error);
          await this._persistRuns();
        }
      } finally {
        live.driver = null;
      }
    })();
    return live.driver;
  }

  async _drive(runId) {
    await this.ready;
    const run = this._get(runId);
    if (TERMINAL.has(run.status) || run.status === 'awaiting_intake') return;
    const nodes = run.manifest.nodes;
    while (run.nodeIndex < nodes.length) {
      if (run.pauseRequested) {
        run.status = 'paused';
        run.phase = 'paused';
        await this._persistRuns();
        return;
      }
      if (this._overBudget(run)) {
        run.status = 'blocked';
        run.error = '预算耗尽（步骤数或时长）';
        await this._persistRuns();
        return;
      }
      const node = nodes[run.nodeIndex];
      const found = moduleSpec(node.use);
      if (!found) throw new Error(`节点 ${node.id ?? run.nodeIndex} 模块不合法`);
      await this._handleNode(run, node, found.name);
      if (['paused', 'interrupted', 'cancelled', 'failed', 'blocked'].includes(run.status)) return;
      run.nodeIndex += 1;
      await this._persistRuns();
    }
    if (!TERMINAL.has(run.status)) {
      run.status = run.report ? 'completed' : 'failed';
      if (!run.report) run.error = '流程结束但缺少报告';
      await this._persistRuns();
    }
  }

  async _handleNode(run, node, name) {
    if (name === 'core/plan') return this._planNode(run);
    if (name === 'core/critique') return this._critiqueNode(run, node);
    if (name === 'core/gate') return this._gateNode(run, node);
    if (name === 'core/execute') return this._executeNode(run, node);
    if (name === 'core/verify') return undefined; // paired with execute
    if (name === 'core/report') return this._reportNode(run, node);
    throw new Error(`未实现的模块：${name}`);
  }

  _overBudget(run) {
    const started = Date.parse(run.createdAt);
    if (Number.isFinite(started) && Date.now() - started > run.budgets.maxMinutes * 60_000) return true;
    if ((run.steps ?? []).length > run.budgets.maxSteps) return true;
    return false;
  }

  _manifestNode(run, name) {
    const index = run.manifest.nodes.findIndex((node) => moduleSpec(node.use)?.name === name);
    return index < 0 ? null : { node: run.manifest.nodes[index], index };
  }

  async _agentCall(run, { label, prompt, tools }) {
    const live = this._live(run.id);
    if (!live.agent) {
      try {
        const fromSession = run.sessionId ? this.ctx.agents?.get?.(run.sessionId) : undefined;
        if (fromSession) live.agent = fromSession;
      } catch {
        // agents service may be absent in some compositions
      }
    }
    if (!live.agent) live.agent = this.lastRootAgent;
    if (live.agent) {
      this.bindAgent(live.agent);
      if (run.sessionId == null && live.agent.session?.id) {
        run.sessionId = live.agent.session.id;
        await this._persistRuns();
      }
    }
    if (!live.agent) throw new Error('Run 没有绑定的会话 agent：请先在会话里让编排工具恢复（重启后需重开会话）');
    return callSubagent(this.ctx, {
      provider: this.config.provider,
      parentAgent: live.agent,
      label,
      prompt,
      tools,
      signal: live.abort?.signal,
    });
  }

  // ── plan ───────────────────────────────────────────────────────────

  async _planNode(run) {
    run.status = 'planning';
    run.phase = 'planning';
    await this._persistRuns();
    const task = String(run.params.task ?? canonical(run.params));
    const planNode = this._manifestNode(run, 'core/plan');
    const planParams = planNode ? effectiveParams(planNode.node.use, planNode.node.with ?? {}) : {};
    const planTools = Array.isArray(planParams.contextTools) && planParams.contextTools.length > 0
      ? planParams.contextTools
      : ['read', 'grep', 'glob'];
    const maxSteps = Math.min(this.config.maxSteps, Number(planParams.maxStepsHint ?? 12) || 12);
    const result = await this._agentCall(run, {
      label: 'orchestrate plan',
      prompt: P.plannerPrompt({ task, maxSteps }),
      tools: planTools,
    });
    const plan = result?.structured;
    if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
      const why = result?.diagnostic ?? result?.stopReason ?? 'unknown';
      const tail = (result?.text ?? '').slice(0, 300);
      throw new Error(`Planner 没有返回可用计划（${why}）${tail ? `：${tail}` : ''}`);
    }
    if (plan.steps.length > this.config.maxSteps) {
      throw new Error(`计划步骤数 ${plan.steps.length} 超过预算 ${this.config.maxSteps}`);
    }
    const exec = this._manifestNode(run, 'core/execute');
    const execParams = effectiveParams(exec.node.use, exec.node.with ?? {});
    const verdict = this._manifestNode(run, 'core/verify');
    const verParams = verdict ? effectiveParams(verdict.node.use, verdict.node.with ?? {}) : {};
    run.plan = {
      version: 1,
      hash: sha256(canonical({ steps: plan.steps, criteria: plan.criteria ?? [] })),
      criteria: Array.isArray(plan.criteria) ? plan.criteria : [],
      steps: plan.steps.map(normalizePlanStep),
      notes: plan.notes ?? '',
    };
    run.steps = this._buildSteps(plan.steps, execParams, verParams);
    await this._persistRuns();
  }

  /** Single place that turns plan steps into executable step records. */
  _buildSteps(planSteps, execParams, verParams) {
    const baseChecks = [...(execParams.checks ?? []), ...(verParams.checks ?? [])];
    const tools = Array.isArray(execParams.tools) ? execParams.tools : ['read', 'grep', 'glob', 'edit', 'write', 'bash'];
    return planSteps.map((step, index) => {
      const normalized = normalizePlanStep(step, index);
      const deduped = new Map();
      for (const check of [...baseChecks, ...(normalized.checks ?? [])]) {
        if (check && typeof check.run === 'string') deduped.set(check.run, check);
      }
      return {
        ...normalized,
        maxAttempts: Number(execParams.maxAttempts ?? 2),
        tools,
        onFail: String(execParams.onFail ?? 'gate'),
        persona: String(execParams.persona ?? ''),
        checkTimeoutMs: Number(verParams.timeoutMs ?? 600000) || 600000,
        checkList: [...deduped.values()],
        status: 'pending',
        attempts: 0,
        evidenceIds: [],
        exceptions: [],
        snapshot: null,
        lastFeedback: null,
      };
    });
  }

  async _critiqueNode(run, node) {
    const params = effectiveParams(node.use, node.with ?? {});
    const maxRounds = Math.max(1, Math.min(3, Number(params.maxRounds ?? 2)));
    const task = String(run.params.task ?? '');
    let round = 0;
    while (round < maxRounds) {
      round += 1;
      const result = await this._agentCall(run, {
        label: `orchestrate critique ${round}`,
        prompt: P.criticPrompt({ plan: run.plan, round }),
        tools: ['read', 'grep', 'glob'],
      });
      const blockers = Array.isArray(result?.structured?.blockers) ? result.structured.blockers : [];
      const issues = Array.isArray(result?.structured?.issues) ? result.structured.issues : [];
      run.planReviews.push({ round, blockers, issues });
      if (blockers.length === 0) break;
      if (round >= maxRounds) break;
      const revised = await this._agentCall(run, {
        label: `orchestrate revise ${round}`,
        prompt: P.revisePrompt({ task, plan: run.plan, blockers }),
        tools: ['read', 'grep', 'glob'],
      });
      const nextSteps = revised?.structured?.steps;
      if (Array.isArray(nextSteps) && nextSteps.length > 0) {
        const exec = this._manifestNode(run, 'core/execute');
        const execParams = effectiveParams(exec.node.use, exec.node.with ?? {});
        const verdict = this._manifestNode(run, 'core/verify');
        const verParams = verdict ? effectiveParams(verdict.node.use, verdict.node.with ?? {}) : {};
        run.plan = {
          ...run.plan,
          version: (run.plan.version ?? 1) + 1,
          steps: nextSteps.map(normalizePlanStep),
          criteria: revised.structured.criteria ?? run.plan.criteria,
        };
        run.plan.hash = sha256(canonical({ steps: run.plan.steps, criteria: run.plan.criteria }));
        run.steps = this._buildSteps(nextSteps, execParams, verParams);
      }
      await this._persistRuns();
    }
    run.status = 'plan_review';
    run.phase = 'plan_review';
    await this._persistRuns();
  }

  async _gateNode(run, node) {
    const params = effectiveParams(node.use, node.with ?? {});
    const lastReview = run.planReviews[run.planReviews.length - 1];
    const card = await this._requireCard(run, {
      kind: 'plan_freeze',
      risk: params.risk === 'high' ? 'high' : 'low',
      title: String(params.title ?? '批准并冻结计划'),
      detail: {
        flow: run.flow,
        planHash: run.plan?.hash,
        steps: (run.plan?.steps ?? []).map((s, i) => `${i + 1}. ${s.title}`),
        criteria: run.plan?.criteria ?? [],
        blockers: lastReview?.blockers ?? [],
        issues: lastReview?.issues ?? [],
        notes: run.plan?.notes ?? '',
      },
    });
    if (card.decision !== 'approve') {
      run.status = 'cancelled';
      run.error = '计划被用户拒绝';
      await this._persistRuns();
      return;
    }
    run.status = 'approved';
    run.phase = 'approved';
    await this._persistRuns();
  }

  // ── execute + verify ───────────────────────────────────────────────

  /** True while a run owned by this session is actively executing. */
  hasActiveRunFor(sessionId) {
    if (!sessionId) return false;
    return Object.values(this.runs.items).some(
      (run) => run.sessionId === sessionId && ['planning', 'plan_review', 'approved', 'running', 'acceptance'].includes(run.status),
    );
  }

  async _executeNode(run, node) {
    const execParams = effectiveParams(node.use, node.with ?? {});
    const expand = node.expand === 'per-plan-step' || execParams.expand === 'per-plan-step';
    if (!expand) throw new Error('v1 只支持 execute 节点声明 expand: per-plan-step');
    run.status = 'running';
    run.phase = 'running';
    if (!run.workspaceFingerprint) run.workspaceFingerprint = await this._gitFingerprint(run);
    await this._persistRuns();
    for (const step of run.steps) {
      if (run.pauseRequested) {
        run.status = 'paused';
        run.phase = 'paused';
        await this._persistRuns();
        return;
      }
      if (step.status === 'done' || step.status === 'skipped') continue;
      await this._doStep(run, step);
      if (['failed', 'cancelled', 'paused', 'blocked'].includes(run.status)) {
        await this._persistRuns();
        return;
      }
    }
    await this._persistRuns();
  }

  async _doStep(run, step) {
    if (step.status === 'done' || step.status === 'skipped') return;

    // Workspace exclusivity (invariant N1): a step may only start on the
    // fingerprint the previous step left behind. Anything else is drift.
    if (run.workspaceFingerprint) {
      const current = await this._gitFingerprint(run);
      if (current && current !== run.workspaceFingerprint) {
        step.status = 'gate_pending';
        await this._persistRuns();
        const card = await this._requireCard(run, {
          kind: 'step_failure',
          risk: 'high',
          stepId: step.id,
          title: `工作区在步骤之间被外部改动（漂移）：${step.title}`,
          detail: { drift: true, step: step.title, hint: 'Run 运行期工作区对主对话只读；选择「再重试一次」表示接受当前状态并继续' },
        });
        if (card.decision === 'retry') {
          run.workspaceFingerprint = current;
          // Accept the external state as the new baseline: otherwise the
          // rollback-before-retry would silently throw that state away.
          step.snapshot = await this._gitSnapshot(run);
          step.status = 'running';
          await this._persistRuns();
        } else {
          const outcome = await this._applyStepDecision(run, step, card);
          if (outcome !== 'retry') return;
        }
      }
    }

    step.status = 'running';
    if (!step.snapshot) step.snapshot = await this._gitSnapshot(run);
    await this._persistRuns();

    while (true) {
      if (run.status === 'cancelled' || run.status === 'failed') return;
      if (step.attempts > 0 && step.snapshot) {
        // v1.1: every retry starts from the state the step began with.
        const rolled = await this._gitRollback(run, step.snapshot);
        this._evidence(run, step, {
          kind: 'rollback',
          label: rolled ? 'rollback to step snapshot' : 'rollback unavailable',
          tail: String(step.snapshot.hash ?? ''),
        });
        await this._persistRuns();
      }
      step.attempts += 1;
      await this._persistRuns();
      const result = await this._agentCall(run, {
        label: `orchestrate step ${step.index + 1}: ${step.title}`,
        prompt: P.executorPrompt({
          task: String(run.params.task ?? ''),
          step,
          feedback: step.lastFeedback,
          workspace: run.workspace,
          persona: step.persona,
        }),
        tools: step.tools,
      });

      if (run.status === 'cancelled') return;

      if (result?.stopReason === 'error') {
        step.lastFeedback = `子代理执行失败：${result.diagnostic ?? '未知错误'}`;
        this._evidence(run, step, { kind: 'agent-error', label: 'executor error', tail: step.lastFeedback });
        if (step.attempts < step.maxAttempts) continue;
        await this._exhausted(run, step, step.lastFeedback);
        return;
      }

      const changed = await this._gitChanged(run);
      this._evidence(run, step, { kind: 'structural', label: 'changed files', tail: changed.join('\n') || '(无改动)', hash: sha256(changed.join('\n')) });

      // No machine check → the step cannot self-pass: a human must sign off.
      if ((step.checkList ?? []).length === 0) {
        step.status = 'gate_pending';
        await this._persistRuns();
        const card = await this._requireCard(run, {
          kind: 'step_signoff',
          risk: 'low',
          stepId: step.id,
          title: `步骤 ${step.index + 1} 没有机器检查，请人工确认：${step.title}`,
          detail: {
            step: step.title,
            objective: step.objective,
            summary: String(result?.structured?.summary ?? result?.text ?? '').slice(0, 2000),
          },
        });
        this._evidence(run, step, { kind: 'human', label: `signoff: ${card.decision}`, tail: card.note ?? '' });
        if (card.decision === 'approve') {
          step.status = 'done';
          run.workspaceFingerprint = await this._gitFingerprint(run);
          await this._persistRuns();
          return;
        }
        if (card.decision === 'skip') {
          this._exception(run, step, 'skip', card.note ?? '(人工跳过)', 'ui');
          step.status = 'skipped';
          await this._persistRuns();
          return;
        }
        run.status = 'failed';
        run.error = `步骤 ${step.index + 1} 被人工拒绝（该步无机器检查）`;
        await this._persistRuns();
        return;
      }

      const verdict = await this._runChecks(run, step, step.checkList ?? []);
      this._evidence(run, step, {
        kind: 'machine',
        label: 'checks',
        cmd: (step.checkList ?? []).map((c) => c.run).join(' && '),
        exitCode: verdict.pass ? 0 : 1,
        tail: verdict.summary.slice(-TAIL_BYTES),
        hash: sha256(verdict.summary),
      });

      if (verdict.pass) {
        step.status = 'done';
        step.lastFeedback = null;
        run.workspaceFingerprint = await this._gitFingerprint(run);
        await this._persistRuns();
        return;
      }
      if (step.attempts < step.maxAttempts) {
        step.lastFeedback = verdict.summary;
        await this._persistRuns();
        continue;
      }
      const outcome = await this._exhausted(run, step, verdict.summary);
      if (outcome === 'retry') continue;
      return;
    }
  }

  async _exhausted(run, step, summary) {
    if (run.status === 'cancelled' || run.status === 'failed') return 'stop';
    const policy = step.onFail ?? 'gate';
    if (policy === 'abort') {
      run.status = 'failed';
      run.error = `步骤 ${step.index + 1} 验证失败（abort 策略）`;
      this._evidence(run, step, { kind: 'machine', label: 'final failure', tail: summary.slice(-TAIL_BYTES) });
      await this._persistRuns();
      return 'stop';
    }
    if (policy === 'skip-with-note' || policy === 'continue') {
      this._exception(run, step, 'skip', policy === 'skip-with-note' ? '(策略跳过)' : '(失败但继续)', 'engine');
      step.status = policy === 'skip-with-note' ? 'skipped' : 'done';
      this._evidence(run, step, { kind: 'exception', label: policy, tail: summary.slice(-TAIL_BYTES) });
      await this._persistRuns();
      return 'stop';
    }

    step.status = 'gate_pending';
    await this._persistRuns();
    const card = await this._requireCard(run, {
      kind: 'step_failure',
      risk: 'high',
      stepId: step.id,
      title: `步骤 ${step.index + 1} 连续失败 ${step.attempts} 次：${step.title}`,
      detail: {
        step: step.title,
        objective: step.objective,
        checks: (step.checkList ?? []).map((c) => c.run),
        summary: summary.slice(-6000),
      },
    });
    return this._applyStepDecision(run, step, card);
  }

  /** Apply a human decision on a step card. Returns 'retry' | 'stop'. */
  async _applyStepDecision(run, step, card) {
    if (card.decision === 'abort') {
      run.status = 'failed';
      run.error = `步骤 ${step.index + 1} 被人工中止`;
      await this._persistRuns();
      return 'stop';
    }
    if (card.decision === 'skip') {
      this._exception(run, step, 'skip', card.note ?? '(人工跳过)', 'ui');
      step.status = 'skipped';
      await this._persistRuns();
      return 'stop';
    }
    if (card.decision === 'takeover') {
      this._exception(run, step, 'takeover', card.note ?? '(人工接管)', 'ui');
      run.status = 'paused';
      run.phase = 'paused';
      run.takeoverStepId = step.id;
      await this._persistRuns();
      return 'stop';
    }
    // retry: user grants one more attempt (repeatable, each retry needs a new card)
    step.maxAttempts += 1;
    step.status = 'running';
    step.lastFeedback = card.note ?? step.lastFeedback ?? null;
    await this._persistRuns();
    return 'retry';
  }

  async _runChecks(run, step, checks) {
    const results = [];
    let pass = true;
    for (const check of checks ?? []) {
      let result = null;
      let errorText = null;
      try {
        result = await this._shell(run, check.run, Number(check.timeoutMs ?? step?.checkTimeoutMs ?? 600000));
      } catch (error) {
        errorText = error?.message ?? String(error);
      }
      const stdout = result?.stdout?.text ?? '';
      const exitCode = result?.exitCode ?? null;
      const expectExit = Number.isInteger(check.expectExit) ? check.expectExit : 0;
      let ok = errorText === null && exitCode === expectExit && !result?.timedOut;
      if (ok && check.expect !== undefined) ok = matchExpect(stdout, check.expect);
      results.push({ cmd: check.run, exitCode, ok, error: errorText });
      if (!ok) pass = false;
      this._evidence(run, step, {
        kind: 'machine',
        label: `check: ${check.run}`,
        cmd: check.run,
        exitCode,
        tail: (errorText ?? stdout).slice(-TAIL_BYTES),
        hash: sha256(`${exitCode}:${stdout}:${errorText ?? ''}`),
        pass: ok,
      });
    }
    const summary = results.length === 0
      ? '(该步没有机器检查，需人工判断)'
      : results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.cmd} (exit ${r.exitCode ?? '-'})${r.error ? `\n  ${r.error}` : ''}`).join('\n');
    return { pass, summary: `${summary}\n`, results };
  }

  // ── report ─────────────────────────────────────────────────────────

  async _reportNode(run, node) {
    run.status = 'acceptance';
    run.phase = 'acceptance';
    const params = effectiveParams(node.use, node.with ?? {});
    const steps = run.steps ?? [];
    const changedFiles = new Set();
    for (const ev of run.evidences) {
      if (ev.kind === 'structural' && ev.tail && ev.tail !== '(无改动)') {
        for (const line of ev.tail.split('\n')) {
          const file = line.trim().split(/\s+/).pop();
          if (file) changedFiles.add(file);
        }
      }
    }
    const warnings = [];
    for (const step of steps) {
      if ((step.checkList ?? []).length === 0) warnings.push(`步骤 ${step.index + 1}（${step.title}）没有机器检查，依靠人工判断`);
    }
    run.report = {
      flow: run.flow,
      templateVersion: run.templateVersion,
      params: run.params,
      planHash: run.plan?.hash ?? null,
      verdict: steps.every((s) => s.status === 'done') ? 'pass' : 'pass_with_exceptions',
      criteria: (run.plan?.criteria ?? []).map((c) => ({ id: c.id, text: c.text })),
      criteriaNote: '验收口径与证据的对应关系由签收人确认；各步证据见 steps[].evidenceIds',
      steps: steps.map((s) => ({
        id: s.id,
        title: s.title,
        status: s.status,
        attempts: s.attempts,
        evidenceIds: s.evidenceIds,
      })),
      exceptions: run.exceptions,
      changedFiles: [...changedFiles],
      evidenceCount: run.evidences.length,
      warnings: params.includeRisks === false ? [] : warnings,
      generatedAt: nowIso(),
    };
    await this._persistRuns();

    if (steps.every((s) => s.status === 'done' || s.status === 'skipped')) {
      const card = await this._requireCard(run, {
        kind: 'signoff',
        risk: 'low',
        title: '终验签收',
        detail: {
          verdict: run.report.verdict,
          steps: run.report.steps.map((s) => `${s.id} ${s.status}`),
          exceptions: run.exceptions.length,
          warnings: run.report.warnings,
        },
      });
      if (card.decision === 'approve') {
        run.status = 'completed';
        run.error = null;
      } else {
        run.status = 'cancelled';
        run.error = '终验被拒绝';
      }
    } else {
      run.status = 'failed';
      run.error = '存在未完成的步骤';
    }
    await this._persistRuns();
  }

  // ── cards ──────────────────────────────────────────────────────────

  _addCard(run, spec) {
    const card = {
      id: newId('card'),
      status: 'pending',
      createdAt: nowIso(),
      decision: null,
      note: null,
      channel: null,
      consumed: false,
      ...spec,
    };
    run.cards.push(card);
    return card;
  }

  async _requireCard(run, spec) {
    let card = run.cards.find((c) => !c.consumed && c.kind === spec.kind && (c.stepId ?? null) === (spec.stepId ?? null));
    if (!card) {
      card = this._addCard(run, spec);
      await this._persistRuns();
    }
    if (card.status === 'pending') {
      const live = this._live(run.id);
      await new Promise((resolve) => {
        live.waiters.set(card.id, resolve);
      });
    }
    card.consumed = true;
    await this._persistRuns();
    return card;
  }

  // ── evidence / exceptions ──────────────────────────────────────────

  _evidence(run, step, data) {
    const ev = { id: newId('ev'), stepId: step?.id ?? null, at: nowIso(), ...data };
    run.evidences.push(ev);
    if (step && Array.isArray(step.evidenceIds)) step.evidenceIds.push(ev.id);
    return ev;
  }

  _exception(run, step, kind, reason, channel) {
    run.exceptions.push({
      seq: run.exceptions.length + 1,
      kind,
      stepId: step?.id ?? null,
      reason,
      channel,
      at: nowIso(),
    });
  }

  // ── shell + git ────────────────────────────────────────────────────

  async _shell(run, command, timeoutMs = 600000) {
    const request = { command, workdir: run.workspace, timeoutMs, onExpiry: 'kill', signal: this._live(run.id).abort?.signal };
    const spec = this.ctx.shell.resolve(request);
    const execution = await this.ctx.shell.execute(spec);
    const result = await execution.result();
    return result;
  }

  /** Git plumbing (snapshot/rollback) must survive cancel: never pass the aborted signal. */
  async _shellNoSignal(run, command, timeoutMs = 15000) {
    const spec = this.ctx.shell.resolve({ command, workdir: run.workspace, timeoutMs, onExpiry: 'kill' });
    const execution = await this.ctx.shell.execute(spec);
    return execution.result();
  }

  async _gitSnapshot(run) {
    try {
      const status = await this._shellNoSignal(run, 'git status --porcelain -uall', 15000);
      const untracked = (status?.stdout?.text ?? '')
        .split('\n')
        .filter((line) => line.startsWith('??'))
        .map((line) => line.slice(3).trim())
        .filter(Boolean);
      const stash = await this._shellNoSignal(run, 'git stash create', 15000);
      const hash = (stash?.stdout?.text ?? '').trim();
      return { hash: /^[0-9a-f]{7,64}$/i.test(hash) ? hash : 'HEAD', untracked, at: nowIso() };
    } catch {
      return null;
    }
  }

  /** Best-effort restore of the step-start state: tracked files + remove files the step created. */
  async _gitRollback(run, snapshot) {
    if (!this.config.rollback || !snapshot) return false;
    if (!/^([0-9a-f]{7,64}|HEAD)$/i.test(String(snapshot.hash))) return false;
    try {
      await this._shellNoSignal(run, `git checkout ${snapshot.hash} -- .`, 30000);
      const status = await this._shellNoSignal(run, 'git status --porcelain -uall', 15000);
      const current = (status?.stdout?.text ?? '')
        .split('\n')
        .filter((line) => line.startsWith('??'))
        .map((line) => line.slice(3).trim())
        .filter(Boolean);
      const before = new Set(snapshot.untracked ?? []);
      const root = path.resolve(run.workspace);
      for (const file of current) {
        if (before.has(file)) continue;
        const abs = path.resolve(root, file);
        if (!abs.startsWith(root + path.sep)) continue;
        try {
          fs.rmSync(abs, { force: true });
        } catch {
          // keep going: one unremovable file must not abort the rollback
        }
      }
      run.workspaceFingerprint = await this._gitFingerprint(run);
      return true;
    } catch {
      return false;
    }
  }

  async _gitChanged(run) {
    try {
      const result = await this._shell(run, 'git status --porcelain', 15000);
      return (result?.stdout?.text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
    } catch {
      return [];
    }
  }

  async _gitFingerprint(run) {
    try {
      const result = await this._shell(run, 'git status --porcelain', 15000);
      return sha256((result?.stdout?.text ?? '').trim());
    } catch {
      return null;
    }
  }
}
