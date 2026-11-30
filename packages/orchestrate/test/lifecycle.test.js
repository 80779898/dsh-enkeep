import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Orchestrator } from '../lib/engine.js';
import { tempDir, fakeAgent, makeCtx, waitFor } from './helpers.js';

const TASK = '生命周期演示';

async function boot({ plan, shell, storeDir }) {
  const ctx = makeCtx({ plan, shell });
  const engine = new Orchestrator({ ctx, storeDir });
  await engine.ready;
  return { engine, ctx };
}

async function openRun(engine, dir) {
  const agent = fakeAgent(dir);
  const created = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: TASK }, agent });
  await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'nl', agent });
  const freeze = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'plan_freeze' && c.status === 'pending'));
  await engine.resolveCard({ cardId: freeze.id, decision: 'approve', channel: 'ui', agent });
  return { created, agent };
}

test('无机器检查的步骤必须人工签收，不能自动放行', async () => {
  const dir = tempDir();
  const { engine } = await boot({
    plan: { steps: [{ title: '无检查步骤', objective: '改点东西', files: [], checks: [] }], criteria: [{ id: 'c1', text: '人工确认' }] },
    storeDir: path.join(dir, 'store'),
  });
  const { created } = await openRun(engine, dir);

  const signoffStep = await waitFor(() =>
    engine.detail(created.runId).cards.find((c) => c.kind === 'step_signoff' && c.status === 'pending'),
  );
  const before = engine.detail(created.runId);
  assert.equal(before.steps[0].status, 'gate_pending', '没有检查的步骤不能先变 done');

  await engine.resolveCard({ cardId: signoffStep.id, decision: 'approve', channel: 'ui' });
  const final = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'signoff' && c.status === 'pending'));
  await engine.resolveCard({ cardId: final.id, decision: 'approve', channel: 'nl' });
  await waitFor(() => engine.detail(created.runId).status === 'completed');
});

test('人工接管 → 重新验证通过 → 继续到完成', async () => {
  const dir = tempDir();
  let pass = false;
  const { engine } = await boot({
    plan: {
      steps: [{ title: '需要修复', objective: '修好它', files: [], checks: [{ run: 'test-check', expectExit: 0 }] }],
      criteria: [],
    },
    shell: { 'test-check': () => ({ exitCode: pass ? 0 : 1, stdout: pass ? 'ok' : 'boom' }) },
    storeDir: path.join(dir, 'store'),
  });
  const { created } = await openRun(engine, dir);

  const gate = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'step_failure' && c.status === 'pending'));
  await engine.resolveCard({ cardId: gate.id, decision: 'takeover', channel: 'ui', note: '我接管' });
  await waitFor(() => engine.detail(created.runId).status === 'paused');

  pass = true;
  const revalidated = await engine.takeoverRevalidate(created.runId);
  assert.equal(revalidated.passed, true);

  const signoff = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'signoff' && c.status === 'pending'));
  await engine.resolveCard({ cardId: signoff.id, decision: 'approve', channel: 'nl' });
  await waitFor(() => engine.detail(created.runId).status === 'completed');
  const detail = engine.detail(created.runId);
  assert.equal(detail.exceptions.filter((e) => e.kind === 'takeover').length, 1);
});

test('confirmIntake 会把 intake 卡结算掉，不留悬挂卡', async () => {
  const dir = tempDir();
  const { engine } = await boot({
    plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] },
    storeDir: path.join(dir, 'store'),
  });
  const agent = fakeAgent(dir);
  const created = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: TASK }, agent });
  await engine.confirmIntake(created.runId, { agent, channel: 'ui' });
  const card = engine.detail(created.runId).cards.find((c) => c.kind === 'intake');
  assert.equal(card.status, 'resolved');
  assert.equal(engine.detail(created.runId).pendingCards.length, 0);
});

test('状态文件损坏不阻塞加载：隔离为 .corrupt 后从空状态启动', async () => {
  const dir = tempDir();
  const storeDir = path.join(dir, 'store');
  fs.mkdirSync(storeDir, { recursive: true });
  fs.writeFileSync(path.join(storeDir, 'runs.json'), '{ not json', 'utf8');

  const { engine } = await boot({
    plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] },
    storeDir,
  });
  assert.deepEqual(engine.listRuns(), []);
  const files = fs.readdirSync(storeDir);
  assert.ok(files.some((name) => name.startsWith('runs.json.corrupt-')), `corrupt file isolated: ${files.join(',')}`);
});
