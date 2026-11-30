import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Orchestrator } from '../lib/engine.js';
import { tempDir, fakeAgent, makeCtx, waitFor } from './helpers.js';

const TASK = '漂移检测演示';

/** git status: clean for the first 4 reads, then dirty (外部改动) forever. */
function flakyGitStatus() {
  let calls = 0;
  return () => {
    calls += 1;
    return { exitCode: 0, stdout: calls >= 5 ? ' M ext.txt' : '' };
  };
}

test('步骤之间出现外部改动 → 漂移高危卡；接受后继续直到完成', async () => {
  const dir = tempDir();
  const ctx = makeCtx({
    plan: {
      steps: [
        { title: 'A', objective: 'a', files: [], checks: [{ run: 'test-check', expectExit: 0 }] },
        { title: 'B', objective: 'b', files: [], checks: [{ run: 'test-check', expectExit: 0 }] },
      ],
      criteria: [{ id: 'c1', text: '完成' }],
    },
    shell: {
      'test-check': { exitCode: 0 },
      'git status --porcelain': flakyGitStatus(),
    },
  });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  const agent = fakeAgent(dir);
  const created = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: TASK }, agent });
  await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'nl', agent });
  const freeze = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'plan_freeze' && c.status === 'pending'));
  await engine.resolveCard({ cardId: freeze.id, decision: 'approve', channel: 'ui', agent });

  const drift = await waitFor(() =>
    engine.detail(created.runId).cards.find((c) => c.kind === 'step_failure' && c.status === 'pending' && c.detail?.drift),
  );
  assert.ok(String(drift.title).includes('漂移'));

  await engine.resolveCard({ cardId: drift.id, decision: 'retry', channel: 'ui' });
  const signoff = await waitFor(() => engine.detail(created.runId).cards.find((c) => c.kind === 'signoff' && c.status === 'pending'));
  await engine.resolveCard({ cardId: signoff.id, decision: 'approve', channel: 'nl' });
  await waitFor(() => engine.detail(created.runId).status === 'completed');

  const final = engine.detail(created.runId);
  assert.equal(final.steps.length, 2);
  assert.ok(final.steps.every((s) => s.status === 'done'));
  assert.equal(final.exceptions.length, 0);
});

test('workspace 独占：活跃 Run 的会话判定为占用', async () => {
  const dir = tempDir();
  const ctx = makeCtx({ plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] } });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  const agent = fakeAgent(dir);
  const created = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: TASK }, agent });
  assert.equal(engine.hasActiveRunFor('session-test'), false, 'awaiting_intake 不算占用');
  await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'nl', agent });
  await waitFor(() => engine.detail(created.runId).status === 'plan_review');
  assert.equal(engine.hasActiveRunFor('session-test'), true);
});
