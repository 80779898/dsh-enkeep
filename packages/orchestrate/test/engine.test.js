import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Orchestrator, DEFAULT_MANIFEST } from '../lib/engine.js';
import { toolDefinitions } from '../lib/tools.js';
import { tempDir, fakeAgent, makeCtx, waitFor } from './helpers.js';

const TASK = '给项目加功能并保证测试通过';

function makePlan(count = 1) {
  return {
    steps: Array.from({ length: count }, (_, index) => ({
      title: `步骤${index + 1}`,
      objective: `完成第${index + 1}件事`,
      files: ['a.txt'],
      checks: [{ run: 'test-check', expectExit: 0 }],
    })),
    criteria: [{ id: 'c1', text: '测试通过' }],
  };
}

async function boot({ plan, shell, storeDir }) {
  const ctx = makeCtx({ plan, shell });
  const engine = new Orchestrator({ ctx, storeDir });
  await engine.ready;
  return { engine, ctx };
}

async function startRun(engine, dir) {
  const agent = fakeAgent(dir);
  const created = await engine.createRun({
    templateId: 'core/plan-execute-verify',
    params: { task: TASK },
    agent,
  });
  await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'nl', agent });
  const freeze = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'plan_freeze' && c.status === 'pending'));
  await engine.resolveCard({ cardId: freeze.id, decision: 'approve', channel: 'ui', agent });
  return { created, agent };
}

test('happy path：计划 → 冻结 → 逐步执行 → 终验签收 → completed', async () => {
  const dir = tempDir();
  const { engine } = await boot({ plan: makePlan(2), shell: { 'test-check': { exitCode: 0 } }, storeDir: path.join(dir, 'store') });
  const { created } = await startRun(engine, dir);

  const signoff = await waitFor(() => {
    const detail = engine.detail(created.runId);
    const stepsDone = detail.steps.length === 2 && detail.steps.every((s) => s.status === 'done');
    return stepsDone && detail.cards.find((c) => c.kind === 'signoff' && c.status === 'pending');
  });

  const mid = engine.detail(created.runId);
  assert.equal(mid.plan.steps.length, 2);
  assert.equal(mid.plan.hash.length, 64);
  assert.equal(mid.status, 'acceptance');

  await engine.resolveCard({ cardId: signoff.id, decision: 'approve', channel: 'nl' });
  await waitFor(() => engine.detail(created.runId).status === 'completed');

  const final = engine.detail(created.runId);
  assert.equal(final.report.verdict, 'pass');
  assert.equal(final.exceptions.length, 0);
  assert.ok(final.evidences.filter((e) => e.kind === 'machine').length >= 2);
});

test('验证失败重试耗尽：高危卡拒绝 NL 转达，UI 跳过后记录例外', async () => {
  const dir = tempDir();
  const { engine } = await boot({ plan: makePlan(1), shell: { 'test-check': { exitCode: 1, stdout: 'boom' } }, storeDir: path.join(dir, 'store') });
  const { created } = await startRun(engine, dir);

  const card = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'step_failure' && c.status === 'pending'));
  await assert.rejects(() => engine.resolveCard({ cardId: card.id, decision: 'skip', channel: 'nl' }), /高危/);

  await engine.resolveCard({ cardId: card.id, decision: 'skip', channel: 'ui', note: '环境问题，人工跳过' });
  const signoff = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'signoff' && c.status === 'pending'));
  await engine.resolveCard({ cardId: signoff.id, decision: 'approve', channel: 'nl' });
  await waitFor(() => engine.detail(created.runId).status === 'completed');

  const final = engine.detail(created.runId);
  assert.equal(final.steps[0].status, 'skipped');
  assert.equal(final.exceptions.length, 1);
  assert.equal(final.exceptions[0].kind, 'skip');
  assert.equal(final.report.verdict, 'pass_with_exceptions');
});

test('取消是高危：NL 通道被拒绝', async () => {
  const dir = tempDir();
  const { engine } = await boot({ plan: makePlan(1), shell: { 'test-check': { exitCode: 0 } }, storeDir: path.join(dir, 'store') });
  const { created } = await startRun(engine, dir);
  await assert.rejects(() => engine.control({ runId: created.runId, action: 'cancel', channel: 'nl' }), /面板/);
});

test('进程重启：运行标记 interrupted，UI 决策后继续到完成', async () => {
  const dir = tempDir();
  const storeDir = path.join(dir, 'store');
  const a = await boot({ plan: makePlan(1), shell: { 'test-check': { exitCode: 1 } }, storeDir });
  const { created } = await startRun(a.engine, dir);
  const card = await waitFor(() => a.engine.detail(created.runId).cards.find((c) => c.kind === 'step_failure' && c.status === 'pending'));

  const b = await boot({ plan: makePlan(1), shell: { 'test-check': { exitCode: 1 } }, storeDir });
  assert.equal(b.engine.detail(created.runId).status, 'interrupted');

  const agent = fakeAgent(dir);
  await b.engine.resolveCard({ cardId: card.id, decision: 'skip', channel: 'ui', agent });
  const signoff = await waitFor(() => b.engine.detail(created.runId).cards.find((c) => c.kind === 'signoff' && c.status === 'pending'));
  await b.engine.resolveCard({ cardId: signoff.id, decision: 'approve', channel: 'nl' });
  await waitFor(() => b.engine.detail(created.runId).status === 'completed');
  assert.equal(b.engine.detail(created.runId).steps[0].status, 'skipped');
});

test('冻结门拒绝 → cancelled', async () => {
  const dir = tempDir();
  const { engine } = await boot({ plan: makePlan(1), storeDir: path.join(dir, 'store') });
  const agent = fakeAgent(dir);
  const created = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: TASK }, agent });
  await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'nl', agent });
  const freeze = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'plan_freeze' && c.status === 'pending'));
  await engine.resolveCard({ cardId: freeze.id, decision: 'reject', channel: 'ui' });
  await waitFor(() => engine.detail(created.runId).status === 'cancelled');
});

test('草稿：校验失败返回结构化错误；保存内置流程会 fork 为 my/', async () => {
  const dir = tempDir();
  const { engine } = await boot({ plan: makePlan(1), storeDir: path.join(dir, 'store') });

  const bad = await engine.createDraft({ manifest: { flow: 'my/x', params: {}, nodes: [{ use: 'core/magic@1' }] } });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length > 0);

  const good = await engine.createDraft({ manifest: DEFAULT_MANIFEST });
  assert.equal(good.ok, true);
  assert.ok(String(good.changelogText).includes('机器渲染'));

  const saved = await engine.saveDraft({ draftId: good.draftId, cardId: good.cardId });
  assert.equal(saved.templateId, 'my/plan-execute-verify');
  assert.equal(saved.forked, true);
});

test('子代理调用编排工具被拒绝', async () => {
  const dir = tempDir();
  const { engine } = await boot({ plan: makePlan(1), storeDir: path.join(dir, 'store') });
  const compose = toolDefinitions(engine).find((tool) => tool.name === 'orchestrate_compose');
  const subagentExec = { agent: { parentAgent: {}, session: { id: 'child' } } };
  await assert.rejects(() => compose.execute({ manifest: DEFAULT_MANIFEST }, subagentExec), /根 agent/);
});
