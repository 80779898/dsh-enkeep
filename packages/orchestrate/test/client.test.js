import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');

/** Minimal stand-in for the web shell module table. */
function fakeRequire(name) {
  if (name === 'react') {
    return {
      createElement: (tag, props, ...children) => ({ tag, props, children }),
      useState: (value) => [value, () => undefined],
      useCallback: (fn) => fn,
      useEffect: () => undefined,
    };
  }
  throw new Error(`unexpected require: ${name}`);
}

function loadClient() {
  let registered = null;
  globalThis.window = {
    __ModuleLoader__: {
      load(entry) {
        registered = entry;
      },
    },
  };
  // eslint-disable-next-line no-new-func
  new Function(source)();
  assert.ok(registered, 'client bundle must call __ModuleLoader__.load');
  assert.equal(registered.id, 'dsh-orchestrate', 'module id must equal package name');
  return registered.factory(fakeRequire);
}

test('client bundle 以正确 id 注册并导出 apply/inject', () => {
  const exports = loadClient();
  assert.equal(exports.name, 'dsh-orchestrate-client');
  assert.equal(typeof exports.apply, 'function');
  assert.deepEqual(exports.inject, ['slots']);
});

test('apply 等 slots 就绪后注册：右栏 tab 用 key，输入框按钮用 id，工具卡片按工具名', () => {
  const exports = loadClient();
  const regs = [];
  const scope = {
    slots: {
      inject(slot, cb) {
        assert.equal(typeof slot, 'string');
        cb();
      },
      register(options, Component) {
        regs.push({ slot: options.name, options, Component });
        return () => undefined;
      },
    },
  };
  const ctx = {
    inject(services, cb) {
      assert.deepEqual(services, ['slots']);
      cb(scope);
    },
  };
  exports.apply(ctx);

  const tab = regs.find((r) => r.slot === 'sidebar.right.pane.tab');
  assert.ok(tab, 'must register sidebar.right.pane.tab');
  assert.equal(tab.options.key, 'orchestrate');
  assert.equal(typeof tab.Component, 'function');

  const title = regs.find((r) => r.slot === 'sidebar.right.pane.tab.title');
  assert.ok(title);
  assert.equal(title.options.key, 'orchestrate');

  const input = regs.find((r) => r.slot === 'conversation.input.right');
  assert.ok(input);
  assert.equal(input.options.id, 'orchestrate-input');

  const tools = regs.filter((r) => r.slot === 'tool.call.toolview');
  assert.deepEqual(
    tools.map((r) => r.options.key).sort(),
    [
      'orchestrate_compose',
      'orchestrate_control',
      'orchestrate_relay',
      'orchestrate_run',
      'orchestrate_save',
      'orchestrate_status',
    ].sort(),
  );
});

test('注册失败只告警，不抛异常（面板缺失不影响其他插件）', () => {
  const exports = loadClient();
  const ctx = {
    inject(services, cb) {
      cb({
        slots: {
          inject() {
            throw new Error('slot is not declared');
          },
          register() {
            throw new Error('unreachable');
          },
        },
      });
    },
  };
  assert.doesNotThrow(() => exports.apply(ctx));
});
