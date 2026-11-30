import test from 'node:test';
import assert from 'node:assert/strict';
import { validateManifest } from '../lib/validate.js';
import { DEFAULT_MANIFEST } from '../lib/engine.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('默认模板清单通过校验', () => {
  const result = validateManifest(clone(DEFAULT_MANIFEST));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('未知模块被拒绝', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  manifest.nodes[0].use = 'core/magic@1';
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'node/module'));
});

test('execute 缺少 expand 被拒绝', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  delete manifest.nodes[3].expand;
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'expand/required'));
});

test('execute 后面不紧跟 verify 被拒绝', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  const [execNode, verifyNode] = [manifest.nodes[3], manifest.nodes[4]];
  manifest.nodes[3] = verifyNode;
  manifest.nodes[4] = execNode;
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'order/verify'));
});

test('节点 id 重复被拒绝', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  manifest.nodes[1].id = 'plan';
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'node/duplicate'));
});

test('步骤 tool 不能包含编排工具', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  manifest.nodes[3].with.tools = ['read', 'orchestrate_run'];
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'tools/forbidden'));
});

test('破坏性检查命令被拒绝', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  manifest.nodes[3].with.checks = [{ run: 'rm -rf dist', expectExit: 0 }];
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'check/dangerous'));
});

test('未知参数被拒绝', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  manifest.nodes[3].with.notAParam = 1;
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'param/unknown'));
});

test('参数引用必须存在', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  manifest.nodes[0].with = { maxStepsHint: '$params.missing' };
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'param/type' || e.code === 'ref/missing'));
});

test('onFail 取值受限', () => {
  const manifest = clone(DEFAULT_MANIFEST);
  manifest.nodes[3].with.onFail = 'pretend';
  const result = validateManifest(manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.code === 'onFail/value'));
});
