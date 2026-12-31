import {beforeAll, expect, test} from 'bun:test';
import {stretch} from '../src/lib/stretch';
import {Guesses, memoryShelf, tryOnce} from './guesses';
import {makeLogin, placeOf, publicFile, readLogin} from './login';
import worker, {type Env} from './worker';

// A made-up login, and few rounds so that the tests are quick
const id = 'tester', password = 'only-for-the-tests-1', rounds = 1000;
let kept = '';
beforeAll(async () => { kept = await makeLogin(id, password, rounds); });

const Real = 'REAL-DATA', asked: string[] = [];
function site(login: string | undefined = kept, more: Partial<Env> = {}) {
  const shelf = Object.assign(memoryShelf(), {list: async () => new Map(), setAlarm: async () => {}, getAlarm: async () => 1}), guesses = new Guesses({storage: shelf as never});
  const env = {OWNER_LOGIN: login, GUESSES: {idFromName: () => 'all', get: () => ({fetch: (u: string, i: RequestInit) => guesses.fetch(new Request(u, i))})},
    ASSETS: {fetch: async (r: Request) => { const {pathname} = new URL(r.url); asked.push(pathname); return new Response(`file ${pathname}`); }}, DATA: {get: async () => ({httpEtag: '"a"', size: 1, body: new Blob([Real]).stream()})}, ...more} as unknown as Env;
  return (path: string, init: RequestInit & {from?: string} = {}) => worker.fetch(new Request('https://site.test' + path, {...init, headers: {'cf-connecting-ip': init.from ?? '1.1.1.1', ...init.headers}}), env);
}
type Site = ReturnType<typeof site>;
const proofOf = async (name: string, pass: string) => stretch(name, pass, readLogin(kept)!.salt, rounds);
const send = (ask: Site, proof: unknown, more: {from?: string; headers?: Record<string, string>} = {}) => { const body = JSON.stringify({proof}); return ask('/api/login', {method: 'POST', body, from: more.from, headers: {'content-type': 'application/json', 'content-length': String(body.length), origin: 'https://site.test', ...more.headers}}); };
const cookies = (r: Response) => r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
const Private = ['/data/v1/list.json', '/data/v1/results.json', '/data/v1/5min/ITC.bin', '/data/v1/financials/ITC.json', '/api/financials/ITC', '/data/v1/days.json', '/api/candles/ITC?interval=5m&from=2026-12-29&to=2026-12-30', '/api/market/quotes', '/api/alerts', '/api/alerts/telegram', '/api/strategies', '/api/strategies/x', '/api/anything', '/logos/ITC.webp', '/server/worker.ts', '/.env', '/wrangler.jsonc'];

test('a guest gets the page and its files, and no data', async () => {
  const ask = site();
  for (const p of Private) for (const method of ['GET', 'POST', 'DELETE', 'PATCH']) { const r = await ask(p, {method}); expect([p, r.status]).toEqual([p, 401]); expect(await r.text()).not.toContain(Real); }
  for (const [p, file] of [['/', '/'], ['/chart/M%26M?day=2026-01-01', '/'], ['/backtest', '/'], ['/index.html', '/'], ['/assets/index-a1_B.js', '/assets/index-a1_B.js'], ['/icon.svg', '/icon.svg'], ['/python/314.0.8/pyodide.asm.wasm', '/python/314.0.8/pyodide.asm.wasm']]) { const r = await ask(p); expect([r.status, await r.text()]).toEqual([200, `file ${file}`]); expect(r.headers.get('x-frame-options')).toBe('DENY'); }
});
test('other ways to write a private address never reach its file', async () => {
  const ask = site();
  asked.length = 0;
  for (const p of ['/%6cogos/ITC.webp', '/LOGOS/ITC.webp', '//logos/ITC.webp', '/logos%2FITC.webp', '/assets/../logos/ITC.webp', '/assets/%2e%2e/logos/ITC.webp', '/assets/..%2flogos%2fITC.webp', '/assets/x.js/../../logos/ITC.webp', '/%64ata/v1/list.json', '/data%2Fv1%2Flist.json', '//data/v1/list.json', '/data', '/assets/x.js.map', '/chart/..%2f..%2flogos%2fITC', '/python/1/../../logos/ITC.webp', '/python/../data/v1/list.json', '/python/1/..%2f..%2fdata%2fv1%2flist.json']) { const r = await ask(p); expect(await r.text()).not.toContain(Real); }
  expect(asked.filter(p => p !== '/')).toEqual([]);
  expect([publicFile('/data/'), publicFile('/api/x'), publicFile('/logos')]).toEqual([null, null, null]);
});
test('the right ID and password open everything, and nothing else does', async () => {
  const ask = site(), session = await (await ask('/api/session')).json() as any;
  expect(session).toEqual({owner: false, login: {salt: readLogin(kept)!.salt, rounds}});
  for (const [name, pass] of [[id, 'wrong-password-1'], ['someone', password], [id, password + ' '], ['', '']]) { const r = await send(ask, await proofOf(name, pass)); expect([r.status, r.headers.getSetCookie()]).toEqual([401, []]); }
  const r = await send(ask, await proofOf('  TESTER ', password)), own = {cookie: cookies(r)};
  expect(r.status).toBe(200);
  for (const c of r.headers.getSetCookie()) { expect(c).toStartWith('__Host-genone'); for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(c).toContain(part); }
  expect(await (await ask('/data/v1/list.json', {headers: own})).text()).toBe(Real);
  expect(await (await ask('/logos/ITC.webp', {headers: own})).text()).toBe('file /logos/ITC.webp');
  expect((await ask('/api/market/quotes', {headers: own})).status).toBe(503);     // let through, and not set up here
  expect(await (await ask('/api/session', {headers: own})).json()).toMatchObject({owner: true, session: true});
  const out = await ask('/api/logout', {method: 'POST', headers: {...own, origin: 'https://site.test', 'content-type': 'application/json'}});
  expect(out.headers.getSetCookie()[0]).toContain('__Host-genone=; Max-Age=0');
});
test('a session can’t be made up, changed, or outlive its time or its login', async () => {
  const ask = site(), good = cookies(await send(ask, await proofOf(id, password))), [session, known] = good.split('; '), [name, value] = [session.slice(0, session.indexOf('=')), session.slice(session.indexOf('=') + 1)], parts = value.split('.');
  const status = async (cookie: string, at = ask) => (await at('/data/v1/list.json', {headers: {cookie}})).status;
  expect(await status(good)).toBe(200);
  const longer = [parts[0], String(+parts[1] + 1), ...parts.slice(2)].join('.');
  // The cookie that only marks a known browser is signed too, but opens nothing
  for (const bad of ['', `${name}=`, `${name}=session.9999999999999.x.${'A'.repeat(43)}`, `${name}=${longer}`, `${name}=${value.slice(0, -2)}`, `${name}=${known.slice(known.indexOf('=') + 1)}`, `genone=${value}`, known]) expect([bad, await status(bad)]).toEqual([bad, 401]);
  expect(await status(good, site(await makeLogin(id, password, rounds)))).toBe(401);
  expect(await status(good, site(''))).toBe(401);
  const real = Date.now;
  try { Date.now = () => real() + 31 * 86_400_000; expect(await status(good)).toBe(401); } finally { Date.now = real; }
});
test('wrong tries are blocked, also many at once, and the right password with them', async () => {
  const ask = site(), wrong = await proofOf(id, 'wrong-password-1'), right = await proofOf(id, password);
  const all = await Promise.all(Array.from({length: 20}, () => send(ask, wrong)));
  expect([401, 429].map(s => all.filter(r => r.status === s).length)).toEqual([5, 15]);
  const blocked = await send(ask, right);
  expect([blocked.status, +blocked.headers.get('retry-after')! > 800, (await blocked.json() as any).error]).toEqual([429, true, 'Too many wrong tries. Try again in 15 minutes']);
  expect((await send(ask, right, {from: '2.2.2.2'})).status).toBe(200);
  const real = Date.now;
  try { Date.now = () => real() + 16 * 60_000; expect((await send(ask, right)).status).toBe(200); } finally { Date.now = real; }
});
test('guessing from everywhere is stopped, without locking the owner out', async () => {
  const ask = site(), right = await proofOf(id, password), wrong = await proofOf(id, 'wrong-password-1'), own = {cookie: cookies(await send(ask, right))};
  let checked = 0;
  for (let i = 0; i < 130; i++) if ((await send(ask, wrong, {from: `10.0.0.${i}`})).status === 401) checked++;
  expect(checked).toBe(99);
  expect((await send(ask, right, {from: '9.9.9.9'})).status).toBe(429);
  expect((await send(ask, right, {from: '9.9.9.9', headers: own})).status).toBe(200);
  // An IPv6 line can't use its many addresses
  expect(['2001:db8:1:2:aaaa::1', '2001:db8:1:2:bbbb:c:d:e', '2001:db8:1:3::1', '2001:db8::1', '1.2.3.4'].map(placeOf)).toEqual(['2001:db8:1:2::', '2001:db8:1:2::', '2001:db8:1:3::', '2001:db8:0:0::', '1.2.3.4']);
});
test('a login from another website, a strange one, or one that can’t be counted is refused', async () => {
  const ask = site(), right = await proofOf(id, password);
  expect((await send(ask, right, {headers: {origin: 'https://evil.test'}})).status).toBe(403);
  expect((await send(ask, right, {headers: {'sec-fetch-site': 'cross-site'}})).status).toBe(403);
  expect((await send(ask, right, {headers: {'content-type': 'text/plain'}})).status).toBe(403);
  expect((await send(ask, right, {headers: {'content-length': '100000'}})).status).toBe(413);
  for (const p of [null, 5, '', 'x', right + 'A', {a: 1}]) expect((await send(ask, p)).status).toBe(400);
  expect((await ask('/api/login')).status).toBe(405);
  expect((await send(site(kept, {GUESSES: undefined}), right)).status).toBe(503);
  for (const text of ['', 'v1.1000.x.y.z', password]) { const none = site(text); expect((await send(none, right)).status).toBe(503); expect(await (await none('/api/session')).json()).toEqual({owner: false, login: null}); expect((await none('/data/v1/list.json')).status).toBe(401); }
});
test('the kept line holds neither the ID nor the password', () => { expect(kept).not.toContain(id); expect(kept).not.toContain(password); expect(readLogin(kept)!.rounds).toBe(rounds); });
test('the count starts again after its time', async () => { const s = memoryShelf(), at = [0, 1, 2, 3, 4, 5].map(() => 0); for (const i of at.keys()) at[i] = await tryOnce(s, 'x', 1000); expect(at).toEqual([0, 0, 0, 0, 0, 900]); expect(await tryOnce(s, 'x', 1000 + 900_000)).toBe(0); });
