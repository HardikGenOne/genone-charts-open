// Passes the page's questions about alerts to the alerts engine. Only the server knows that engine's token.
export interface Alerts { url?: string; token?: string }
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
const headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'};
const say = (status: number, error: string) => Response.json({error}, {status, headers});

/** Another website open in the same browser must not be able to change alerts */
export function foreign(request: Request) {
  if (request.method === 'GET') return false;
  const from = request.headers.get('origin'), site = request.headers.get('sec-fetch-site');
  return (from !== null && from !== new URL(request.url).origin) || (site !== null && site !== 'same-origin') || (request.method !== 'DELETE' && !request.headers.get('content-type')?.startsWith('application/json'));
}
export const isAlerts = (path: string) => path === '/api/alerts' || path === '/api/paper' || path.startsWith('/api/alerts/');
export async function serveAlerts(request: Request, {url, token}: Alerts, ask: Fetch = fetch, wait = 90_000): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^\/api/, ''), {method} = request;
  if (!/^(\/paper|\/alerts(\/\d{1,9}|\/telegram|\/telegram\/test)?)$/.test(path)) return say(404, 'Not found');
  if (path === '/paper' && method !== 'GET') return say(405, 'Only GET');
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) return say(405, 'Not allowed');
  if (foreign(request)) return say(403, 'Not allowed');
  if (!url || !token) return say(503, 'not-set-up');
  if (!url.startsWith('https://')) return say(503, 'ALERTS_API_BASE_URL must start with https://');
  try {
    const r = await ask(url.replace(/\/+$/, '') + path, {method, headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}, body: method === 'POST' || method === 'PATCH' ? await request.text() : undefined, redirect: 'manual', signal: AbortSignal.timeout(wait)});
    if (r.status === 401) return say(502, 'token-refused');
    return Response.json(await r.json(), {status: r.status, headers});
  } catch (e) { return (e as Error).name === 'TimeoutError' ? say(504, 'The alerts server took too long') : say(502, 'The alerts server could not be reached'); }
}
