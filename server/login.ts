// Who is asking: the owner, or a guest. A guest gets the pages and nothing else. Prices, results and alerts are refused here, so nothing
// the pages do or leave out can give them away. Guests see sample data that is made in their own browser (src/demo/).
import {bytes64, stretch, text64} from '../src/lib/stretch';
import {foreign} from './alerts';

/** What is kept of the login: nothing in it is the ID or the password. key signs the sessions, so a new login ends all old ones */
export interface Login { rounds: number; salt: string; check: string; key: string }
export function readLogin(text: string | undefined): Login | null {
  const m = /^v1\.(\d{4,8})\.([\w-]{22})\.([\w-]{43})\.([\w-]{43})$/.exec(text?.trim() ?? '');
  return m && {rounds: +m[1], salt: m[2], check: m[3], key: m[4]};
}
const random = (n: number) => text64(crypto.getRandomValues(new Uint8Array(n))), encode = (s: string) => new TextEncoder().encode(s);
const digest = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
/** The line that is kept, for a new ID and password. Used by "Set Up Owner Login.command" */
export async function makeLogin(id: string, password: string, rounds?: number) {
  const salt = random(16), proof = await stretch(id, password, salt, rounds);
  return `v1.${rounds ?? 600_000}.${salt}.${text64(await digest(bytes64(proof)))}.${random(32)}`;
}

const signer = (l: Login) => crypto.subtle.importKey('raw', bytes64(l.key) as BufferSource, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
const seal = async (l: Login, text: string) => `${text}.${text64(new Uint8Array(await crypto.subtle.sign('HMAC', await signer(l), encode(text))))}`;
/** The parts of a sealed text, or null if the server didn't write it */
async function opened(l: Login, sealed: string | undefined): Promise<string[] | null> {
  const m = /^([\w.-]{1,100})\.([\w-]{43})$/.exec(sealed ?? '');
  return m && await crypto.subtle.verify('HMAC', await signer(l), bytes64(m[2]) as BufferSource, encode(m[1])) ? m[1].split('.') : null;
}

const Days = 30, headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'};
/** Online the name starts with __Host-, which browsers accept only over https and from this very site */
const names = (r: Request) => { const safe = new URL(r.url).protocol === 'https:'; return {session: `${safe ? '__Host-' : ''}genone`, known: `${safe ? '__Host-' : ''}genone-known`, rest: `Path=/; HttpOnly; SameSite=Strict${safe ? '; Secure' : ''}`}; };
const cookie = (r: Request, name: string) => r.headers.get('cookie')?.split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1);
export async function hasSession(request: Request, login: Login | null, now = Date.now()): Promise<boolean> {
  if (!login) return false;
  const p = await opened(login, cookie(request, names(request).session));
  return p?.[0] === 'session' && +p[1] > now;
}

/** Counts a try. Returns the seconds to wait, or 0. right: the try was the owner's, so it no longer counts */
export type Count = (who: string, right?: boolean) => Promise<number>;
/** An IPv6 line has countless addresses, so its network counts */
export const placeOf = (address: string) => { if (!address.includes(':') || address.includes('.')) return address; const [a, b = ''] = address.split('::'), left = a.split(':').filter(Boolean), right = b.split(':').filter(Boolean), all = address.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left; return all.slice(0, 4).join(':') + '::'; };

interface Asked { login: Login | null; count: Count; address: string; /** Signed in some other way: Cloudflare Access, or this Mac */ owner?: boolean }
/** /api/session, /api/login and /api/logout. null: the request is for something else */
export async function serveLogin(request: Request, {login, count, address, owner = false}: Asked): Promise<Response | null> {
  const {pathname} = new URL(request.url), {method} = request, name = names(request), say = (status: number, body: object, more: [string, string][] = []) => new Response(JSON.stringify(body), {status, headers: [...Object.entries(headers), ['content-type', 'application/json'], ...more]});
  if (pathname === '/api/session') {
    if (method !== 'GET') return say(405, {error: 'Only GET'});
    const own = await hasSession(request, login);
    return say(200, own || owner ? {owner: true, session: own} : {owner: false, login: login && {salt: login.salt, rounds: login.rounds}});
  }
  if (pathname !== '/api/login' && pathname !== '/api/logout') return null;
  if (method !== 'POST') return say(405, {error: 'Only POST'});
  if (foreign(request)) return say(403, {error: 'Not allowed'});
  if (pathname === '/api/logout') return say(200, {}, [['set-cookie', `${name.session}=; Max-Age=0; ${name.rest}`]]);
  if (!login) return say(503, {error: 'The login is not set up yet'});
  if (!(+(request.headers.get('content-length') ?? Infinity) <= 200)) return say(413, {error: 'Too long'});
  const proof = await request.json().then((b: any) => b?.proof, () => null);
  if (typeof proof !== 'string' || !/^[\w-]{43}$/.test(proof)) return say(400, {error: 'The ID and password are needed'});
  const known = await opened(login, cookie(request, name.known)), who = known?.[0] === 'known' ? `browser ${known[1]}` : placeOf(address);
  let wait: number;
  // If tries can't be counted, none is allowed
  try { wait = await count(who); } catch (e) { console.error('Login:', (e as Error).message); return say(503, {error: 'Logging in is not possible just now. Try again in a minute'}); }
  if (wait) return say(429, {error: `Too many wrong tries. Try again in ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`}`, wait}, [['retry-after', String(wait)]]);
  const a = await digest(bytes64(proof)), b = bytes64(login.check);
  let differs = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) differs |= a[i] ^ b[i];      // always the whole length, so the time taken tells nothing
  if (differs) return say(401, {error: 'The ID or password is wrong'});
  await count(who, true).catch(() => {});
  const until = Date.now() + Days * 86_400_000;
  return say(200, {}, [['set-cookie', `${name.session}=${await seal(login, `session.${until}.${random(12)}`)}; Max-Age=${Days * 86_400}; ${name.rest}`],
    ['set-cookie', `${name.known}=${known?.[0] === 'known' ? cookie(request, name.known) : await seal(login, `known.${random(12)}`)}; Max-Age=${365 * 86_400}; ${name.rest}`]]);
}

// ───── What a guest may have ─────
/** The file a guest gets for an address: one of the page's own, or the page itself. null: refused. Every address not named here is refused or answered
 *  with the page, however it is written, so a new private one can't be forgotten. */
export function publicFile(path: string): string | null {
  if (path === '/icon.svg' || /^\/assets\/[\w-]+(\.[\w-]+)*\.(js|css|woff2)$/.test(path) || /^\/python\/\d+(\.\d+)*\/[\w-]+(\.[\w-]+)*\.(mjs|wasm|zip|json)$/.test(path)) return path;
  return /\./.test(path) && path !== '/index.html' || /^\/(data|api|logos)(\/|$)/i.test(path) ? null : '/';
}
export const refused = () => Response.json({error: 'Log in first'}, {status: 401, headers});
/** The page is public now, so no other site may show it inside itself, or guess what its files are */
export function guarded(r: Response): Response {
  const own = new Response(r.body, r);
  for (const [k, v] of [['x-frame-options', 'DENY'], ['content-security-policy', "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"], ['x-content-type-options', 'nosniff'], ['referrer-policy', 'same-origin']]) own.headers.set(k, v);
  return own;
}
