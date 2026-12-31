// The owner's own strategies in the online database (Neon), beside the alerts. The website's own server passes the page's questions on to here.
import type {Db} from './db';
const headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'}, Most = 200_000;
const say = (body: unknown, status = 200) => Response.json(body, {status, headers});
/** The same rule as in server/strategies.ts and src/lib/code.ts */
const fine = (name: string) => /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _().,&+%-]{0,59}$/u.test(name) && name === name.trim();
export const setUpStrategies = (db: Db) => db.query(`create table if not exists strategies (name text primary key, code text not null, changed timestamptz not null default now())`);

export async function answerStrategies(request: Request, db: Db): Promise<Response> {
  const {pathname} = new URL(request.url), {method} = request;
  try {
    if (pathname === '/strategies') return method === 'GET' ? say({strategies: await db.query(`select name, code from strategies order by name`), place: 'online'}) : say({error: 'Only GET'}, 405);
    let name: string;
    try { name = decodeURIComponent(pathname.slice('/strategies/'.length)).normalize('NFC'); } catch { return say({error: 'Not found'}, 404); }
    if (!fine(name)) return say({error: 'This name can’t be used'}, 400);
    if (method === 'DELETE') { await db.query(`delete from strategies where name = $1`, [name]); return say({}); }
    if (method !== 'PUT') return say({error: 'Not allowed'}, 405);
    const code = await request.json().then((b: any) => b?.code, () => null);
    if (typeof code !== 'string' || code.includes('\0')) return say({error: 'The code is missing'}, 400);
    if (code.length > Most) return say({error: 'The code is too long'}, 413);
    await db.query(`insert into strategies (name, code) values ($1, $2) on conflict (name) do update set code = excluded.code, changed = now()`, [name, code]);
    return say({});
  } catch (e) { console.error('Strategies:', (e as Error).message); return say({error: 'The database did not answer. Try again in a moment'}, 500); }
}
