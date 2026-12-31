// The person's own strategies in Python: the saved ones, what is in the editor, and running one on the open stock.
// On this Mac they are files in data/strategies/, online they are in the Neon database. Where the server has no place for them (a guest, or online until
// that is switched on), they stay in the browser.
import {useEffect} from 'react';
import {create} from 'zustand';
import {persist} from 'zustand/middleware';
import type {Result} from '@/engine/rules.js';
import type {Problem} from '@/python/host';
import type {PythonAnswer, PythonTask} from '@/python/worker';
import cpr from '@/python/examples/cpr_retest.py?raw';
import first from '@/python/examples/first_steps.py?raw';
import {fileUrl, type Stock} from './data';
import {ask, kept} from './site';
import {set, useStore} from './store';
import {reloadIfOld} from './updated';

export interface Script { name: string; code: string }
/** Ready to use, to copy and to change. The originals always stay */
export const Examples: Script[] = [{name: 'CPR break and retest', code: cpr}, {name: 'Average cross', code: first},
  {name: 'Empty', code: 'MAX_TRADES = 1\nLAST_ENTRY = "12:20"\nEXIT_AT = "15:10"\n\n\ndef on_candle(c, day):\n    pass\n'}];

/** Which one is open: "own:" or "example:" and its name */
export type Key = `${'own' | 'example'}:${string}`;
export const isOwn = (k: Key) => k.startsWith('own:'), nameOf = (k: Key) => k.slice(k.indexOf(':') + 1);
/** The editor: what is open, and changes that are not saved yet, so that leaving the page loses nothing */
export const useEditor = create<{open: Key; drafts: Partial<Record<Key, string>>}>()(persist(() => ({open: 'example:CPR break and retest' as Key, drafts: {}}), {name: kept('genone-code'), version: 1}));
interface Saved { own: Script[]; place: 'mac' | 'online' | 'browser' | null; problem: string }
export const useSaved = create<Saved>(() => ({own: [], place: null, problem: ''}));

const savedCode = (own: Script[], k: Key) => (isOwn(k) ? own : Examples).find(s => s.name === nameOf(k))?.code;
export const textOf = (k: Key, drafts = useEditor.getState().drafts, own = useSaved.getState().own) => drafts[k] ?? savedCode(own, k) ?? '';
export const isChanged = (k: Key, drafts: Partial<Record<Key, string>>, own: Script[]) => drafts[k] !== undefined && drafts[k] !== savedCode(own, k);
export const openScript = (k: Key) => useEditor.setState({open: k});
export function write(k: Key, text: string | null) {
  useEditor.setState(s => { const drafts = {...s.drafts}; if (text === null || text === savedCode(useSaved.getState().own, k)) delete drafts[k]; else drafts[k] = text; return {drafts}; });
}

// ───── Keeping them ─────
const Place = kept('genone-strategies'), json = {'content-type': 'application/json'};
const inBrowser = (): Script[] => { try { const all = JSON.parse(localStorage.getItem(Place) ?? '[]'); return Array.isArray(all) ? all.filter(s => typeof s?.name === 'string' && typeof s?.code === 'string') : []; } catch { return []; } };
const same = (a: string, b: string) => a.localeCompare(b, undefined, {sensitivity: 'accent'}) === 0;
const sorted = (all: Script[]) => [...all].sort((a, b) => a.name.localeCompare(b.name));
/** Why a name can't be used, or ''. The same rule as in server/strategies.ts */
export const nameProblem = (name: string, own: Script[]) => !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _().,&+%-]{0,59}$/u.test(name) ? 'Use up to 60 letters, digits, spaces and - _ ( ) . , & + %' : own.some(s => same(s.name, name)) ? 'You already have one with this name' : '';
export function freeName(name: string, own: Script[]) { let n = name, i = 2; while (own.some(s => same(s.name, n))) n = `${name} ${i++}`; return n; }

async function send(method: 'PUT' | 'DELETE', name: string, code?: string) {
  const r = await ask(`/api/strategies/${encodeURIComponent(name)}`, {method, headers: json, body: code === undefined ? undefined : JSON.stringify({code})}).catch(() => { throw new Error('The website could not be reached. Check that it is still running'); });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `The website answered ${r.status}`);
}
async function keep(own: Script[], change: () => Promise<void>) {
  const {place} = useSaved.getState();
  if (!place) throw new Error('Your strategies have not been loaded yet. Try again in a moment');
  if (place !== 'browser') await change();
  else try { localStorage.setItem(Place, JSON.stringify(own)); } catch { throw new Error('This browser has no room to save it, or saving is switched off'); }
  useSaved.setState({own: sorted(own)});
}
/** Code that ran before it was saved, such as from "Empty", gets its saved name on the chart too */
function nameChart() { const {python} = useStore.getState(), {own} = useSaved.getState(); if (!python || own.some(s => s.name === python.name && s.code === python.source)) return; const s = own.find(s => s.code === python.source); if (s) set({python: {...python, name: s.name}}); }
export const save = (name: string, code: string) => keep([...useSaved.getState().own.filter(s => s.name !== name), {name, code}], () => send('PUT', name, code)).then(nameChart);
export const remove = (name: string) => keep(useSaved.getState().own.filter(s => s.name !== name), () => send('DELETE', name));

export async function loadSaved(): Promise<void> {
  let r: Response;
  try { r = await ask('/api/strategies'); } catch { useSaved.setState({problem: 'Your strategies could not be loaded. Check that the website is still running'}); return; }
  // A website that has no place for them answers with a page, or that there is nothing here
  if (r.status === 404 || !r.headers.get('content-type')?.includes('json')) { useSaved.setState({own: sorted(inBrowser()), place: 'browser', problem: ''}); nameChart(); return; }
  if (!r.ok) { useSaved.setState({problem: `Your strategies could not be loaded. The website answered ${r.status}`}); return; }
  const got = await r.json() as {strategies: Script[]; place?: 'online'}, own = got.strategies, waiting = inBrowser();
  useSaved.setState({own: sorted(own), place: got.place ?? 'mac', problem: ''});
  nameChart();
  // Saved in this browser before the website could keep them: they move there
  try {
    for (const s of waiting) if (!useSaved.getState().own.some(o => o.name === s.name && o.code === s.code)) await save(freeName(s.name, useSaved.getState().own), s.code);
    if (waiting.length) localStorage.removeItem(Place);
  } catch (e) { console.error(e); }
}

// ───── Running one on the open stock ─────
export interface Ran { symbol: string; source: string; ms: number; result: Result | null; problem: Problem | null; printed: string; failed: string }
export const useRan = create<{busy: boolean; ran: Ran | null}>(() => ({busy: false, ran: null}));
export const Nothing: Result = {trades: [], signals: new Map(), status: new Map()};

export const pythonWorker = () => new Worker(new URL('../python/worker.ts', import.meta.url), {type: 'module'});
/** Seconds one stock may take. It normally takes far less than one */
const Most = 60;
let worker: Worker | null = null, id = 0, since = 0, limit = 0;
export function stopCode() { clearTimeout(limit); worker?.terminate(); worker = null; id++; useRan.setState({busy: false}); }
function runOnStock(stock: Stock, source: string) {
  // One that is still running after a while may never end, and the next one would wait for it
  if (useRan.getState().busy && Date.now() - since > 3000) stopCode();
  const mine = ++id, w = worker ??= pythonWorker(), end = (r: Partial<Ran>) => { if (mine !== id) return; clearTimeout(limit); useRan.setState({busy: false, ran: {symbol: stock.symbol, source, ms: 0, result: null, problem: null, printed: '', failed: '', ...r}}); };
  since = Date.now();
  useRan.setState({busy: true});
  clearTimeout(limit);
  limit = window.setTimeout(() => { w.terminate(); worker = null; end({failed: `it was stopped after ${Most} seconds. Look for a loop that never ends`}); }, Most * 1000);
  w.onmessage = ({data: m}: MessageEvent<PythonAnswer>) => { if (m.id === mine) end(m as Partial<Ran>); };
  w.onerror = async e => { console.error(e.message); worker = null; w.terminate(); if (!e.message && mine === id && await reloadIfOld()) return; end({failed: e.message || 'its files could not be loaded. Reload the page and try again'}); };
  w.postMessage({id: mine, url: fileUrl(stock.info), source} satisfies PythonTask);
}
/** While a strategy in Python is on the chart: its result on this stock. null while there is none yet */
export function useCode(stock: Stock): Ran | null {
  const python = useStore(s => s.python), ran = useRan(s => s.ran);
  useEffect(() => { if (python) runOnStock(stock, python.source); }, [python, stock]);
  useEffect(() => () => { if (useRan.getState().busy) stopCode(); }, []);
  return python && ran?.symbol === stock.symbol ? ran : null;
}
/** Puts what is in the editor on the chart */
export const runEditor = () => { const {open} = useEditor.getState(); set({python: {name: nameOf(open), source: textOf(open)}}); };
