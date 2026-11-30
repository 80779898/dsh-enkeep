/**
 * Thin wrapper over ctx.subagents so the engine never binds to one provider
 * name. One-shot children only: results are data, they never reject.
 *
 * Two hard-won details (0.2.0-rc.2):
 * - `prompt` must be a ContentBlock[] (`[{type:'text',text}]`), not a string.
 * - A provider that settles with `stopReason:'error'` is a FAILED attempt, not a
 *   result: fall through to the next provider instead of returning it.
 */

function parseJsonLoose(text) {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidates = fenced ? [fenced[1], trimmed] : [trimmed];
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      const start = candidate.indexOf('{');
      const end = candidate.lastIndexOf('}');
      if (start >= 0 && end > start) {
        try {
          return JSON.parse(candidate.slice(start, end + 1));
        } catch {
          // keep trying
        }
      }
    }
  }
  return undefined;
}

function normalize(result) {
  const text = typeof result?.output === 'string' ? result.output : '';
  const structured = result?.structured ?? parseJsonLoose(text);
  return {
    text,
    structured,
    stopReason: result?.stopReason ?? 'unknown',
    diagnostic: result?.diagnostic,
  };
}

/**
 * @param {object} ctx - plugin context providing `subagents`.
 * @param {object} spec - { provider?, parentAgent, label, prompt, tools?, signal? }
 */
export async function callSubagent(ctx, { provider, parentAgent, label, prompt, tools, signal }) {
  const request = {
    label,
    prompt: [{ type: 'text', text: String(prompt ?? '') }],
    parent: parentAgent,
    signal,
  };
  if (Array.isArray(tools) && tools.length > 0) request.toolFilter = { allow: tools };

  const names = [...new Set([provider, 'spawn', 'fork'].filter(Boolean))];
  const failures = [];
  for (const name of names) {
    try {
      const run = await ctx.subagents.start(name, request);
      let result;
      try {
        result = normalize(await run.result);
      } finally {
        try {
          await run.dispose();
        } catch {
          // disposal is best effort
        }
      }
      if (result.stopReason === 'error' && !result.structured) {
        failures.push(`${name}: ${result.diagnostic ?? 'error（无诊断）'}${result.text ? ` | text=${result.text.slice(0, 160)}` : ''}`);
        continue;
      }
      return result;
    } catch (error) {
      failures.push(`${name}: ${error?.message ?? String(error)}`);
    }
  }
  throw new Error(`子代理调用失败：${failures.join(' | ')}`);
}
