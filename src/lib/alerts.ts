// The alerts, as the alerts engine has them. The engine does the watching; the page only shows, adds and changes.
import {useEffect} from 'react';
import {create} from 'zustand';
import {ask as askSite, now} from './site';
import {type Condition, type Direction, phrase} from '../../server/alerts/words';

export {type Condition, type Direction, fill, Frames as AlertFrames, type Kind, type Line, phrase} from '../../server/alerts/words';
export interface Alert extends Condition { id: number; symbol: string; repeat: 'once' | 'every'; note: string; status: 'active' | 'done' | 'paused'; armed: boolean; created: string; expires: string | null }
export interface AlertEvent { id: number; alert: number; symbol: string; level: number; direction: Direction; note: string; price: number; at: string; late: boolean; what?: string; sent: string | null }
interface View {
  /** Whether the engine knows alerts on the CPR, the RSI and averages, and last days. One from before them does not */
  technical?: boolean;
  /** Whether it knows drawn lines */
  lines?: boolean;
  /** Holidays and weekend sessions it knows, as numbers of days since 1970. A sloped line has no room for them */
  days?: {off: number[]; extra: number[]};
  alerts: Alert[]; events: AlertEvent[];
  engine: {where: 'mac' | 'online'; status: 'starting' | 'off' | 'resting' | 'live' | 'stale' | 'waiting' | 'closed' | 'failed'; checked: string | null};
  telegram: {ready: boolean; connected: boolean; who: string};
}
/** off: this website has no alerts engine yet */
export const useAlerts = create<{state: 'starting' | 'off' | 'failed' | 'ready'; why: string; view: View | null}>()(() => ({state: 'starting', why: '', view: null}));

const Plain = {kind: 'price', minutes: null, length: null, line: null, shape: null} as const;
/** What happened, in words */
export const happened = (e: AlertEvent) => e.what || phrase({...Plain, level: e.level, direction: e.direction}, true);
/** ended: its last day is over */
export const stateOf = (a: Alert): Alert['status'] | 'ended' => (a.status === 'active' && a.expires && Date.parse(a.expires) <= now() ? 'ended' : a.status);
/** The window for a new alert on the chart, and what it starts with. null: closed */
export const useAlertBox = create<{draft: Draft | null}>()(() => ({draft: null}));
/** drawn: the drawing to start with, for the kind "line" */
export type Draft = Partial<Condition> & {drawn?: string};
export const openAlertBox = (draft: Draft = {}) => useAlertBox.setState({draft});

async function ask(path = '', method = 'GET', body?: object) {
  let r: Response;
  try { r = await askSite('/api/alerts' + path, {method, signal: AbortSignal.timeout(95_000), ...(body && {body: JSON.stringify(body), headers: {'content-type': 'application/json'}})}); } catch { throw new Error('The website could not be reached'); }
  // A website without this address answers with a page
  if (!r.headers.get('content-type')?.includes('json')) throw new Error(r.ok || r.status === 404 ? 'not-set-up' : `The website answered ${r.status}`);
  const answer = await r.json();
  if (!r.ok) throw new Error(answer.error === 'token-refused' ? 'The alerts server refused the website’s token' : answer.error ?? `The website answered ${r.status}`);
  return answer;
}

let known: Set<number> | null = null, tell: (e: AlertEvent) => void = () => {}, turn = 0;
/** Reads everything again. An answer that a newer question has overtaken is dropped. */
export async function readAlerts() {
  const own = ++turn;
  try {
    const view = await ask() as View;
    view.alerts = view.alerts.map(a => Object.assign({...Plain, expires: null}, a));
    if (own !== turn) return;
    useAlerts.setState({state: 'ready', why: '', view});
    if (known) for (const e of view.events) if (!known.has(e.id)) tell(e);
    known = new Set(view.events.map(e => e.id));
  } catch (e) { if (own === turn) useAlerts.setState({state: (e as Error).message === 'not-set-up' ? 'off' : 'failed', why: (e as Error).message}); }
}
/** Plans the next look anew. After the first alert is set, the slow rhythm from before it would show it late */
let plan = () => {};
/** Keeps the alerts up to date while the page is visible, and says when one goes off. Used once, around all pages. */
export function useAlertFeed(onEvent: (e: AlertEvent) => void) {
  tell = onEvent;
  useEffect(() => {
    let timer = 0, over = false;
    plan = () => {
      const {state, view} = useAlerts.getState();
      if (!over) { clearTimeout(timer); timer = window.setTimeout(next, state === 'off' ? 300_000 : state === 'failed' ? 15_000 : view?.alerts.some(a => a.status === 'active') ? 5000 : 30_000); }
    };
    const next = async () => { clearTimeout(timer); if (document.visibilityState === 'visible') await readAlerts(); plan(); }, back = () => { if (document.visibilityState === 'visible') void next(); };
    void next();
    document.addEventListener('visibilitychange', back);
    return () => { over = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
  }, []);
}
const then = async <T,>(p: Promise<T>) => { const r = await p; await readAlerts(); plan(); return r; };
export type NewAlert = Omit<Alert, 'id' | 'status' | 'armed' | 'created'>;
export const addAlert = ({symbol, kind, level, direction, minutes, length, line, shape, repeat, note, expires}: NewAlert) => then(ask('', 'POST', {symbol, kind, level, direction, minutes, length, line, shape, repeat, note, expires: expires && Date.parse(expires) > now() ? expires : null}));
export const changeAlert = (id: number, a: Partial<Omit<NewAlert, 'symbol'>> & {active?: boolean}) => then(ask(`/${id}`, 'PATCH', a));
export const removeAlert = (id: number) => then(ask(`/${id}`, 'DELETE'));
export const connectTelegram = () => ask('/telegram', 'POST', {}) as Promise<{link: string}>;
export const disconnectTelegram = () => then(ask('/telegram', 'DELETE'));
export const testTelegram = () => ask('/telegram/test', 'POST', {});
