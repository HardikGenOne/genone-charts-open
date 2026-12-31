// The website on Cloudflare. Everyone gets the pages. Prices, results, financials, logos, alerts and strategies are only for the owner: someone who
// logged in with the owner's ID and password, or came through Cloudflare Access while that is switched on.
// Without OWNER_LOGIN and Access nobody is the owner, so a half-finished setup can't make the data public.
import {createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey} from 'jose';
import type {DurableObjectNamespace, Fetcher, R2Bucket} from '@cloudflare/workers-types';
import {isAlerts, serveAlerts} from './alerts';
import {r2, serveData} from './data';
import {type Count, guarded, hasSession, publicFile, readLogin, refused, serveLogin} from './login';
import {serveCandles, serveFinancials, serveQuotes} from './market';
import {isStrategies, passStrategies} from './strategies-online';
export {Guesses} from './guesses';
export interface Env { ASSETS: Fetcher; DATA: R2Bucket; GUESSES?: DurableObjectNamespace; OWNER_LOGIN?: string; ACCESS_TEAM?: string; ACCESS_AUD?: string; MARKET_API_BASE_URL?: string; MARKET_API_TOKEN?: string; ALERTS_API_BASE_URL?: string; ALERTS_API_TOKEN?: string }

const keys = new Map<string, JWTVerifyGetKey>();
const keysOf = (team: string) => { let k = keys.get(team); if (!k) keys.set(team, k = createRemoteJWKSet(new URL(`${team}/cdn-cgi/access/certs`))); return k; };
export async function signedIn(request: Request, env: Pick<Env, 'ACCESS_TEAM' | 'ACCESS_AUD'>, find = keysOf) {
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token || !env.ACCESS_TEAM || !env.ACCESS_AUD) return false;
  const team = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  try { await jwtVerify(token, find(team), {issuer: team, audience: env.ACCESS_AUD}); return true; } catch { return false; }
}
const counter = (space: DurableObjectNamespace | undefined): Count => async (who, right) => {
  if (!space) throw new Error('GUESSES is missing');
  const r = await space.get(space.idFromName('all')).fetch('https://guesses/', {method: 'POST', body: JSON.stringify({who, right})});
  if (!r.ok) throw new Error(`the counter answered ${r.status}`);
  return (await r.json() as {wait: number}).wait;
};
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const {pathname, origin} = new URL(request.url), login = readLogin(env.OWNER_LOGIN), access = await signedIn(request, env);
    const answer = await serveLogin(request, {login, count: counter(env.GUESSES), address: request.headers.get('cf-connecting-ip') ?? 'unknown', owner: access});
    if (answer) return answer;
    const page = async (path: string) => guarded(await env.ASSETS.fetch(new Request(origin + path, {method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers: request.headers}) as never) as unknown as Response);
    if (!access && !await hasSession(request, login)) { const file = publicFile(pathname); return file ? page(file) : refused(); }
    if (pathname.startsWith('/data/')) return serveData(request, r2(env.DATA));
    const market = {url: env.MARKET_API_BASE_URL, token: env.MARKET_API_TOKEN};
    if (pathname.startsWith('/api/candles/')) return serveCandles(request, market);
    if (pathname.startsWith('/api/financials/')) return serveFinancials(request, market);
    if (pathname === '/api/market/quotes') return serveQuotes(request, market);
    if (isAlerts(pathname)) return serveAlerts(request, {url: env.ALERTS_API_BASE_URL, token: env.ALERTS_API_TOKEN});
    if (isStrategies(pathname)) return passStrategies(request, {url: env.ALERTS_API_BASE_URL, token: env.ALERTS_API_TOKEN});
    return page(pathname);
  },
};
