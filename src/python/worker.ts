// Python in the background, so the page stays smooth and a strategy that never ends can be stopped.
import {version} from 'pyodide/package.json';
import type {RawStock, Result} from '@/engine/rules.js';
import {readStock} from '@/lib/data';
import engine from './engine.py?raw';
import {type Details, detailsOf} from '@/lib/details';
import {type Answer, type Problem, runner, type Runner} from './host';

export interface PythonTask { id: number; url: string; source: string; /** Only the results in %, for a run on every stock */ brief?: boolean }
export interface Brief { pct: Float32Array; long: Uint8Array; year: Uint16Array; details: Details }
export type PythonAnswer = {id: number; ms: number} & ({failed: string} | {brief: Brief} | {problem: Problem; printed: string} | {result: Result; printed: string});

let started: Promise<Runner> | undefined;
const start = () => (started ??= (async () => {
  const home = `${self.location.origin}/python/${version}/`, {loadPyodide} = await import(/* @vite-ignore */ `${home}pyodide.mjs`) as typeof import('pyodide');
  // jsglobals: Python gets nothing of the browser, so a strategy copied from somewhere can't use the website in the owner's name
  return runner(await loadPyodide({indexURL: home, jsglobals: {}}), engine);
})().catch(e => { started = undefined; throw e; }));
void start().catch(() => {});

let last: {url: string; stock: Promise<RawStock>} | undefined;
const stockAt = (url: string, keep: boolean) => {
  if (last?.url === url) return last.stock;
  const stock = readStock(url);
  if (keep) { last = {url, stock}; stock.catch(() => { last = undefined; }); }
  return stock;
};
onmessage = async ({data: {id, url, source, brief}}: MessageEvent<PythonTask>) => {
  const say = (m: PythonAnswer) => postMessage(m);
  try {
    const [run, stock] = await Promise.all([start(), stockAt(url, !brief)]), t = performance.now(), answer: Answer = run(stock, source), ms = performance.now() - t;
    if ('problem' in answer) return say({id, ms, ...answer});
    if (!brief) return say({id, ms, ...answer});
    const T = answer.result.trades;
    say({id, ms, brief: {pct: Float32Array.from(T, x => x.points / x.entry * 100), long: Uint8Array.from(T, x => +(x.dir > 0)), year: Uint16Array.from(T, x => +x.date.slice(0, 4)), details: detailsOf(T)}});
  } catch (e) { say({id, ms: 0, failed: String((e as Error)?.message ?? e)}); }
};
