// The website on this Mac:  bun run start   Only this Mac can reach it, so it needs no login.
// With LOGIN=on it asks for one and has a guest mode, exactly as online ("Try Guest Mode.command").
import {join} from 'node:path';
import {foreign, isAlerts, serveAlerts} from './alerts';
import {answerAlerts} from './alerts/api';
import {localAlerts} from './alerts/local';
import {serveData, type Source} from './data';
import {forget, memoryShelf, queue, tryOnce} from './guesses';
import {type Count, guarded, hasSession, publicFile, readLogin, refused, serveLogin} from './login';
import {type Market, serveCandles, serveFinancials, serveQuotes} from './market';
import {isStrategies, serveStrategies} from './strategies';
const root = decodeURIComponent(new URL('../', import.meta.url).pathname), port = +(process.env.PORT ?? 4600);
const folder: Source = {
  async get(key) {
    const f = Bun.file(join(root, 'data', key));
    return (await f.exists()) ? {body: f, etag: `"${f.size.toString(36)}-${f.lastModified.toString(36)}"`, size: f.size} : null;
  },
};
/** A token that one of the "Set Up" commands saved in this Mac's Keychain */
async function saved(name: string): Promise<string | undefined> {
  if (process.platform !== 'darwin') return undefined;
  const kept = Bun.spawn(['security', 'find-generic-password', '-a', 'genone-charts', '-s', name, '-w'], {stdout: 'pipe', stderr: 'ignore'});
  return (await new Response(kept.stdout).text()).trim() || undefined;
}
/** From the environment, or else the token that "Set Up Live Prices.command" saved in the Keychain. Read each time, so a new token works at once. */
async function market(): Promise<Market> {
  const url = process.env.MARKET_API_BASE_URL;
  return {url, token: process.env.MARKET_API_TOKEN || await saved('GenOne Charts market API token')};
}
/** Asked for again only after a minute, because the engine needs the tokens every 2 seconds */
const minute = <T,>(get: () => Promise<T>) => { let at = 0, kept: Promise<T>; return () => { if (Date.now() - at > 60_000) { at = Date.now(); kept = get(); } return kept; }; };
/** The online alerts engine once .env names it. Until then the alerts run in here, on this Mac. */
const online = process.env.ALERTS_API_BASE_URL ? {url: process.env.ALERTS_API_BASE_URL, token: process.env.ALERTS_API_TOKEN || await saved('GenOne Charts alerts engine token')} : null;
const here = online || process.env.ALERTS === 'off' ? null : await localAlerts(process.env.ALERTS_FOLDER ?? join(root, 'data/alerts'), minute(market), minute(async () => process.env.TELEGRAM_BOT_TOKEN || await saved('GenOne Charts Telegram bot token'))).catch(e => { console.error('Alerts could not start:', e.message); return null; });
const gated = process.env.LOGIN === 'on', shelf = memoryShelf(), turn = queue(), count: Count = async (who, right) => turn(async () => right ? (await forget(shelf, who), 0) : tryOnce(shelf, who));
/** Read each time, so a login set up meanwhile works at once */
const login = async () => gated ? readLogin(process.env.OWNER_LOGIN || await saved('GenOne Charts owner login')) : null;
Bun.serve({
  hostname: '127.0.0.1', port, idleTimeout: 120,   // the market data server can take a minute to wake
  async fetch(request) {
    let {pathname} = new URL(request.url);
    const {hostname} = new URL(request.url);
    if (hostname !== 'localhost' && hostname !== '127.0.0.1') return new Response('Not here', {status: 421});   // another site's name pointed at this Mac
    if (gated || pathname === '/api/session') {
      const own = await login(), answer = await serveLogin(request, {login: own, count, address: 'this Mac', owner: !gated});
      if (answer) return answer;
      if (gated && !await hasSession(request, own)) { const file = publicFile(pathname); if (!file) return refused(); pathname = file; }
    }
    if (pathname.startsWith('/data/')) return serveData(request, folder);
    if (pathname.startsWith('/api/candles/')) return serveCandles(request, await market());
    if (pathname.startsWith('/api/financials/')) return serveFinancials(request, await market());
    if (pathname === '/api/market/quotes') return serveQuotes(request, await market());
    if (isStrategies(pathname)) return serveStrategies(request, process.env.STRATEGIES_FOLDER ?? join(root, 'data/strategies'));
    if (isAlerts(pathname)) return here ? (foreign(request) ? new Response('Not allowed', {status: 403}) : answerAlerts(request, here)) : serveAlerts(request, online ?? {});
    const wanted = decodeURIComponent(pathname), safe = !wanted.includes('..') && /\.\w+$/.test(wanted), f = Bun.file(join(process.env.DIST ?? join(root, 'dist'), safe ? wanted : 'index.html'));
    if (!(await f.exists())) return new Response(safe ? 'Not found' : 'The website has not been built yet. Run: bun run build', {status: 404});
    return guarded(new Response(f, {headers: {'cache-control': wanted.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache'}}));
  },
});
console.log(`GenOne Charts is running at http://localhost:${port}`);
