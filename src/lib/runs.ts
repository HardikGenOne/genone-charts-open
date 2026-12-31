import {create} from 'zustand';
import type {Filters, Settings} from '@/engine/rules.js';
import {addedTo, fileUrl, loadResults, theList} from './data';
import type {Details} from './details';
import type {PythonAnswer, PythonTask} from '@/python/worker';
import {pythonWorker} from './code';
import {baseOf, describe, type ShownId, Strategies, type StrategyId} from './strategies';
import {longDay} from './format';
import {filtersOn} from './store';
import {reloadIfOld} from './updated';

export interface OneStock { pct: Float32Array; long: Uint8Array; /** The year of each trade, for the person's own strategies */ year?: Uint16Array; /** Its trades one by one */ details?: Details }
/** One strategy with the same settings on every stock, in the order of the stock list */
export interface Run { key: string; id: ShownId; about: string; list: OneStock[]; failed: string[]; name: string; /** To do it again: the Python code, or the settings */ source?: string; settings?: Settings; filters?: Filters }
interface Job { key: string; about: string; done: number }
export const useRuns = create<{runs: Run[]; job: Job | null; problem: string}>()(() => ({runs: [], job: null, problem: ''}));

/** days: up to which added day. Without it, the key of a run on the stored files only */
export const runKey = (id: StrategyId, s: Settings, f: Filters, days = addedTo()) =>
  JSON.stringify([...(days ? [days] : []), id, Strategies[id].keys.map(k => s[k]), f.side, f.trend.on ? [f.trend.minutes, f.trend.length] : 0, f.rsi.on ? [f.rsi.length, f.rsi.low, f.rsi.high] : 0]);
export const codeKey = (source: string) => JSON.stringify(['code', source]);
const none: Filters = {side: 'both', trend: {on: false, minutes: 120, length: 21}, rsi: {on: false, length: 14, low: 30, high: 70}};
const add = (r: Run) => useRuns.setState(s => { const light = s.runs.filter(x => x.key !== r.key && x.list.some(o => o.details)).slice(0, -2);   // single trades only of the 3 newest, to save memory
  const all = [...s.runs.filter(x => x.key !== r.key).map(x => (light.includes(x) ? {...x, list: x.list.map(({details: _, ...o}) => o)} : x)), r]; return {runs: all.length > 12 ? [...all.slice(0, 2), ...all.slice(3)] : all}; });

let seeded: Promise<void> | undefined;
/** The full run that was already done, so its results are there at once */
export const loadFullRuns = () => (seeded ??= (async () => {
  const test = await loadResults();
  const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0)), pct = new Float32Array(bytes(test.pct).buffer), long = bytes(test.long);
  let p = 0;
  // With newer days there, these end before them
  const end = theList().stocks.reduce((a, s) => { const to = s.added?.to ?? s.to; return to > a ? to : a; }, '');
  const about = (id: StrategyId) => `Full run${addedTo() ? ` up to ${longDay(end)}` : ''}: ${describe(id, baseOf(id))}. Filters: none`;
  add({key: runKey('retest', baseOf('retest'), none, ''), id: 'retest', name: Strategies.retest.name, settings: baseOf('retest'), filters: none, about: about('retest'), failed: [], list: test.counts.map(n => ({pct: pct.subarray(p, p + n), long: long.subarray(p, (p += n))}))});
})().catch(e => { seeded = undefined; throw e; }));

let workers: Worker[] = [];
export function stopRun() { workers.forEach(w => w.terminate()); workers = []; useRuns.setState({job: null}); }
type Reply = {i: number} & ({one: OneStock} | {error: string} | {/** Ends the whole run */ stop: string});
/** Works through the stocks on several processor cores, so the page stays usable meanwhile */
function work({key, about, id, ...how}: Omit<Run, 'list' | 'failed'>, make: () => Worker, task: (i: number) => object, read: (data: any) => Reply) {
  const stocks = theList().stocks, list: OneStock[] = [], failed: string[] = [];
  let next = 0, done = 0;
  const give = (w: Worker) => { if (next < stocks.length) w.postMessage(task(next++)); };
  const mine: Worker[] = workers = Array.from({length: Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 2))}, make);
  for (const w of mine) {
    w.onmessage = ({data}) => {
      if (workers !== mine) return;
      const m = read(data);
      if ('stop' in m) { stopRun(); useRuns.setState({problem: `${m.stop} (${stocks[m.i].symbol})`}); return; }
      if ('error' in m) { console.error(stocks[m.i].symbol, m.error); failed.push(stocks[m.i].symbol); }
      list[m.i] = 'one' in m ? m.one : {pct: new Float32Array(0), long: new Uint8Array(0), year: id === 'code' ? new Uint16Array(0) : undefined};
      if (++done === stocks.length) {
        stopRun();
        if (failed.length === stocks.length) useRuns.setState({problem: 'No stock file could be read, so there are no results. Check that the website is still running, then try again.'});
        else add({key, id, about, list, failed, ...how});
      } else { useRuns.setState({job: {key, about, done}}); give(w); }
    };
    w.onerror = async e => { console.error(e.message); if (workers === mine) { stopRun(); if (!e.message && await reloadIfOld()) return; useRuns.setState({problem: 'The run stopped because of an error in this browser. Try again, or open the site in Chrome or Brave.'}); } };
    give(w);
  }
}
export async function startRun(id: StrategyId, settings: Settings, filters: Filters) {
  stopRun();
  const {stocks} = theList(), key = runKey(id, settings, filters), about = `${describe(id, settings)}. Filters: ${filtersOn(filters)}`;
  useRuns.setState({job: {key, about, done: 0}, problem: ''});
  await Promise.resolve();   // so that the page shows the start of the run first
  if (useRuns.getState().job?.key !== key || workers.length) return;
  work({key, about, id, name: Strategies[id].name, settings, filters}, () => new Worker(new URL('../engine/worker.ts', import.meta.url), {type: 'module'}),
    i => ({i, url: fileUrl(stocks[i]), name: id, settings, filters}),
    (m: OneStock & {i: number; error?: string}) => (m.error ? {i: m.i, error: m.error} : {i: m.i, one: {pct: m.pct, long: m.long, details: m.details}}));
}
/** The person's own strategy on every stock */
export function startCode({name, source}: {name: string; source: string}) {
  stopRun();
  const {stocks} = theList(), key = codeKey(source), about = `“${name}”, your Python code`;
  useRuns.setState({job: {key, about, done: 0}, problem: ''});
  work({key, about, id: 'code', name, source}, pythonWorker, i => ({id: i, url: fileUrl(stocks[i]), source, brief: true} satisfies PythonTask), (m: PythonAnswer) =>
    'problem' in m ? {i: m.id, stop: `“${name}” stopped${m.problem.line ? ` at line ${m.problem.line}` : ''}: ${m.problem.text}`} : 'brief' in m ? {i: m.id, one: m.brief} : {i: m.id, error: 'failed' in m ? m.failed : 'no answer'});
}
/** The same run with its single trades. The finished runs come without them, and older ones drop them, so it may have to run again. null if that was stopped */
export async function withTrades(run: Run): Promise<Run | null> {
  const found = () => useRuns.getState().runs.find(r => r.key === run.key && r.list.some(o => o.details));
  if (found()) return found()!;
  if (run.source !== undefined) startCode({name: run.name, source: run.source}); else await startRun(run.id as StrategyId, run.settings!, run.filters!);
  // The last stock's answer ends the job a moment before the run is added, and a waiting promise goes on only after both
  if (useRuns.getState().job?.key === run.key) await new Promise<void>(yes => { const off = useRuns.subscribe(s => { if (s.job?.key !== run.key) { off(); yes(); } }); });
  return found() ?? null;
}
