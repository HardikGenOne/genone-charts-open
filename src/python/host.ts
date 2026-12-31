// Starts Python and runs a strategy on one stock. Used by the page's background workers and by scripts/check_python.ts.
import {calculate, paramsOf, startOf, studyOf, type StudyId, StudyIds} from '@/engine/indicators';
import type {RawStock, Result, Trade} from '@/engine/rules.js';

export interface Problem { text: string; /** Line of the strategy, from 1 */ line: number | null; column: number | null }
export type Answer = {printed: string} & ({problem: Problem} | {result: Result});
type Python = Awaited<ReturnType<typeof import('pyodide').loadPyodide>>;
export type Runner = (stock: RawStock, source: string) => Answer;

const word = (s: string) => s.toLowerCase().replace('%', '').replace('+', '_plus').replace('−', '_minus').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/^(?=\d)/, '_');
/** The names of an indicator's lines in Python, such as bollinger().upper */
export const lineNames = (id: StudyId) => studyOf(id).lines.map(l => ({'+DI': 'plus', '−DI': 'minus', 'VI+': 'plus', 'VI−': 'minus'})[l.name] ?? word(l.name));
const about = JSON.stringify(Object.fromEntries(StudyIds.map(id => [id, {lines: lineNames(id), inputs: Object.fromEntries(studyOf(id).inputs.map(i => [i.key, {value: i.value, min: i.min, max: i.max, whole: !!i.whole, options: i.options?.map(o => o[0])}]))}])));

/** engine: the text of engine.py */
export function runner(python: Python, engine: string): Runner {
  python.runPython(engine);
  const run = python.globals.get('run');
  return (stock, source) => {
    const {bars, days} = stock, n = bars.length, columns = [0, 1, 2, 3, 4, 5].map(k => { const a = k ? new Float64Array(n) : new Int32Array(n); for (let i = 0; i < n; i++) a[i] = bars[i][k]; return a; });
    const pivots = new Map(days.map(d => [d.date, d.pivot]));
    const study = (id: StudyId, params: string) => calculate(id, paramsOf(id, {...startOf(id), ...JSON.parse(params)}), bars, {frame: 5, pivot: date => pivots.get(date)}).lines;
    const answer = JSON.parse(run(source, columns, JSON.stringify(days.map(d => [d.date, d.cpr_bottom, d.pivot, d.cpr_top, d.width_pct, d.base, stock.index.get(d.start), stock.index.get(d.end)! + 1])), stock.tick, about, study));
    if (answer.problem) return answer;
    const byDate = new Map(days.map(d => [d.date, d]));
    const trades = (answer.trades as [string, 1 | -1, number, number, number, number | null, number | null, number, number, string, Trade['part'] | null][]).map(([date, dir, signal_time, entry_time, entry, stop, target, exit_time, exit, reason, part]): Trade =>
      ({date, dir, side: dir > 0 ? 'Long' : 'Short', signal_time, entry_time, entry, stop, target, exit_time, exit, reason, points: (part ? (part[2] * part[0] + exit * (100 - part[0])) / 100 - entry : exit - entry) * dir, ...(part && {part}), width_pct: byDate.get(date)!.width_pct!}));
    return {printed: answer.printed, result: {trades, signals: new Map(answer.signals), status: new Map(days.map((d, i) => [d.date, answer.status[i]]))}};
  };
}
