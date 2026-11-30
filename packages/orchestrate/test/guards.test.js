import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Orchestrator, DEFAULT_MANIFEST } from '../lib/engine.js';
import { validateManifest } from '../lib/validate.js';
import { tempDir, fakeAgent, makeCtx, waitFor } from './helpers.js';

test('缺少 gate 的流程被拒绝（冻结门必填）', () => {
  const manifest = JSON.parse(JSON.stringify(DEFAULT_MANIFEST));
  manifest.nodes = manifest.nodes.filter((node) => node.use !== 'core/gate@1');
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'order/gate'));
});

test('gate 在 execute 之后也被拒绝', () => {
  const manifest = JSON.parse(JSON.stringify(DEFAULT_MANIFEST));
  const gate = manifest.nodes.splice(2, 1)[0];
  manifest.nodes.splice(5, 0, gate);
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'order/gate'));
});

test('立项被拒绝 → cancelled', async () => {
  const dir = tempDir();
  const ctx = makeCtx({ plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] } });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  const agent = fakeAgent(dir);
  const created = await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: 'x' }, agent });
  await engine.resolveCard({ cardId: created.cardId, decision: 'reject', channel: 'ui' });
  await waitFor(() => engine.detail(created.runId).status === 'cancelled');
});
