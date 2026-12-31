// Counts wrong logins, so that a password can't be guessed. Every try counts before it is checked, so sending many at once doesn't help.
export interface Shelf { get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<unknown>; delete(key: string): Promise<unknown> }
interface Count { n: number; until: number }
export const Tries = 5, Everyone = 100, Quarter = 15 * 60_000, Hour = 60 * 60_000;

/** One more try from somewhere. Returns how many seconds to wait, or 0 if it may be checked.
 *  who: a network address, or "browser …" for one the owner has logged in with before. All unknown places together have a limit too, which such a browser is free of, so nobody can lock the owner out. */
export async function tryOnce(shelf: Shelf, who: string, now = Date.now()): Promise<number> {
  const all: [string, number, number][] = [[who, Tries, Quarter], ...(who.startsWith('browser ') ? [] : [['all', Everyone, Hour] as [string, number, number]])], next: [string, Count][] = [];
  for (const [key, most, time] of all) {
    const old = await shelf.get<Count>(key), c = old && old.until > now ? old : {n: 0, until: now + time};
    if (c.n >= most) return Math.ceil((c.until - now) / 1000);
    next.push([key, {n: c.n + 1, until: c.until}]);
  }
  for (const [key, c] of next) await shelf.put(key, c);
  return 0;
}
export const forget = (shelf: Shelf, who: string) => shelf.delete(who);

/** On this Mac: kept while the website runs */
export function memoryShelf(): Shelf {
  const kept = new Map<string, unknown>();
  return {get: async <T>(k: string) => kept.get(k) as T | undefined, put: async (k, v) => kept.set(k, v), delete: async k => kept.delete(k)};
}

/** One at a time, or tries at the same moment would count as one */
export function queue() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(f: () => Promise<T>): Promise<T> => { const next = last.then(f, f); last = next.catch(() => {}); return next; };
}

interface State { storage: Shelf & {list<T>(): Promise<Map<string, T>>; setAlarm(at: number): Promise<void>; getAlarm(): Promise<number | null>} }
/** Online: a Cloudflare Durable Object. There is one for the whole world, so changing location or server doesn't give new tries. */
export class Guesses {
  private turn = queue();
  constructor(private state: State) {}
  async fetch(request: Request): Promise<Response> {
    const {who, right} = await request.json() as {who: string; right?: boolean};
    return this.turn(async () => {
      const {storage} = this.state;
      if (right) { await forget(storage, who); return Response.json({wait: 0}); }
      if (!await storage.getAlarm()) await storage.setAlarm(Date.now() + Hour);
      return Response.json({wait: await tryOnce(storage, who)});
    });
  }
  /** Addresses are deleted once their time is over */
  async alarm() {
    const {storage} = this.state, all = await storage.list<Count>();
    let left = all.size;
    for (const [key, c] of all) if (c.until <= Date.now()) { await storage.delete(key); left--; }
    if (left) await storage.setAlarm(Date.now() + Hour);
  }
}
