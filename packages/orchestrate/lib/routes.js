const PREFIX = '/dsh-orchestrate';
const MAX_BODY = 512 * 1024;

function json(res, status, value) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(value));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  return text.trim() === '' ? {} : JSON.parse(text);
}

function urlOf(req) {
  const raw = req.url ?? PREFIX;
  const index = raw.indexOf('?');
  return index < 0 ? raw : raw.slice(0, index);
}

/**
 * Panel-facing HTTP API. Mutations require the custom request header so a
 * cross-site form cannot drive the engine (CSRF defense-in-depth alongside
 * same-origin cookies).
 */
export function createRoutes(engine) {
  return async function handler(req, res) {
    try {
      const pathname = urlOf(req);
      const method = req.method ?? 'GET';

      if (method === 'GET') {
        if (pathname === `${PREFIX}/state`) {
          const runs = engine.listRuns();
          const templates = engine.listTemplates();
          const drafts = Object.values(engine.templates.items)
            .filter((t) => t.status === 'draft')
            .map((t) => ({ id: t.id, flow: t.manifest?.flow, cardId: t.cardId, changelogText: t.changelogText ?? '' }));
          return json(res, 200, {
            ok: true,
            runs,
            templates,
            drafts,
            sessionId: engine.lastRootAgent?.session?.id ?? null,
          });
        }
        if (pathname === `${PREFIX}/events`) {
          // Server-sent events: panel gets state changes without polling.
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-store',
            connection: 'keep-alive',
          });
          res.write('data: {"type":"hello"}\n\n');
          const unsubscribe = engine.subscribe(() => {
            try {
              res.write('data: {"type":"changed"}\n\n');
            } catch {
              // client went away; close handler below cleans up
            }
          });
          const ping = setInterval(() => {
            try {
              res.write(': ping\n\n');
            } catch {
              // ignore
            }
          }, 25000);
          const close = () => {
            clearInterval(ping);
            unsubscribe();
            try {
              res.end();
            } catch {
              // ignore
            }
          };
          req.on('close', close);
          return undefined;
        }
        if (pathname === `${PREFIX}/run`) {
          const url = new URL(req.url ?? '/', 'http://localhost');
          const id = url.searchParams.get('id');
          if (!id) return json(res, 400, { ok: false, error: 'missing id' });
          return json(res, 200, { ok: true, run: engine.detail(id) });
        }
        return json(res, 404, { ok: false, error: 'not found' });
      }

      if (method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' });
      if (req.headers['x-dsh-orchestrate-request'] !== '1') {
        return json(res, 403, { ok: false, error: 'missing orchestrate request header' });
      }
      const body = await readBody(req);

      if (pathname === `${PREFIX}/run`) {
        const created = await engine.createRun({
          templateId: body.templateId,
          params: body.params ?? {},
          agent: null,
          sessionId: body.sessionId ?? null,
        });
        await engine.resolveCard({ cardId: created.cardId, decision: 'approve', channel: 'ui' });
        return json(res, 200, { ok: true, ...created });
      }
      if (pathname === `${PREFIX}/intake`) {
        const created = await engine.confirmIntake(body.runId, { channel: 'ui' });
        return json(res, 200, created);
      }
      if (pathname === `${PREFIX}/gate`) {
        const result = await engine.resolveCard({
          cardId: body.cardId,
          decision: body.decision,
          channel: 'ui',
          note: body.note ?? null,
        });
        return json(res, 200, result);
      }
      if (pathname === `${PREFIX}/control`) {
        const result = await engine.control({ runId: body.runId, action: body.action, channel: 'ui', note: body.note ?? null });
        return json(res, 200, result);
      }
      if (pathname === `${PREFIX}/takeover`) {
        const result = await engine.takeoverRevalidate(body.runId);
        return json(res, 200, result);
      }
      if (pathname === `${PREFIX}/save`) {
        const result = await engine.saveDraft({ draftId: body.draftId, cardId: body.cardId, channel: 'ui' });
        return json(res, 200, result);
      }
      return json(res, 404, { ok: false, error: 'not found' });
    } catch (error) {
      return json(res, 500, { ok: false, error: error?.message ?? String(error) });
    }
  };
}

export { PREFIX };
