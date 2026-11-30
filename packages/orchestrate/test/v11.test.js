import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Orchestrator } from '../lib/engine.js';
import { tempDir, fakeAgent, makeCtx, waitFor } from './helpers.js';

const TASK = 'v1.1 演示';

test('失败重试前会回滚到步骤起点快照', async () => {
  const dir = tempDir();
  const ctx = makeCtx({
    plan: {
      steps: [{ title: '总是失败', objective: '失败', files: [], checks: [{ run: 'test-check', expectExit: 0 }] }],
      criteria: [],
    },
    shell: { 'test-check': { exitCode: 1, stdout: 'boom' } },
  });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  const agent = fakeAgent(dir);
  const created = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: TASK }, agent });
  await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'nl', agent });
  const freeze = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'plan_freeze' && c.status === 'pending'));
  await engine.resolveCard({ cardId: freeze.id, decision: 'approve', channel: 'ui', agent });

  const gate = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'step_failure' && c.status === 'pending'));
  assert.ok(gate);
  const shellCalls = ctx.calls.filter((c) => c.kind === 'shell').map((c) => c.command);
  assert.equal(shellCalls.filter((c) => c === 'test-check').length, 2, '默认 2 次尝试');
  assert.ok(shellCalls.some((c) => c.startsWith('git checkout')), `retry 前应有回滚：${shellCalls.join(' | ')}`);
  const evidences = engine.detail(created.runId).evidences;
  assert.ok(evidences.some((e) => e.kind === 'rollback'));
});

test('同一工作区只允许一个活跃运行；取消后释放', async () => {
  const dir = tempDir();
  const ctx = makeCtx({
    plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] },
    shell: {},
  });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  const agent = fakeAgent(dir);
  const first = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: '第一' }, agent });
  await engine.confirmIntake(first.runId, { agent, channel: 'ui' });
  await waitFor(() => ['plan_review', 'running', 'acceptance'].includes(engine.detail(first.runId).status));

  await assert.rejects(
    () => engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: '第二' }, agent }),
    /工作区/,
  );

  await engine.control({ runId: first.runId, action: 'cancel', channel: 'ui' });
  await waitFor(() => engine.detail(first.runId).status === 'cancelled');
  const second = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: '第二' }, agent });
  assert.ok(second.runId);
});

test('面板传入 sessionId 时通过 agents.get 绑定会话', async () => {
  const dir = tempDir();
  const agent = fakeAgent(dir, 'session-panel');
  const ctx = makeCtx({
    plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] },
    shell: {},
    getAgent: (id) => (id === 'session-panel' ? agent : undefined),
  });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  const created = await engine.createRun({
    templateId: 'core/plan-execute-verify',
    params: { task: TASK },
    agent: null,
    sessionId: 'session-panel',
  });
  assert.equal(engine.detail(created.runId).sessionId ?? null, null, '摘要不暴露 sessionId');
  const run = engine.runs.items[created.runId];
  assert.equal(run.sessionId, 'session-panel');
  assert.equal(run.workspace, dir);
  await engine.confirmIntake(created.runId, { channel: 'ui' });
  await waitFor(() => engine.detail(created.runId).status === 'plan_review');
});

test('状态变化会通过 subscribe 推送给 SSE 订阅者', async () => {
  const dir = tempDir();
  const ctx = makeCtx({ plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] } });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  const hits = [];
  const unsubscribe = engine.subscribe(() => hits.push(Date.now()));
  const agent = fakeAgent(dir);
  await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: TASK }, agent });
  assert.ok(hits.length >= 1);
  unsubscribe();
  const before = hits.length;
  await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: '另一个' }, agent: fakeAgent(tempDir()) });
  assert.equal(hits.length, before, '退订后不再推送');
});
