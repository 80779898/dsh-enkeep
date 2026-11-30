import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Orchestrator } from '../lib/engine.js';
import { createRoutes } from '../lib/routes.js';
import { tempDir, fakeAgent, makeCtx, waitFor } from './helpers.js';

const PREFIX = '/dsh-orchestrate';

function mockRes() {
  const chunks = [];
  const headers = {};
  return {
    statusCode: 200,
    ended: false,
    setHeader(key, value) {
      headers[key] = value;
    },
    writeHead(status, extra) {
      this.statusCode = status;
      Object.assign(headers, extra ?? {});
    },
    write(chunk) {
      chunks.push(String(chunk));
    },
    end(chunk) {
      if (chunk !== undefined) chunks.push(String(chunk));
      this.ended = true;
    },
    get headers() {
      return headers;
    },
    get body() {
      return chunks.join('');
    },
  };
}

function mockReq({ method = 'GET', url = PREFIX, headers = {} } = {}) {
  let closeHandler = null;
  return {
    method,
    url,
    headers,
    on(event, handler) {
      if (event === 'close') closeHandler = handler;
    },
    close() {
      if (closeHandler) closeHandler();
    },
  };
}

async function boot() {
  const dir = tempDir();
  const ctx = makeCtx({ plan: { steps: [{ title: 'A', objective: 'a', checks: [] }], criteria: [] } });
  const engine = new Orchestrator({ ctx, storeDir: path.join(dir, 'store') });
  await engine.ready;
  return { engine, dir, routes: createRoutes(engine) };
}

test('GET /state 返回 ok、模板与会话 id 字段', async () => {
  const { routes, dir } = await boot();
  const res = mockRes();
  await routes(mockReq({ url: `${PREFIX}/state` }), res);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  assert.equal(body.templates.length, 1);
  assert.ok('sessionId' in body);
  assert.ok(dir);
});

test('GET /events 是 SSE：先 hello，状态变化后推 changed，关闭时退订', async () => {
  const { engine, routes, dir } = await boot();
  const res = mockRes();
  const req = mockReq({ url: `${PREFIX}/events` });
  await routes(req, res);
  assert.equal(res.headers['content-type'], 'text/event-stream; charset=utf-8');
  assert.match(res.body, /hello/);

  await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: 'x' }, agent: fakeAgent(dir) });
  await waitFor(() => /changed/.test(res.body));

  req.close();
  assert.equal(res.ended, true);
  const afterClose = res.body;
  await engine.createRun({ templateId: 'core/plan-execute-verify', params: { task: 'y' }, agent: fakeAgent(dir) });
  assert.equal(res.body, afterClose, '退订后不再写入');
});

test('POST 缺少自定义头一律 403（CSRF 防线）', async () => {
  const { routes } = await boot();
  const res = mockRes();
  await routes(mockReq({ method: 'POST', url: `${PREFIX}/control` }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(JSON.parse(res.body).ok, false);
});

test('POST /run 需要自定义头，带上后能创建运行', async () => {
  const { routes, dir } = await boot();
  const res = mockRes();
  const headers = { 'x-dsh-orchestrate-request': '1' };
  const body = JSON.stringify({ templateId: 'core/plan-execute-verify', params: { task: '面板任务' }, sessionId: null });
  const req = mockReq({ method: 'POST', url: `${PREFIX}/run`, headers });
  req[Symbol.asyncIterator] = async function* () { yield Buffer.from(body); };
  await routes(req, res);
  const parsed = JSON.parse(res.body);
  assert.equal(parsed.ok, true);
  assert.ok(parsed.runId);
  assert.ok(dir);
});
