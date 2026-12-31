// The full results of a backtest as a file: Excel with everything, or CSV with every trade.
import {theList} from './data';
import {exitWords} from './details';
import {dateOf} from './format';
import type {Run} from './runs';
import {site} from './site';
import {Strategies} from './strategies';
import {type Tally, tally} from './stats';
import {type Cell, type Kind, type Sheet, workbook} from './xlsx';

const day = (t: number) => Math.floor(t / 86_400) + 25_569, time = (t: number) => t % 86_400 / 86_400;   // the way Excel counts
const capital = (s: string) => s[0].toUpperCase() + s.slice(1), pf = (t: Tally) => (t.trades ? t.pf : null), some = (t: Tally, v: number) => (t.trades ? v : null);
export const Limit = 1_048_575;       // rows of an Excel sheet under its headings

interface One { i: number; k: number }
const every = (run: Run): One[] => run.list.flatMap((r, i) => Array.from(r.pct, (_, k) => ({i, k})));
const TradeHeads: Sheet['columns'] = [['Stock', 14, 'text'], ['Company', 28, 'text'], ['Date', 13, 'date'], ['Side', 8, 'text'], ['Entry time', 11, 'time'], ['Entry price', 12, 'number'], ['Stop', 12, 'number'], ['Target', 12, 'number'], ['% closed at target', 17, 'number'], ['Target time', 12, 'time'], ['Target fill', 12, 'number'], ['Exit time', 11, 'time'], ['Exit price', 12, 'number'], ['Why it ended', 24, 'text'], ['Result before costs (%)', 22, 'number'], ['Result after costs (%)', 21, 'number']].map(([name, width, kind]) => ({name, width, kind}) as Sheet['columns'][0]);
function* trades(run: Run, all: One[], cost: number): Generator<Cell[]> {
  const {stocks} = theList();
  for (const {i, k} of all) {
    const r = run.list[i], d = r.details!, s = stocks[i], part = d.part[k];
    yield [s.symbol, s.name, day(d.entryTime[k]), r.long[k] ? 'Long' : 'Short', time(d.entryTime[k]), d.entry[k], d.stop[k], d.target[k], part || null, part ? time(d.partTime[k]) : null, part ? d.partPrice[k] : null, time(d.exitTime[k]), d.exit[k], capital(exitWords(d, k)), r.pct[k], r.pct[k] - cost];
  }
}
/** By date, then in the order of the stocks */
const byDate = (run: Run) => { const T = run.list.map(r => r.details!.entryTime); return every(run).sort((a, b) => T[a.i][a.k] - T[b.i][b.k] || a.i - b.i); };

export function sheets(run: Run, cost: number, removed: Set<string>): Sheet[] {
  const {stocks} = theList(), all = byDate(run), of = (keep: (o: One) => boolean) => all.filter(keep).map(o => run.list[o.i].pct[o.k]), year = (o: One) => dateOf(run.list[o.i].details!.entryTime[o.k]).slice(0, 4), at = (o: One) => run.list[o.i].details!;
  const line = (name: string, p: number[]): Cell[] => { const b = tally(p), a = tally(p, cost); return [name, b.trades, some(b, b.win), some(a, a.win), some(b, b.avg), some(a, a.avg), pf(b), pf(a)]; };
  const heads: Cell[] = ['', 'Trades', 'Win rate before costs (%)', 'Win rate after costs (%)', 'Average before costs (%)', 'Average after costs (%)', 'Profit factor before costs', 'Profit factor after costs'];
  const years = [...new Set(all.map(year))].sort(), ends = [...new Set(all.map(o => exitWords(at(o), o.k)))].sort(), first = stocks.reduce((a, s) => (s.from < a ? s.from : a), '9999'), last = stocks.reduce((a, s) => (s.to > a ? s.to : a), '');
  const block = (title: string, rows: Cell[][]): Cell[][] => [[], [title, ...heads.slice(1)], ...rows], bold = new Set<number>([0]), words = new Set<number>();
  const summary: Cell[][] = [[run.name], ...(site.guest ? [['Demo data: made-up companies and prices']] : []), [run.id === 'code' ? 'Your Python code. It is in the sheet Rules' : run.about],
    [`Data from ${first} to ${last}, 5-minute candles, ${stocks.length} stocks`], [`Costs: ${cost}% per trade, both sides together`], ['Every trade counts the same, as % of its entry price. Profit factor: all gains divided by all losses. Above 1 is a profit'],
    ...(run.failed.length ? [[`Could not be read: ${run.failed.join(', ')}`]] : []), ...(removed.size ? [[`All stocks are included here, also the ${removed.size} you removed on the page. The sheet Stocks marks them`]] : [])];
  for (let i = 1; i < summary.length; i++) words.add(i);
  const add = (rows: Cell[][]) => { bold.add(summary.length + 1); summary.push(...rows); };
  add(block('Total', [line('All trades', of(() => true)), line('Longs', of(o => !!run.list[o.i].long[o.k])), line('Shorts', of(o => !run.list[o.i].long[o.k])), ...(removed.size ? [line('Without the removed stocks', of(o => !removed.has(stocks[o.i].symbol)))] : [])]));
  add(block('Year', years.map(y => line(y, of(o => year(o) === y)))));
  add(block('Why trades ended', ends.map(e => line(capital(e), of(o => exitWords(at(o), o.k) === e)))));
  const Stocks: Sheet['columns'] = [['Stock', 14, 'text'], ['Company', 28, 'text'], ['Trades', 9, 'whole'], ['Win rate before costs (%)', 24, 'number'], ['Win rate after costs (%)', 23, 'number'], ['Average before costs (%)', 24, 'number'], ['Average after costs (%)', 23, 'number'], ['Profit factor before costs', 25, 'number'], ['Profit factor after costs', 24, 'number'], ['Long trades', 12, 'whole'], ['Long profit factor after costs', 28, 'number'], ['Short trades', 13, 'whole'], ['Short profit factor after costs', 29, 'number'], ['Best trade before costs (%)', 26, 'number'], ['Worst trade before costs (%)', 27, 'number'], ['Removed on the page', 20, 'text']].map(([name, width, kind]) => ({name, width, kind}) as Sheet['columns'][0]);
  const perStock = stocks.map((s, i): Cell[] => { const {pct, long} = run.list[i], b = tally(pct), a = tally(pct, cost), l = tally(pct.filter((_, k) => long[k]), cost), sh = tally(pct.filter((_, k) => !long[k]), cost);
    return [s.symbol, s.name, b.trades, some(b, b.win), some(a, a.win), some(b, b.avg), some(a, a.avg), pf(b), pf(a), l.trades, pf(l), sh.trades, pf(sh), some(b, pct.reduce((x, y) => Math.max(x, y), -Infinity)), some(b, pct.reduce((x, y) => Math.min(x, y), Infinity)), removed.has(s.symbol) ? 'Yes' : '']; });
  const rules = run.source !== undefined ? run.source.split('\n') : [run.name, '', ...(run.id === 'code' ? [] : [Strategies[run.id].rules]), '', run.about], pages: Sheet[] = [];
  const wide = (name: string, width: number, kind: Kind = 'text') => ({name, width, kind});
  // More trades than fit on one sheet go on in the next
  for (let p = 0; p === 0 || p * Limit < all.length; p++) pages.push({name: p ? `Trades ${p + 1}` : 'Trades', columns: TradeHeads, rows: trades(run, all.slice(p * Limit, (p + 1) * Limit), cost)});
  return [{name: 'Summary', plain: true, columns: [wide('', 32), wide('', 10, 'whole'), ...heads.slice(2).map(h => wide('', String(h).length + 1, 'number'))], rows: summary, kindOf: r => (bold.has(r) ? 'bold' : words.has(r) ? 'text' : undefined)},
    {name: 'Stocks', columns: Stocks, rows: perStock}, ...pages, {name: 'Rules', plain: true, columns: [wide('', 120)], rows: rules.map(x => [x])}];
}
export function csv(run: Run, cost: number): Blob {
  const clock = (t: number) => new Date(Math.round(t * 86_400) * 1000).toISOString().slice(11, 16), quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s), parts = ['\ufeff' + TradeHeads.map(h => quote(h.name)).join(',') + '\n'];
  let text = '';
  for (const row of trades(run, byDate(run), cost)) { text += row.map((v, i) => { const {kind} = TradeHeads[i]; return v === null || v === undefined || Number.isNaN(v) ? '' : typeof v === 'string' ? quote(v) : kind === 'date' ? dateOf((v - 25_569) * 86_400) : kind === 'time' ? clock(v) : String(+v.toFixed(4)); }).join(',') + '\n'; if (text.length > 1e6) { parts.push(text); text = ''; } }
  return new Blob([...parts, text], {type: 'text/csv'});
}
export async function download(run: Run, cost: number, removed: Set<string>, kind: 'xlsx' | 'csv') {
  const file = kind === 'csv' ? csv(run, cost) : await workbook(sheets(run, cost, removed)), a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = `${run.name.replace(/[\\/:*?"<>|]/g, ' ').trim()} ${new Date().toLocaleDateString('sv')}.${kind}`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
