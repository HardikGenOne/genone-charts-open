// The addresses the alerts engine answers. The website's own server passes the page's questions on to them.
import {type Engine, Refused} from './engine';
const headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'};
const answer = (body: unknown, status = 200) => Response.json(body, {status, headers});

export async function answerAlerts(request: Request, engine: Engine): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^\/api/, ''), {method} = request, id = +(/^\/alerts\/(\d{1,9})$/.exec(path)?.[1] ?? 0);
  try {
    let body: any = {};
    if (method === 'POST' || method === 'PATCH') {
      const text = await request.text();
      if (text.length > 5000) throw new Refused('Too long', 413);
      try { body = JSON.parse(text || '{}'); } catch { throw new Refused('This is not JSON'); }
      if (!body || typeof body !== 'object') throw new Refused('This is not JSON');
    }
    if (path === '/paper' && method === 'GET') return engine.paper ? answer(engine.paper.view()) : answer({error: 'not-set-up'}, 404);
    if (path === '/alerts' && method === 'GET') return answer(await engine.view());
    if (path === '/alerts' && method === 'POST') return answer(await engine.add(body), 201);
    if (id && method === 'PATCH') return answer(await engine.change(id, body));
    if (id && method === 'DELETE') { await engine.remove(id); return answer({}); }
    if (path === '/alerts/telegram' && method === 'POST') return answer(await engine.connect());
    if (path === '/alerts/telegram' && method === 'DELETE') { await engine.disconnect(); return answer({}); }
    if (path === '/alerts/telegram/test' && method === 'POST') { await engine.test(); return answer({}); }
    return answer({error: 'Not found'}, 404);
  } catch (e) {
    if (e instanceof Refused) return answer({error: e.message}, e.status);
    console.error('Alerts:', (e as Error).message);
    return answer({error: 'The alert could not be saved just now. Try again in a moment'}, 500);
  }
}
