// Runs the CPR strategy written in Python on every stock and compares each trade with the same strategy in rules.js:
//   bun run check-python
import {readFileSync} from 'node:fs';
import {loadPyodide} from 'pyodide';
import {type Filters, runOn, unpack} from '../src/engine/rules.js';
import {runner} from '../src/python/host';
declare const self: Worker;
const text = (p: string) => readFileSync(decodeURIComponent(new URL(p, import.meta.url).pathname), 'utf8'), source = text('../src/python/examples/cpr_retest.py');
const data = decodeURIComponent(new URL('../data/v1/', import.meta.url).pathname);
const off: Filters = {side: 'both', trend: {on: false, minutes: 120, length: 21}, rsi: {on: false, length: 14, low: 30, high: 70}};
if (!Bun.isMainThread) {
  self.onmessage = async ({data: {files, settings}}) => {
    const t0 = performance.now(), run = runner(await loadPyodide({jsglobals: {}, indexURL: decodeURIComponent(new URL('../node_modules/pyodide/', import.meta.url).pathname)}), text('../src/python/engine.py')), out = {start: performance.now() - t0, trades: 0, wrong: [] as string[], slowest: 0, python: 0, pct: [] as number[]};
    for (const file of files) {
      const raw = Bun.gunzipSync(readFileSync(`${data}5min/${file}.bin`)), stock = unpack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
      const want = runOn(stock, 'retest', settings, off), t = performance.now(), got = run(stock, source), took = performance.now() - t;
      out.python += took; out.slowest = Math.max(out.slowest, took);
      if ('problem' in got) { out.wrong.push(`${file}: line ${got.problem.line}: ${got.problem.text}`); continue; }
      const T = got.result.trades, keys = ['date', 'dir', 'entry_time', 'entry', 'stop', 'target', 'exit_time', 'exit', 'reason', 'points'] as const;
      out.trades += T.length;
      for (const x of T) out.pct.push(x.points / x.entry * 100);
      const at = T.findIndex((x, i) => keys.some(k => x[k] !== want.trades[i]?.[k]));
      if (T.length !== want.trades.length || at >= 0) out.wrong.push(`${file}: ${T.length} trades, wanted ${want.trades.length}, first difference at ${at}: ${JSON.stringify([T[at], want.trades[at]])}`);
    }
    postMessage(out);
  };
} else {
  const t0 = performance.now(), list = JSON.parse(readFileSync(data + 'list.json', 'utf8')), only = process.argv.slice(2), files: string[] = list.stocks.map((s: {file: string}) => s.file).filter((f: string) => !only.length || only.includes(f)), n = Math.min(8, files.length);
  const all = await Promise.all(Array.from({length: n}, (_, k) => new Promise<any>((yes, no) => { const w = new Worker(import.meta.url); w.onmessage = e => { yes(e.data); w.terminate(); }; w.onerror = e => no(new Error(e.message)); w.postMessage({files: files.filter((_, i) => i % n === k), settings: list.settings}); })));
  const sum = (k: string) => all.reduce((a, x) => a + x[k], 0), wrong = all.flatMap(x => x.wrong), pct: number[] = all.flatMap(x => x.pct);
  console.log(`CPR strategy in Python: ${sum('trades')} trades on ${files.length} stocks, stocks that differ: ${wrong.length}`);
  for (const w of wrong.slice(0, 5)) console.log(w);
  console.log(`PF before costs ${(pct.reduce((a, x) => a + Math.max(x, 0), 0) / -pct.reduce((a, x) => a + Math.min(x, 0), 0)).toFixed(4)}. Starting Python ${Math.max(...all.map(x => x.start)).toFixed(0)} ms, ${(sum('python') / files.length).toFixed(0)} ms a stock, slowest ${Math.max(...all.map(x => x.slowest)).toFixed(0)} ms. Took ${((performance.now() - t0) / 1000).toFixed(1)} s with ${n} workers`);
  if (wrong.length) process.exit(1);
}
