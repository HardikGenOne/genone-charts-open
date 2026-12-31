import {expect, test} from 'bun:test';
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isStrategies, serveStrategies} from './strategies';

const top = mkdtempSync(join(tmpdir(), 'strategies-')), folder = join(top, 'own');
const ask = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => serveStrategies(new Request('http://localhost:4600/api/strategies' + path, {method, body: body === undefined ? undefined : JSON.stringify(body), headers: {...(body === undefined ? {} : {'content-type': 'application/json'}), ...headers}}), folder);
const list = async () => (await (await ask('')).json()).strategies;
test('strategies are kept as files, changed and removed', async () => {
  expect(await list()).toEqual([]);
  for (const [name, code] of [['CPR (mine) 2.2', 'a = 1\n'], ['रणनीति', '# é ₹\n'], ['CPR (mine) 2.2', 'a = 2\n']]) expect((await ask('/' + encodeURIComponent(name), 'PUT', {code})).status).toBe(200);
  expect(readFileSync(join(folder, 'CPR (mine) 2.2.py'), 'utf8')).toBe('a = 2\n');
  expect((await list()).map((s: {name: string; code: string}) => [s.name, s.code])).toEqual([['CPR (mine) 2.2', 'a = 2\n'], ['रणनीति', '# é ₹\n']]);
  writeFileSync(join(folder, 'notes.txt'), 'x'); writeFileSync(join(folder, '.hidden.py'), 'x');
  expect((await list()).length).toBe(2);
  expect((await ask('/' + encodeURIComponent('रणनीति'), 'DELETE')).status).toBe(200);
  expect(readdirSync(folder).sort()).toEqual(['.hidden.py', 'CPR (mine) 2.2.py', 'Older versions', 'notes.txt']);
  expect(readdirSync(join(folder, 'Older versions')).map(f => readFileSync(join(folder, 'Older versions', f), 'utf8')).sort()).toEqual(['# é ₹\n', 'a = 1\n']);
});
test('no name leads out of the folder, and no other website can change anything', async () => {
  writeFileSync(join(top, 'outside.py'), 'keep');
  for (const n of ['..%2Foutside', '%2E%2E%2Foutside', '.x', 'a%2Fb', 'a%5Cb', 'a%00', '%20a', 'x'.repeat(61), '', '%E0%A4%A']) for (const m of ['PUT', 'DELETE']) expect((await ask('/' + n, m, {code: 'bad'})).status).toBeGreaterThanOrEqual(400);
  expect(readFileSync(join(top, 'outside.py'), 'utf8')).toBe('keep');
  for (const h of [{origin: 'https://evil.test'}, {'sec-fetch-site': 'cross-site'}, {'content-type': 'text/plain'}] as Record<string, string>[]) expect((await ask('/x', 'PUT', {code: 'bad'}, h)).status).toBe(403);
  expect([(await ask('/x', 'PUT', {code: 5})).status, (await ask('/x', 'PUT', {code: 'x'.repeat(200_001)})).status, (await ask('/x', 'POST', {code: ''})).status]).toEqual([400, 413, 405]);
  expect((await list()).length).toBe(1);
  expect([isStrategies('/api/strategies'), isStrategies('/api/strategies/x'), isStrategies('/api/strategiesx')]).toEqual([true, true, false]);
  rmSync(top, {recursive: true});
});
