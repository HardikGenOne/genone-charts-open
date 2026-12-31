// The owner's own strategies on this Mac: one Python file each in data/strategies/, so they can also be opened, copied or backed up like any file.
import {copyFile, mkdir, readdir, rename, rm, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {foreign} from './alerts';

const headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'}, Most = 200_000;
const say = (body: unknown, status = 200) => Response.json(body, {status, headers});
/** The same rule as in src/lib/code.ts. No slash and no dot in front, so a name can't lead out of the folder */
const fine = (name: string) => /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _().,&+%-]{0,59}$/u.test(name) && name === name.trim();
export const isStrategies = (path: string) => path === '/api/strategies' || path.startsWith('/api/strategies/');

/** The saved code before it is replaced or deleted, with its time, so that nothing the owner saved is ever lost */
async function keepOld(folder: string, name: string, next?: string) {
  const path = join(folder, name + '.py'), old = await Bun.file(path).text().catch(() => null);
  if (!old?.trim() || old === next) return;
  await mkdir(join(folder, 'Older versions'), {recursive: true});
  await copyFile(path, join(folder, 'Older versions', `${name} ${new Date().toLocaleString('sv').replaceAll(':', '.')}.${String(Date.now() % 1000).padStart(3, '0')}.py`));
}
export async function serveStrategies(request: Request, folder: string): Promise<Response> {
  const {pathname} = new URL(request.url), {method} = request;
  if (foreign(request)) return say({error: 'Not allowed'}, 403);
  if (pathname === '/api/strategies') {
    if (method !== 'GET') return say({error: 'Only GET'}, 405);
    const files = (await readdir(folder).catch(e => { if (e.code === 'ENOENT') return [] as string[]; throw e; })).filter(f => f.endsWith('.py') && fine(f.slice(0, -3).normalize('NFC')));
    const all = await Promise.all(files.map(async f => { const s = await stat(join(folder, f)); return s.isFile() && s.size <= Most * 4 ? {name: f.slice(0, -3).normalize('NFC'), code: await Bun.file(join(folder, f)).text()} : null; }));
    return say({strategies: all.filter(x => x).sort((a, b) => a!.name.localeCompare(b!.name))});
  }
  let name: string;
  try { name = decodeURIComponent(pathname.slice('/api/strategies/'.length)).normalize('NFC'); } catch { return say({error: 'Not found'}, 404); }
  if (!fine(name)) return say({error: 'This name can’t be used'}, 400);
  const path = join(folder, name + '.py');
  if (method === 'DELETE') { await keepOld(folder, name); await rm(path, {force: true}); return say({}); }
  if (method !== 'PUT') return say({error: 'Not allowed'}, 405);
  const code = await request.json().then((b: any) => b?.code, () => null);
  if (typeof code !== 'string') return say({error: 'The code is missing'}, 400);
  if (code.length > Most) return say({error: 'The code is too long'}, 413);
  // Written beside it first, so a file is never left half written
  await mkdir(folder, {recursive: true});
  await keepOld(folder, name, code);
  const part = join(folder, `.${crypto.randomUUID()}.part`);
  await Bun.write(part, code);
  await rename(part, path);
  return say({});
}
