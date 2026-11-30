import test from 'node:test';
import assert from 'node:assert/strict';
import { diffManifests, renderChangelog } from '../lib/changelog.js';

const base = {
  flow: 'core/plan-execute-verify',
  params: { task: { type: 'string', required: true } },
  nodes: [
    { id: 'plan', use: 'core/plan@1' },
    { id: 'work', use: 'core/execute@1', expand: 'per-plan-step', with: { maxAttempts: 2 } },
    { id: 'report', use: 'core/report@1' },
  ],
};

test('增加节点产生机器渲染行', () => {
  const next = JSON.parse(JSON.stringify(base));
  next.nodes.splice(1, 0, { id: 'freeze', use: 'core/gate@1' });
  const lines = diffManifests(base, next);
  assert.ok(lines.some((line) => line.includes('节点 + freeze')));
  assert.ok(lines.join('\n').includes('core/gate@1'));
});

test('删除节点产生机器渲染行', () => {
  const next = JSON.parse(JSON.stringify(base));
  next.nodes.pop();
  const lines = diffManifests(base, next);
  assert.ok(lines.some((line) => line.includes('节点 - report')));
});

test('参数变化产生前后对照', () => {
  const next = JSON.parse(JSON.stringify(base));
  next.nodes[1].with.maxAttempts = 4;
  const lines = diffManifests(base, next);
  assert.ok(lines.some((line) => line.includes('maxAttempts') && line.includes('2') && line.includes('4')));
});

test('新增参数与流程改名都被记录', () => {
  const next = JSON.parse(JSON.stringify(base));
  next.flow = 'my/flow';
  next.params.extra = { type: 'number' };
  const lines = diffManifests(base, next);
  assert.ok(lines.some((line) => line.includes('流程名')));
  assert.ok(lines.some((line) => line.includes('参数 + extra')));
});

test('无变化时给出明确说明', () => {
  const lines = diffManifests(base, JSON.parse(JSON.stringify(base)));
  assert.deepEqual(lines, ['清单未变化']);
});

test('agent 备注不进入权威正文', () => {
  const text = renderChangelog(['节点 + gate'], '顺手加的');
  assert.ok(text.includes('机器渲染'));
  assert.ok(text.includes('非权威'));
  assert.ok(text.indexOf('节点 + gate') < text.indexOf('非权威'));
});
