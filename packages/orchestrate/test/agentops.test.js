import test from 'node:test';
import assert from 'node:assert/strict';
import { callSubagent } from '../lib/agentops.js';

function fakeCtx(providers) {
  const started = [];
  return {
    started,
    subagents: {
      async start(name, request) {
        started.push({ name, request });
        const entry = providers[name];
        if (!entry) throw new Error(`no provider ${name}`);
        if (entry.throw) throw new Error(entry.throw);
        return {
          id: `child-${name}`,
          result: Promise.resolve(entry.result),
          dispose: async () => undefined,
        };
      },
    },
  };
}

const parent = { session: { id: 's1' }, ctx: {} };

test('prompt 以 ContentBlock[] 发送（字符串会破坏 child 的 turn）', async () => {
  const ctx = fakeCtx({ spawn: { result: { output: '{"ok":true}', stopReason: 'completed' } } });
  await callSubagent(ctx, { parentAgent: parent, label: 'x', prompt: 'hello' });
  assert.equal(Array.isArray(ctx.started[0].request.prompt), true);
  assert.deepEqual(ctx.started[0].request.prompt, [{ type: 'text', text: 'hello' }]);
});

test('provider 返回 stopReason=error 视为失败，继续尝试下一个 provider', async () => {
  const ctx = fakeCtx({
    spawn: { result: { output: '', stopReason: 'error' } },
    fork: { result: { output: '```json\n{"steps":[{"title":"A"}]}\n```', stopReason: 'completed' } },
  });
  const result = await callSubagent(ctx, { parentAgent: parent, label: 'plan', prompt: 'p' });
  assert.equal(ctx.started.length, 2);
  assert.equal(ctx.started[1].name, 'fork');
  assert.deepEqual(result.structured, { steps: [{ title: 'A' }] });
});

test('error 但文本里带合法 JSON 时直接采用，不浪费下一次尝试', async () => {
  const ctx = fakeCtx({ spawn: { result: { output: '{"steps":[{"title":"B"}]}', stopReason: 'error' } } });
  const result = await callSubagent(ctx, { parentAgent: parent, label: 'plan', prompt: 'p' });
  assert.deepEqual(result.structured, { steps: [{ title: 'B' }] });
  assert.equal(ctx.started.length, 1);
});

test('全部 provider 失败时抛出汇总错误', async () => {
  const ctx = fakeCtx({ spawn: { throw: 'boom-spawn' }, fork: { throw: 'boom-fork' } });
  await assert.rejects(
    () => callSubagent(ctx, { parentAgent: parent, label: 'x', prompt: 'p' }),
    (error) => /boon/i.test(error.message) === false && /boom-spawn/.test(error.message) && /boom-fork/.test(error.message),
  );
});
