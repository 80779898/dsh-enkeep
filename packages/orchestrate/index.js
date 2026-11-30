import { Orchestrator, DEFAULT_MANIFEST } from './lib/engine.js';
import { toolDefinitions, ORCHESTRATE_TOOLS } from './lib/tools.js';
import { createRoutes, PREFIX } from './lib/routes.js';
import { SYSTEM_PROMPT } from './lib/prompts.js';

export const name = 'dsh-orchestrate';
export const inject = ['tools', 'subagents', 'shell', 'webServer', 'systemPrompt'];

const WRITE_TOOLS = new Set(['write', 'edit', 'apply_patch', 'str_replace', 'bash', 'pwsh', 'bash_persistent', 'pwsh_persistent']);

export function apply(ctx, config = {}) {
  const engine = new Orchestrator({ ctx, config });
  const disposers = [];

  if (typeof ctx.systemPrompt?.section === 'function') {
    ctx.systemPrompt.section({ name: 'orchestrate', order: 120, text: SYSTEM_PROMPT });
  }

  for (const def of toolDefinitions(engine)) {
    disposers.push(ctx.tools.register(def));
  }

  // Two guards: root-agent-only orchestration tools, and workspace exclusivity
  // while a run is live (the user says "接管" to take over).
  try {
    ctx.on('tools/pre-execute', (exec, next) => {
      if (ORCHESTRATE_TOOLS.includes(exec?.name) && exec?.agent?.parentAgent) {
        return { kind: 'deny', reason: '编排工具只允许根 agent 调用' };
      }
      const sessionId = exec?.agent?.session?.id;
      if (sessionId && !exec?.agent?.parentAgent && WRITE_TOOLS.has(exec?.name) && engine.hasActiveRunFor(sessionId)) {
        return { kind: 'deny', reason: '编排 Run 运行中：工作区对主对话只读。要修改请说「接管」或等 Run 结束。' };
      }
      return next();
    });
  } catch {
    // Listener shape drift must never break bundle loading; execute() re-checks.
  }

  try {
    disposers.push(ctx.webServer.register({ kind: 'prefix', path: PREFIX, handler: createRoutes(engine) }));
  } catch (error) {
    ctx.logger?.warn?.(`orchestrate: web routes unavailable: ${error?.message ?? error}`);
  }

  ctx.effect(() => () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        // already disposed
      }
    }
  });

  return engine;
}

export { Orchestrator, DEFAULT_MANIFEST };
