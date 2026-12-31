import {expect, test} from 'bun:test';
import {generateKeyPair, SignJWT} from 'jose';
import type {R2Bucket} from '@cloudflare/workers-types';
import {r2, serveData, type Source} from './data';
import type {Bar, Day} from '@/engine/rules.js';
import type {Stock} from '@/lib/data';
import {type Candle, extend, type Forming, loadCandles, merge, tick} from '@/lib/market';
import {boardOf, daysOf, freshInfo} from '@/lib/fresh';
import {loadList} from '@/lib/data';
import {take} from '@/lib/quotes';
import {type Market, serveCandles, serveFinancials, serveQuotes} from './market';
import worker, {type Env, signedIn} from './worker';

const file: Source = {get: async key => key === 'v1/5min/ITC.bin' ? {body: new Blob(['x']), etag: '"a"', size: 1} : null};
const ask = (path: string, headers = {}) => serveData(new Request('http://localhost' + path, {headers}), file);

test('serves known files only, and never to shared caches', async () => {
  const r = await ask('/data/v1/5min/ITC.bin?v=1');
  expect(r.status).toBe(200);
  expect(r.headers.get('cache-control')).toContain('private');
  expect((await ask('/data/v1/5min/ITC.bin', {'if-none-match': '"a"'})).status).toBe(304);
  for (const p of ['/data/v1/5min/NOPE.bin', '/data/v1/../../package.json', '/data/raw/x.zip', '/data/v1/5min/%2e%2e%2fx.bin', '/data/v1/financials/NOPE.json', '/data/v1/days/2026-12-28.json', '/data/v1/days/../days.json', '/data/financials-source/isin.json']) expect((await ask(p)).status).toBe(404);
});
test('reads R2, including an unchanged file', async () => {
  const asked = new Set<string>(), bucket = {get: async (key: string, o?: {onlyIf: {etagDoesNotMatch: string}}) => (asked.add(key), {httpEtag: '"a"', size: 1, ...(o?.onlyIf.etagDoesNotMatch === 'a' ? {} : {body: new Blob(['x']).stream()})})} as unknown as R2Bucket;
  const get = (h = {}) => serveData(new Request('http://x/data/v1/list.json', {headers: h}), r2(bucket));
  expect(await (await get()).text()).toBe('x');
  expect((await get({'if-none-match': '"a"'})).status).toBe(304);
  expect([...asked]).toEqual(['website/v1/list.json']);     // nothing outside its folder of the shared bucket
});
test('online, no data is served without a valid sign-in', async () => {
  const env = {ACCESS_TEAM: 'me', ACCESS_AUD: 'site', ASSETS: {fetch: async () => new Response('page')}} as unknown as Env;
  for (const p of ['/data/v1/list.json', '/api/candles/ITC?interval=5m&from=2026-12-29&to=2026-12-30', '/api/market/quotes', '/api/financials/ITC', '/api/alerts', '/api/alerts/telegram', '/logos/ITC.webp']) {
    expect((await worker.fetch(new Request('http://x' + p), env)).status).toBe(401);
    expect((await worker.fetch(new Request('http://x' + p, {headers: {'cf-access-jwt-assertion': 'made.up.token'}}), {...env, ACCESS_TEAM: undefined})).status).toBe(401);
  }
  const good = await generateKeyPair('RS256'), other = await generateKeyPair('RS256');
  const sign = (key: CryptoKey, aud: string, iss = 'https://me.cloudflareaccess.com', exp = '1h') => new SignJWT({}).setProtectedHeader({alg: 'RS256'}).setAudience(aud).setIssuer(iss).setExpirationTime(exp).sign(key);
  const check = async (token: string) => signedIn(new Request('http://x', {headers: {'cf-access-jwt-assertion': token}}), env, () => async () => good.publicKey);
  expect(await check(await sign(good.privateKey, 'site'))).toBe(true);
  expect(await check(await sign(other.privateKey, 'site'))).toBe(false);
  expect(await check(await sign(good.privateKey, 'another'))).toBe(false);
  expect(await check(await sign(good.privateKey, 'site', 'https://evil.cloudflareaccess.com'))).toBe(false);
  expect(await check(await sign(good.privateKey, 'site', undefined, '-1h'))).toBe(false);
});

const market = {url: 'https://market.test', token: 'SECRET-TOKEN'}, path = '/api/candles/M%26M?interval=5m&from=2026-12-29&to=2026-12-30';
const candles = (p: string, reply: () => Response | Promise<Response>, m = market as Market) => { const asked: [string, RequestInit][] = []; return serveCandles(new Request('http://localhost' + p), m, async (u, i) => { asked.push([u, i]); return reply(); }).then(async r => ({status: r.status, text: await r.text(), cache: r.headers.get('cache-control'), all: JSON.stringify([...r.headers]), asked})); };
test('candles: the token goes to the market API and never to the page', async () => {
  const good = await candles(path, () => Response.json({candles: [], next_cursor: null, instrument_id: 'x'}, {headers: {'x-echo': 'SECRET-TOKEN'}}));
  expect(good.status).toBe(200);
  expect(good.asked[0][0]).toBe('https://market.test/v1/stocks/M%26M/candles?interval=5m&from=2026-12-29&to=2026-12-30&limit=10000');
  expect(good.asked[0][1].headers).toEqual({authorization: 'Bearer SECRET-TOKEN'});
  expect(good.asked[0][1].redirect).toBe('manual');
  expect(good.cache).toContain('no-store');
  const replies = [good, ...await Promise.all([401, 404, 422, 500, 302].map(s => candles(path, () => new Response('SECRET-TOKEN', {status: s})))), await candles(path, () => new Response('SECRET-TOKEN')), await candles(path, () => { throw new Error('SECRET-TOKEN'); })];
  expect(replies.map(r => r.status)).toEqual([200, 502, 404, 502, 502, 502, 502, 502]);
  for (const r of replies) expect(r.text + r.all).not.toContain('SECRET');
});
test('candles: strange questions and missing settings never reach the market API', async () => {
  for (const p of ['/api/candles/..%2Fx?interval=5m&from=2026-12-29&to=2026-12-30', '/api/candles/ITC', path.replace('5m', '2m'), path + '&cursor=x%0Ay', '/api/candles/%E0%A4%A?x']) { const r = await candles(p, () => new Response()); expect(r.status).toBeGreaterThanOrEqual(400); expect(r.asked.length).toBe(0); }
  for (const m of [{url: market.url}, {token: 'x'}, {url: 'http://market.test', token: 'x'}]) { const r = await candles(path, () => new Response(), m); expect([r.status, r.asked.length]).toEqual([503, 0]); }
});
test('candles: added after the stored days, on Indian time, following every page', async () => {
  const at = (t: string, close = 104) => ({timestamp: t, session_date: t.slice(0, 10), open: 100, high: 110, low: 90, close, volume: 5, complete: true});
  const start = Date.parse('2026-12-24T09:15:00Z') / 1000, bar = [start, 1, 2, 0.5, 1, 1] as Bar, day = {date: '2026-12-24', start, end: start} as Day;
  const stock = {symbol: 'X', bars: [bar], days: [day], index: new Map([[start, 0]]), info: {to: '2026-12-24', next: [1, 2, 3, 4]}, breaks: [], jumps: []} as unknown as Stock;
  const s = extend(stock, [at('2026-12-24T03:45:00Z'), at('2026-12-28T03:45:00Z'), at('2026-12-28T03:50:00Z'), at('2026-12-29T03:45:00Z')], [at('2026-12-28T00:00:00Z', 105)]);
  expect(s.bars.slice(1).map(b => new Date(b[0] * 1000).toISOString().slice(0, 16))).toEqual(['2026-12-28T09:15', '2026-12-28T09:20', '2026-12-29T09:15']);
  // The CPR of the 29th comes from the daily candle's close of 105, not the last 5-minute close of 104
  expect(s.days.map(d => [d.date, d.pivot])).toEqual([['2026-12-24', undefined], ['2026-12-28', 2], ['2026-12-29', 305 / 3]] as never);
  expect(s.daily!.get('2026-12-28')![4]).toBe(105);
  expect([stock.bars.length, stock.days.length, extend(stock, [], [])]).toEqual([1, 1, stock]);
  const real = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (u: string) => { asked.push(u); return Response.json(u.includes('cursor') ? {candles: [at('2026-12-29T03:50:00Z')], next_cursor: null} : {candles: [at('2026-12-29T03:45:00Z')], next_cursor: '2026-12-29T03:45:00Z'}); }) as never;
  try { expect((await loadCandles('M&M', '5m', '2026-12-29', '2026-12-30')).length).toBe(2); expect(asked.length).toBe(2); } finally { globalThis.fetch = real; }
});

test('quotes: forwarded with the token, for some stocks or all', async () => {
  const asked: string[] = [], ask = (p: string, reply = () => Response.json({status: 'live', quotes: []})) => serveQuotes(new Request('http://localhost/api/market/quotes' + p), market, async (u, i) => { asked.push(u + ' ' + JSON.stringify(i.headers)); return reply(); });
  expect((await ask('?symbols=HDFCBANK,M%26M')).status).toBe(200);
  expect(await (await ask('')).json()).toEqual({status: 'live', quotes: []});
  expect(asked).toEqual(['https://market.test/v1/quotes?symbols=HDFCBANK%2CM%26M {"authorization":"Bearer SECRET-TOKEN"}', 'https://market.test/v1/quotes {"authorization":"Bearer SECRET-TOKEN"}']);
  for (const p of ['?symbols=', '?symbols=a b', '?symbols=A,,B', '?symbols=' + 'A,'.repeat(9000) + 'A']) expect((await ask(p)).status).toBe(400);
  const bad = await ask('', () => new Response('SECRET-TOKEN', {status: 401}));
  expect([bad.status, await bad.text(), asked.length]).toEqual([502, '{"error":"token-refused"}', 3]);
});
test('live prices: only taken while live, kept and marked when old', () => {
  const q = (ltp: number | null, stale = false) => ({symbol: 'X', ltp, last_trade_timestamp: '2026-12-30T04:00:00Z', stale}), none = {status: 'starting', quotes: {}, closings: 0} as Parameters<typeof take>[0];
  for (const p of [{status: 'closed', quotes: [q(5)]}, {status: 'waiting', quotes: [q(5)]}, {status: 'stale', quotes: [q(5)]}, {status: 'live', quotes: [q(5, true)]}, {status: 'live', quotes: [q(null)]}] as never[]) expect(take(none, p).quotes).toEqual({});
  const live = take(none, {status: 'live', quotes: [q(5)]}), price = (f: typeof live) => [f.quotes.X.price, f.quotes.X.stale];
  expect(price(live)).toEqual([5, false]);
  for (const p of [null, {status: 'stale', quotes: [q(6)]}, {status: 'live', quotes: [q(6, true)]}, {status: 'live', quotes: [q(null)]}] as never[]) expect(price(take(live, p))).toEqual([5, true]);
  expect(price(take(take(live, null), {status: 'live', quotes: [q(6)]}))).toEqual([6, false]);
  expect([take(live, {status: 'closed', quotes: []}).closings, take(none, {status: 'closed', quotes: []}).closings]).toEqual([1, 0]);
});
test('live prices move the right candle, and the candle API has the last word', () => {
  const five = new Map<number, Forming>(), c = (t: number) => { const x = five.get(t)!; return [x.open, x.high, x.low, x.close, x.volume]; };
  expect([tick(five, 9, '2026-12-30T03:44:59Z'), tick(five, 9, '2026-12-30T10:00:00Z')]).toEqual([null, null]);
  const a = tick(five, 10, '2026-12-30T03:45:01Z')!;
  expect(new Date(a * 1000).toISOString()).toBe('2026-12-30T09:15:00.000Z');
  tick(five, 12, '2026-12-30T03:46:00Z'); tick(five, 9, '2026-12-30T03:47:00Z');
  expect([tick(five, 99, '2026-12-30T03:46:30Z'), tick(five, 9, '2026-12-30T03:47:00Z')]).toEqual([null, null]);
  expect(c(a)).toEqual([10, 12, 9, 9, null]);
  const api = (o: Partial<Candle>): Candle => ({timestamp: '2026-12-30T03:45:00Z', session_date: '2026-12-30', open: 10.5, high: 11, low: 10, close: 11, volume: 700, complete: false, ...o});
  expect(merge(five, [api({})], a + 125)).toBe(a);
  expect(c(a)).toEqual([10.5, 12, 9, 9, 700]);
  expect(merge(five, [api({})], a + 125)).toBe(null);
  const b = tick(five, 20, '2026-12-30T03:50:00Z')!;
  expect([b - a, tick(five, 1, '2026-12-30T03:49:59Z') === a]).toEqual([300, true]);
  merge(five, [api({complete: true})], b + 5);
  expect(c(a)).toEqual([10.5, 11, 10, 11, 700]);
  expect(tick(five, 1, '2026-12-30T03:49:59Z')).toBe(null);
});

test('the list brought up to now: change, CPR and which day it is for', () => {
  const info = {symbol: 'X', close: 100, change: 1, next: [1, 2, 3, 4], to: '2026-12-24', spark: [98, 99, 100]} as any, q = {price: 121, traded: '2026-12-30T04:00:00Z', stale: false};
  const c = (d: string, high: number, low: number, close: number, complete = true) => ({timestamp: d, session_date: d, open: close, high, low, close, volume: 1, complete}), candles = [c('2026-12-28', 112, 100, 110), c('2026-12-29', 121, 109, 105), c('2026-12-29', 115, 104, 110), c('2026-12-30', 130, 120, 121, false)];
  const bars = daysOf(candles, false, '2026-12-30', 600), kept = {key: '2026-12-29 hours', bars}, of = (...a: [any, any, any, any]) => freshInfo(info, ...a, '2026-12-30');
  expect(bars).toEqual([['2026-12-28', 112, 100, 110, true], ['2026-12-29', 121, 104, 110, true]]);
  const live = of(kept, kept.key, q, 'live');
  expect([live.close, live.change!.toFixed(4), live.to, live.cpr, live.ready, live.spark]).toEqual([121, '10.0000', '2026-12-30', 'today', true, [110, 110, 121]]);
  expect(live.next.map(x => +x.toFixed(3))).toEqual([110.833, 111.667, 112.5, 1.493]);
  // Without yesterday the change is not known, so none is shown
  expect([of(undefined, kept.key, q, 'live').change, of(undefined, kept.key, q, 'live').ready, of(undefined, null, undefined, 'off').change]).toEqual([null, false, 1]);
  const closed = of(kept, kept.key, undefined, 'closed');
  expect([closed.close, closed.change, closed.cpr]).toEqual([110, 0, 'next']);
  // After the close: early candles give the price, final ones also the next CPR
  const after = (complete: boolean) => { const b = daysOf([...candles.slice(0, 3), c('2026-12-30', 130, 120, 121, complete)], false, '2026-12-30', 940), k = {key: '2026-12-30 x', bars: b}; const f = of(k, k.key, q, 'closed'); return [f.close, f.cpr, +f.next[1].toFixed(3)]; };
  expect([after(false), after(true)]).toEqual([[121, 'today', 111.667], [121, 'next', 123.667]]);
});

test('the whole market is shown on one day, never as the few stocks that have loaded', async () => {
  const stocks = Array.from({length: 100}, (_, i) => ({symbol: `S${i}`, close: 100, change: 1, next: [1, 2, 3, 4], to: '2026-12-24', spark: [99, 100]})) as any[], real = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({stocks})) as never;
  try { await loadList(); } finally { globalThis.fetch = real; }
  const old = [['2026-12-29', 112, 100, 110, true]] as any, both = [...old, ['2026-12-30', 121, 90, 99, true]] as any, now = '2026-12-31';
  const board = (n: number, key: string | null, first = old) => { const days = Object.fromEntries(stocks.map((s, i) => [s.symbol, {key: 'x', bars: i < n ? both : first}])); return boardOf(stocks.map(s => freshInfo(s, days[s.symbol], key, undefined, 'closed', now)), days, key); };
  const few = board(3, null);
  expect([few.day, few.newest, few.loaded, few.moved.length, few.stocks.length, few.moved[0].close, few.moved[0].change!.toFixed(2)]).toEqual(['2026-12-29', '2026-12-30', 3, 100, 100, 110, '10.00']);
  const full = board(97, '2026-12-30 hours');
  expect([full.day, full.loaded, full.moved.length, full.moved[0].change!.toFixed(2)]).toEqual(['2026-12-30', 97, 97, '-10.00']);
  const empty = board(3, '2026-12-30 hours', []);
  expect([empty.day, empty.moved.length, empty.moved[0].change]).toEqual(['2026-12-24', 100, 1]);
});

test('financials come from the price API, without its token', async () => {
  const get = async (p: string, reply: () => Response) => { let asked = ''; const r = await serveFinancials(new Request('http://localhost' + p), market, async u => { asked = u; return reply(); }); return [r.status, await r.text(), asked]; };
  expect(await get('/api/financials/M%26M', () => Response.json({symbol: 'M&M', about: 'x'}))).toEqual([200, '{"symbol":"M&M","about":"x"}', 'https://market.test/v1/stocks/M%26M/financials']);
  expect((await get('/api/financials/ITC', () => new Response('{}', {status: 404})))[0]).toBe(404);
  expect((await get('/api/financials/ITC', () => Response.json({symbol: 'SBIN'})))[0]).toBe(502);
  expect(await get('/api/financials/..%2Fquotes', () => Response.json({}))).toEqual([404, '{"error":"Not found"}', '']);
});
