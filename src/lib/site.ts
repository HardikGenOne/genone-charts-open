// Whether this browser is the owner's or a guest's. The server decides that and gives a guest no data at all. This file only makes the pages
// ask the sample data (src/demo/) instead, and keeps a guest's settings apart from the owner's.
export interface Session { owner: boolean; /** Came in with the ID and password, so can log out */ session?: boolean; /** What the browser needs to log in. null: no login is set up */ login?: {salt: string; rounds: number} | null }
export const site: {guest: boolean; session: Session; shift: number} = {guest: false, session: {owner: true}, shift: 0};

/** The time on the market's clock. A guest's is moved so that the sample market is open at any hour */
export const now = () => Date.now() + site.shift;
/** The name under which something is kept in this browser */
export const kept = (name: string) => (site.guest ? `guest-${name}` : name);

/** Asks the website, or the sample data for a guest */
export async function ask(path: string, init?: RequestInit): Promise<Response> {
  if (site.guest) return (await import('@/demo/server')).answer(path, init);
  const r = await fetch(path, init);
  // Logged out in another tab, or after 30 days. Loading the page again shows what is allowed now
  if (r.status === 401 && typeof location !== 'undefined') location.reload();
  return r;
}
/** Asked once, before anything else of the page is loaded */
export async function openSite(): Promise<void> {
  const r = await fetch('/api/session', {signal: AbortSignal.timeout(20_000)});
  // A website from before the login answers with a page. It has no guests
  if (r.headers.get('content-type')?.includes('json')) { if (!r.ok) throw new Error(`The website answered ${r.status}`); site.session = await r.json(); }
  site.guest = !site.session.owner;
  try { if (site.guest) localStorage.setItem('genone-guest', '1'); else localStorage.removeItem('genone-guest'); } catch { /* only the colours at the start need it */ }
  if (site.guest) (await import('@/demo/server')).open();
}
export async function logIn(id: string, password: string): Promise<void> {
  const {login} = site.session;
  if (!login) throw new Error('The login is not set up yet');
  const {stretch} = await import('./stretch'), proof = await stretch(id, password, login.salt, login.rounds);
  const r = await fetch('/api/login', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({proof})}).catch(() => { throw new Error('The website could not be reached'); });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `The website answered ${r.status}`);
  location.reload();
}
export async function logOut(): Promise<void> { const r = await fetch('/api/logout', {method: 'POST', headers: {'content-type': 'application/json'}, body: '{}'}); if (!r.ok) throw new Error('Logging out did not work. Try again'); location.reload(); }
