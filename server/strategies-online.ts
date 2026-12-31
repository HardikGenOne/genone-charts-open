// For the website online: passes the page's questions about strategies to the engine on Render, which keeps them in Neon.
import {type Alerts, foreign} from './alerts';
const headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'};
const say = (status: number, error: string) => Response.json({error}, {status, headers});
export const isStrategies = (path: string) => path === '/api/strategies' || path.startsWith('/api/strategies/');
export async function passStrategies(request: Request, {url, token}: Alerts, ask: (url: string, init: RequestInit) => Promise<Response> = fetch, wait = 90_000): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^\/api/, ''), {method} = request;
  if (!/^\/strategies(\/[^/]+)?$/.test(path)) return say(404, 'Not found');
  if (!['GET', 'PUT', 'DELETE'].includes(method)) return say(405, 'Not allowed');
  if (foreign(request)) return say(403, 'Not allowed');
  if (!url || !token) return say(404, 'not-set-up');       // the page then keeps them in the browser
  if (!url.startsWith('https://')) return say(503, 'ALERTS_API_BASE_URL must start with https://');
  try {
    const body = method === 'PUT' ? await request.text() : undefined;
    if (body && body.length > 1_300_000) return say(413, 'The code is too long');
    const r = await ask(url.replace(/\/+$/, '') + path, {method, headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}, body, redirect: 'manual', signal: AbortSignal.timeout(wait)});
    if (r.status === 401) return say(502, 'The password of the engine is not right');
    return Response.json(await r.json(), {status: r.status, headers});
  } catch (e) { return (e as Error).name === 'TimeoutError' ? say(504, 'The server with your strategies took too long') : say(502, 'The server with your strategies could not be reached'); }
}
