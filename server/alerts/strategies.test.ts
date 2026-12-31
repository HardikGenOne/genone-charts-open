import {expect, test} from 'bun:test';
import {PGlite} from '@electric-sql/pglite';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {passStrategies} from '../strategies-online';

test('strategies go from the page through the website to the engine and into Postgres, and stay there after a restart', async () => {
  const pg = await PGlite.create(), port = 20_000 + Math.floor(Math.random() * 20_000), socket = new PGLiteSocketServer({db: pg, port, host: '127.0.0.1', maxConnections: 5} as any), token = 'x'.repeat(40), at = port + 1;
  await socket.start();
  const start = async () => {
    const p = Bun.spawn(['bun', new URL('./main.ts', import.meta.url).pathname.replaceAll('%20', ' ')], {env: {...process.env, DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`, ALERTS_API_TOKEN: token, MARKET_API_TOKEN: 'none', TELEGRAM_BOT_TOKEN: '', MARKET_API_BASE_URL: 'http://127.0.0.1:9', PORT: String(at)}, stdout: 'ignore', stderr: 'ignore'});
    for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${at}/health`).then(async r => (await r.json()).ready, () => false)) return p; await Bun.sleep(100); }
    p.kill(); throw new Error('The engine did not start');
  };
  const page = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}, key = token) => passStrategies(new Request('https://site.test/api/strategies' + path, {method, body: body === undefined ? undefined : JSON.stringify(body), headers: {...(body === undefined ? {} : {'content-type': 'application/json'}), ...headers}}), {url: 'https://engine.test', token: key}, (u, init) => fetch(u.replace('https://engine.test', `http://127.0.0.1:${at}`), init));
  const list = async () => (await page('')).json();
  let engine = await start();
  try {
    expect(await list()).toEqual({strategies: [], place: 'online'});
    for (const [name, code] of [['Gap (mine) 2%', 'a = 1\n'], ['रणनीति', '# é ₹ \'; drop table strategies; --\n'], ['Gap (mine) 2%', 'a = 2\n'], ['Old', '']]) expect((await page('/' + encodeURIComponent(name), 'PUT', {code})).status).toBe(200);
    expect((await page('/Old', 'DELETE')).status).toBe(200);
    expect([(await page('/a%2Fb', 'PUT', {code: ''})).status, (await page('/.x', 'PUT', {code: ''})).status, (await page('/x', 'PUT', {code: 5})).status, (await page('/x', 'PUT', {code: 'x'.repeat(200_001)})).status, (await page('/x', 'POST', {})).status]).toEqual([400, 400, 400, 413, 405]);
    expect((await page('/x', 'PUT', {code: ''}, {origin: 'https://evil.test'})).status).toBe(403);
    expect((await page('', 'GET', undefined, {}, 'wrong')).status).toBe(502);
    expect((await fetch(`http://127.0.0.1:${at}/strategies`)).status).toBe(401);
    expect((await fetch(`http://127.0.0.1:${at}/alerts`, {headers: {authorization: `Bearer ${token}`}})).status).toBe(200);
    engine.kill(); await engine.exited; engine = await start();
    const {strategies} = await list();
    expect(new Map(strategies.map((s: any) => [s.name, s.code]))).toEqual(new Map([['Gap (mine) 2%', 'a = 2\n'], ['रणनीति', '# é ₹ \'; drop table strategies; --\n']]));
  } finally { engine.kill(); await engine.exited; await socket.stop(); await pg.close(); }
}, 40_000);
test('without an engine the page keeps them in the browser', async () => { expect((await passStrategies(new Request('https://site.test/api/strategies'), {})).status).toBe(404); });
