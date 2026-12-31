// Where alerts are kept: Postgres online, or the same Postgres inside a folder on this Mac (PGlite).
import type {Alert, Hit} from './rules';
export interface Db { query(text: string, values?: unknown[]): Promise<any[]>; close(): Promise<void> }

export async function postgres(url: string): Promise<Db> {
  // One connection is enough, and closing it when idle lets a free database go to sleep. prepare: false also works through a connection pooler
  const sql = new Bun.SQL(url, {max: 2, idleTimeout: 20, connectionTimeout: 20, prepare: false});
  return {query: async (text, values = []) => [...await sql.unsafe(text, values as any[])], close: () => sql.close()};
}
export async function folder(path?: string): Promise<Db> {
  const {PGlite} = await import('@electric-sql/pglite'), db = await PGlite.create(path);
  return {query: async (text, values = []) => (await db.query(text, values)).rows as any[], close: () => db.close()};
}

export interface Event { id: number; alert: number; symbol: string; level: number; direction: Alert['direction']; note: string; price: number; at: Date; late: boolean; what: string; sent: Date | null; created: Date }
const Tables = [
  `create table if not exists alerts (id integer generated always as identity primary key, symbol text not null, level float8 not null, direction text not null check (direction in ('above', 'below')),
    repeat text not null check (repeat in ('once', 'every')), note text not null default '', status text not null default 'active' check (status in ('active', 'done', 'paused')),
    armed boolean not null default true, since timestamptz not null default now(), created timestamptz not null default now())`,
  `create table if not exists alert_events (id integer generated always as identity primary key, alert integer not null, symbol text not null, level float8 not null, direction text not null, note text not null,
    price float8 not null, at timestamptz not null, late boolean not null, sent timestamptz, created timestamptz not null default now())`,
  // Added for technical alerts
  `alter table alerts add column if not exists kind text not null default 'price', add column if not exists minutes integer, add column if not exists length integer, add column if not exists line text, add column if not exists expires timestamptz`,
  `alter table alert_events add column if not exists what text not null default ''`,
  // Added for alerts on drawn lines. Text, because the two databases give JSON back in different forms
  `alter table alerts add column if not exists shape text`,
  `create table if not exists alert_settings (name text primary key, value text not null)`,
];
const alertOf = (r: any): Alert => ({...r, shape: r.shape ? JSON.parse(r.shape) : null});
export class Store {
  constructor(readonly db: Db) {}
  async setUp() { for (const t of Tables) await this.db.query(t); }
  alerts = async (): Promise<Alert[]> => (await this.db.query(`select * from alerts order by id`)).map(alertOf);
  events = async (n: number): Promise<Event[]> => (await this.db.query(`select * from alert_events order by id desc limit ${+n}`)).reverse();
  unsent = (): Promise<Event[]> => this.db.query(`select * from alert_events where sent is null and created > now() - interval '2 hours' order by id`);
  add = async (a: Omit<Alert, 'id' | 'status' | 'armed' | 'created'>): Promise<Alert> => alertOf((await this.db.query(`insert into alerts (symbol, level, direction, repeat, note, since, kind, minutes, length, line, expires, shape) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning *`, [a.symbol, a.level, a.direction, a.repeat, a.note, a.since.toISOString(), a.kind, a.minutes, a.length, a.line, a.expires?.toISOString() ?? null, a.shape && JSON.stringify(a.shape)]))[0]);
  save = (a: Alert) => this.db.query(`update alerts set level = $2, direction = $3, repeat = $4, note = $5, status = $6, armed = $7, since = $8, kind = $9, minutes = $10, length = $11, line = $12, expires = $13, shape = $14 where id = $1`, [a.id, a.level, a.direction, a.repeat, a.note, a.status, a.armed, a.since.toISOString(), a.kind, a.minutes, a.length, a.line, a.expires?.toISOString() ?? null, a.shape && JSON.stringify(a.shape)]);
  remove = (id: number) => this.db.query(`delete from alerts where id = $1`, [id]);
  ready = (id: number, since: Date) => this.db.query(`update alerts set armed = true, since = $2 where id = $1 and status = 'active' and not armed`, [id, since.toISOString()]);
  /** An alert on closed candles needs no move back: it stays ready, for candles after this one. The check on since keeps two copies from sending twice.
   *  Records that an alert went off, in one step with taking it out of watch. null if another copy of the engine, running during a deployment, was first. */
  async hit(a: Alert, h: Hit, what: string, note: string): Promise<Event | null> {
    return (await this.db.query(`with a as (update alerts set armed = minutes is not null and repeat = 'every', since = case when minutes is null then since else $3::timestamptz end, status = case when repeat = 'once' then 'done' else status end
        where id = $1 and armed and status = 'active' and (minutes is null or since < $3::timestamptz) returning *)
      insert into alert_events (alert, symbol, level, direction, note, price, at, late, what) select id, symbol, level, direction, $6::text, $2::float8, $3::timestamptz, $4::boolean, $5::text from a returning *`, [a.id, h.price, h.at.toISOString(), h.late, what, note]))[0] ?? null;
  }
  sent = (id: number) => this.db.query(`update alert_events set sent = now() where id = $1`, [id]);
  setting = async (name: string): Promise<string | null> => (await this.db.query(`select value from alert_settings where name = $1`, [name]))[0]?.value ?? null;
  set = (name: string, value: string | null) => value === null ? this.db.query(`delete from alert_settings where name = $1`, [name]) : this.db.query(`insert into alert_settings (name, value) values ($1, $2) on conflict (name) do update set value = excluded.value`, [name, value]);
}
