// Made-up company figures for guests.
import type {Company, Statements, Table} from '@/lib/data';
import {Companies} from './market';
export function financialsOf(symbol: string, date: string): Company | null {
  const row = Companies.find(c => c[0] === symbol);
  if (!row) return null;
  const [, name, sector, price] = row, n = Companies.indexOf(row), r = (k: number) => { const x = Math.sin((n + 1) * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); }, tidy = (x: number) => Math.round(x * 100) / 100, fixed = (x: number, d = 2) => x.toFixed(d);
  // The last financial year that is over and reported, and the last quarter
  const [y, m] = date.split('-').map(Number), year = m > 5 ? y : y - 1, years = [0, 1, 2, 3].map(i => `Mar ${year - i}`), ends = ['Mar', 'Jun', 'Sep', 'Dec'], q = y * 4 + Math.floor((m - 2) / 3) - 1, quarters = Array.from({length: 8}, (_, i) => `${ends[(q - i + 4) % 4]} ${Math.floor((q - i) / 4)}`);
  const grow = 1.05 + r(1) * 0.17, sales = 4000 + r(2) * 60_000, margin = 0.12 + r(3) * 0.18, net = margin * (0.45 + r(4) * 0.2), table = (periods: string[], rows: [string, (i: number) => number][]): Table => ({periods, rows: rows.map(([k, f]) => [k, periods.map((_, i) => tidy(f(i)))])});
  const statements = (size: number): Statements => {
    const s = (i: number) => sales * size / grow ** i * (1 + (r(10 + i) - 0.5) * 0.08), part = (i: number) => s(0) / 4 * (1 - i * (grow - 1) / 4) * (1 + (r(30 + i) - 0.5) * 0.12), op = (i: number) => s(i) * margin * (1 + (r(20 + i) - 0.5) * 0.1), p = (i: number) => s(i) * net * (1 + (r(20 + i) - 0.5) * 0.14), tax = (i: number) => p(i) / 0.75 * 0.25;
    return {years: table(years, [['revenue', s], ['operating_profit', op], ['net_profit', p]]), quarters: table(quarters, [['revenue', part], ['operating_profit', i => part(i) * margin], ['net_profit', i => part(i) * net * (1 + (r(40 + i) - 0.5) * 0.2)]]),
      income: table(years, [['Revenue', s], ['Other income', i => s(i) * 0.012], ['Total income', i => s(i) * 1.012], ['Total expenses', i => s(i) * 1.012 - p(i) - tax(i)], ['Profit before tax', i => p(i) + tax(i)], ['Tax', tax], ['Net profit', p]]),
      balance: table(years, [['Share capital', () => 180 * size + r(5) * 200], ['Reserves', i => s(i) * 0.55], ['Borrowings', i => s(i) * 0.22], ['Other liabilities', i => s(i) * 0.2], ['Total liabilities', i => s(i) * 0.97 + 180 * size + r(5) * 200], ['Fixed assets', i => s(i) * 0.5], ['Investments', i => s(i) * 0.12], ['Other assets', i => s(i) * 0.35 + 180 * size + r(5) * 200], ['Total assets', i => s(i) * 0.97 + 180 * size + r(5) * 200]]),
      cash: table(years, [['Cash flow from operations', i => op(i) * 0.8], ['Cash flow from investing', i => -op(i) * 0.5], ['Cash flow from financing', i => -op(i) * 0.24], ['Net cash flow', i => op(i) * 0.06]])};
  };
  const promoters = 35 + r(6) * 30, foreign = 8 + r(7) * 18, funds = 6 + r(8) * 12, other = 3 + r(9) * 6, h = (x: number, k: number) => (i: number) => x + (r(k + i) - 0.5) * 0.8, own = [h(promoters, 50), h(foreign, 60), h(funds, 70), h(other, 80)], pe = 14 + r(11) * 38;
  return {symbol, isin: '', fetched: null, sector, about: `${name} is an invented company in this demo. Its prices and figures are made up, and it is not meant to be any real business.`,
    ratios: [['P/E', fixed(pe), fixed(pe * (0.8 + r(12) * 0.4))], ['P/B', fixed(1.2 + r(13) * 6), fixed(2 + r(14) * 3)], ['ROE', fixed(8 + r(15) * 18) + '%', fixed(10 + r(16) * 8) + '%'], ['ROCE', fixed(9 + r(17) * 20) + '%', fixed(11 + r(18) * 8) + '%'], ['ROA', fixed(3 + r(19) * 11) + '%', fixed(4 + r(21) * 6) + '%'], ['EV/EBITDA', fixed(7 + r(22) * 18), fixed(9 + r(23) * 9)]],
    holdings: table(quarters.slice(0, 5), [['promoters', own[0]], ['fii', own[1]], ['mutual_funds', own[2]], ['other_dii', own[3]], ['retail_and_other', i => 100 - own.reduce((a, f) => a + tidy(f(i)), 0)]]),
    rivals: Companies.filter(c => c[2] === sector && c[0] !== symbol).map(c => c[0]).slice(0, 5), actions: [0, 1, 2].map(i => ({name: 'Dividend', date: `${year - i}-07-${10 + Math.floor(r(24 + i) * 18)}`, amount: Math.max(0.5, Math.round(price * (0.004 + r(27 + i) * 0.01) * 2) / 2), ratio: null, details: null})),
    consolidated: statements(1), standalone: statements(0.82)};
}
