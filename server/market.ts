// Candles, live prices and financials from the NSE Market Data API. The page asks /api/candles/SYMBOL, /api/financials/SYMBOL and /api/market/quotes here; only the
// server knows the token.
export interface Market { url?: string; token?: string }
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'};
const say = (status: number, error: string) => Response.json({error}, {status, headers});
const Day = /^\d{4}-\d\d-\d\d$/, Cursor = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;

/** Asks the market API, and turns whatever goes wrong into an answer without the token in it */
async function forward<T>({url, token}: Market, path: string, pick: (body: any) => T | null, ask: Fetch, wait: number): Promise<Response> {
  if (!url || !token) return say(503, 'not-set-up');
  if (!url.startsWith('https://')) return say(503, 'MARKET_API_BASE_URL must start with https://');   // or the token would travel unprotected
  let r: Response;
  // A redirect is not followed, so the token only ever goes to this address
  try { r = await ask(url.replace(/\/+$/, '') + path, {headers: {authorization: `Bearer ${token}`}, redirect: 'manual', signal: AbortSignal.timeout(wait)}); }
  catch (e) { return (e as Error).name === 'TimeoutError' ? say(504, 'The market data server took too long') : say(502, 'The market data server could not be reached'); }
  if (r.status === 401 || r.status === 403) return say(502, 'token-refused');
  if (r.status === 404) return say(404, 'The market data server does not have this stock');
  if (!r.ok) return say(502, `The market data server answered ${r.status}`);
  try { const body = pick(await r.json()); if (body) return Response.json(body, {headers}); } catch { /* not what was asked for */ }
  return say(502, 'The market data server sent something unexpected');
}

/** One page of candles: ?interval=5m&from=2026-12-29&to=2026-12-30, and &cursor= for the next page. Dates are Indian, "to" is not included. */
export async function serveCandles(request: Request, market: Market, ask: Fetch = fetch, wait = 100_000): Promise<Response> {
  const here = new URL(request.url), get = (k: string) => here.searchParams.get(k) ?? '', cursor = get('cursor');
  if (request.method !== 'GET') return say(405, 'Only GET');
  let symbol = '';
  try { symbol = decodeURIComponent(here.pathname.replace(/^\/api\/candles\//, '')); } catch { /* refused below */ }
  if (!/^[A-Z0-9&_-]{1,30}$/.test(symbol)) return say(404, 'Not found');
  if (!/^(1m|5m|15m|1h|1d)$/.test(get('interval')) || !Day.test(get('from')) || !Day.test(get('to')) || (cursor && !Cursor.test(cursor))) return say(400, 'interval, from and to are needed');
  const query = new URLSearchParams({interval: get('interval'), from: get('from'), to: get('to'), limit: '10000', ...(cursor && {cursor})});
  return forward(market, `/v1/stocks/${encodeURIComponent(symbol)}/candles?${query}`, b => Array.isArray(b.candles) ? {candles: b.candles, next_cursor: b.next_cursor} : null, ask, wait);
}

/** One company's financials. Private use only (Upstox's terms), so never for guests: both servers ask who it is before this. */
export async function serveFinancials(request: Request, market: Market, ask: Fetch = fetch, wait = 100_000): Promise<Response> {
  if (request.method !== 'GET') return say(405, 'Only GET');
  let symbol = '';
  try { symbol = decodeURIComponent(new URL(request.url).pathname.replace(/^\/api\/financials\//, '')); } catch { /* refused below */ }
  if (!/^[A-Z0-9&_-]{1,30}$/.test(symbol)) return say(404, 'Not found');
  return forward(market, `/v1/stocks/${encodeURIComponent(symbol)}/financials`, b => (b.symbol === symbol ? b : null), ask, wait);
}
/** The latest prices: ?symbols=HDFCBANK,SBIN, or of all stocks without it */
export async function serveQuotes(request: Request, market: Market, ask: Fetch = fetch, wait = 30_000): Promise<Response> {
  const symbols = new URL(request.url).searchParams.get('symbols');
  if (request.method !== 'GET') return say(405, 'Only GET');
  if (symbols !== null && (symbols.length > 16_000 || !/^[A-Z0-9&_-]{1,30}(,[A-Z0-9&_-]{1,30})*$/.test(symbols))) return say(400, 'symbols must be stock codes with commas between them');
  return forward(market, `/v1/quotes${symbols === null ? '' : `?${new URLSearchParams({symbols})}`}`, b => Array.isArray(b.quotes) ? b : null, ask, wait);
}
