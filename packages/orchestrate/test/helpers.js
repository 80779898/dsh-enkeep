import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempDir(prefix = 'orchestrate-test') {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
}

export function fakeAgent(workspace, id = 'session-test') {
  return { session: { id, cwd: workspace }, parentAgent: null };
}

export function makeCtx({ plan, shell = {}, executor = null, onSubagent = null, getAgent = null }) {
  const calls = [];
  const ctx = {
    calls,
    agents: {
      get(id) {
        return getAgent ? getAgent(id) : undefined;
      },
    },
    calls,
    subagents: {
      async start(provider, request) {
        calls.push({ kind: 'subagent', provider, label: request.label });
        let structured;
        if (request.label.includes('plan')) structured = plan;
        else if (request.label.includes('critique')) structured = { blockers: [], issues: [] };
        else if (request.label.includes('revise')) structured = plan;
        else structured = executor ?? { summary: 'done', changedFiles: [], notes: '' };
        if (onSubagent) onSubagent(request, calls.length);
        return {
          id: 'child-test',
          localAgent: undefined,
          result: Promise.resolve({ output: JSON.stringify(structured), structured, stopReason: 'completed' }),
          dispose: async () => undefined,
        };
      },
    },
    shell: {
      resolve(request) {
        return { request };
      },
      async execute(spec) {
        const command = spec.request.command;
        calls.push({ kind: 'shell', command });
        const hit = shell[command];
        const out = typeof hit === 'function' ? hit(command) : (hit ?? { exitCode: 0, stdout: '' });
        return {
          result: async () => ({
            exitCode: out.exitCode ?? 0,
            signal: null,
            timedOut: Boolean(out.timedOut),
            aborted: false,
            timeoutMs: 1000,
            stdout: { text: out.stdout ?? '' },
            stderr: { text: out.stderr ?? '' },
          }),
        };
      },
    },
  };
  return ctx;
}

export async function waitFor(predicate, { timeout = 10000, interval = 15 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
