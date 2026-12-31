import {CandlestickChart, Search} from 'lucide-react';
import {type ReactNode, useEffect, useState} from 'react';
import {Link, useParams} from 'wouter';
import {type Company, loadFinancials, type StockInfo, stockOf, type Table} from '@/lib/data';
import {dayName, f1, longDay, pct, price, tone} from '@/lib/format';
import {set, toggleWatch, useStore} from '@/lib/store';
import {chartPath, financialsPath, openSearch} from '@/parts/Search';
import {PriceTag} from '@/parts/LivePrice';
import {useFresh} from '@/lib/fresh';
import {Badge, Button, Choice, cn, Star, Tip} from '@/ui';

type Kind = 'consolidated' | 'standalone';
type Sheet = 'income' | 'balance' | 'cash';
/** ₹ crore, with decimals only where they matter */
const crore = (x: number) => x.toLocaleString('en-IN', {maximumFractionDigits: Math.abs(x) < 100 ? 2 : 0}).replace('-', '−');
const Names: Record<string, string> = {revenue: 'Revenue', operating_profit: 'Operating profit', net_profit: 'Net profit', promoters: 'Promoters', fii: 'Foreign institutions', other_dii: 'Other Indian institutions', mutual_funds: 'Mutual funds', retail_and_other: 'Public and others'};
const nameOf = (k: string) => Names[k] ?? k.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
/** Growth only means something from a profit to a profit */
const growth = (now: number | null | undefined, before: number | null | undefined) => (now != null && before != null && before > 0 && now > 0 ? (now / before - 1) * 100 : null);

export function Financials() {
  const symbol = decodeURIComponent(useParams<{symbol: string}>().symbol ?? ''), info = stockOf(symbol), [got, setGot] = useState<{info: StockInfo; data: Company | null} | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    document.title = `${symbol} financials, GenOne Charts`;
    if (!info) return;
    let live = true;
    setFailed(false);
    loadFinancials(info).then(data => { if (live) { setGot({info, data}); set(x => ({last: symbol, recent: [symbol, ...x.recent.filter(y => y !== symbol)].slice(0, 6)})); } }, e => { console.error(e); if (live) setFailed(true); });
    return () => { live = false; };
  }, [info, tries]);
  if (!info) return <Middle title={`There is no stock with the code ${symbol}`}><Button kind="main" onClick={() => openSearch()}>Search stocks</Button></Middle>;
  const ready = got?.info === info;
  return <div className="h-full overflow-y-auto"><div className="mx-auto max-w-[1440px] space-y-4 px-6 pt-6 pb-16 max-md:px-4 max-sm:space-y-3">
    <Top info={info} data={ready ? got.data : null} />
    {failed ? <Middle title="The financials could not be loaded"><p className="text-dim">Check that the website is still running, then try again.</p><Button kind="main" onClick={() => setTries(n => n + 1)}>Try again</Button></Middle>
      : ready && (got.data ? <Body key={symbol} data={got.data} /> : <Middle title="Financials are not downloaded yet"><p className="max-w-md text-dim">Double-click “Get Financials.command” in the website folder. When it finishes, refresh this page.</p></Middle>)}
  </div></div>;
}
const Middle = ({title, children}: {title: string; children?: ReactNode}) => <div className="grid min-h-[50vh] place-content-center justify-items-center gap-4 p-6 text-center" role="status"><h1 className="display text-[22px]">{title}</h1>{children}</div>;

function Top({info, data}: {info: StockInfo; data: Company | null}) {
  const on = useStore(s => s.watch.includes(info.symbol));
  return <header className="flex flex-wrap items-center gap-x-4 gap-y-3 pb-2">
    <Badge symbol={info.symbol} size={56} />
    <div className="min-w-0 flex-1 basis-60"><h1 className="display flex items-center gap-1 text-[28px] max-sm:text-[22px]"><span className="truncate pb-0.5">{info.name}</span>
      <Tip text={on ? 'Remove from the watchlist' : 'Add to the watchlist'}><button type="button" aria-pressed={on} aria-label="In the watchlist" onClick={() => toggleWatch(info.symbol)} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-hover"><Star on={on} /></button></Tip></h1>
      <p className="text-dim">{[info.name !== info.symbol && info.symbol, data?.sector].filter(Boolean).join(', ')}</p></div>
    <PriceTag of={useFresh(info)} size="display text-[24px]" className="sm:text-right" />
    <div className="flex gap-2"><Button kind="soft" className="h-10 px-4" onClick={() => openSearch()}><Search size={16} />Change company</Button>
      <Link href={chartPath(info.symbol)} className="inline-flex h-10 items-center gap-2 rounded-full bg-button px-4 font-semibold text-button-ink transition-opacity hover:opacity-90"><CandlestickChart size={17} />Chart</Link></div>
  </header>;
}

function Body({data}: {data: Company}) {
  const [want, setKind] = useState<Kind>('consolidated'), kind: Kind = data[want] ? want : want === 'consolidated' ? 'standalone' : 'consolidated', x = data[kind];
  const [every, setEvery] = useState<'years' | 'quarters'>('years'), [sheet, setSheet] = useState<Sheet>('income');
  const main = x && (x[every] ?? x.years ?? x.quarters), table = x?.[sheet];
  return <>
    {data.ratios.length > 0 && <section aria-label="Key ratios" className="card lit grid grid-cols-6 overflow-hidden max-lg:grid-cols-3 max-sm:grid-cols-2">
      {data.ratios.map(([name, own, sector]) => <div key={name} className="p-5 max-sm:p-4"><h2 className="text-dim"><Tip text={Ratios[name] ?? name}><button type="button" className="cursor-help">{name}</button></Tip></h2><p className="display mt-1 text-[28px]">{own ?? '–'}</p><p className="mt-1 text-[13px] text-dim">Sector {sector ?? '–'}</p></div>)}</section>}
    {x ? <>
      <section aria-labelledby="growth">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-4 pb-3"><h2 id="growth" className="display mr-auto text-[20px]">Sales and profit <span className="text-[14px] font-normal tracking-normal text-dim">₹ crore{!(data.consolidated && data.standalone) && (kind === 'standalone' ? ', company alone' : ', whole group')}</span></h2>
          {data.consolidated && data.standalone && <Choice small label="Statements" value={kind} onChange={setKind} options={[['consolidated', 'Whole group'], ['standalone', 'Company alone']]} />}
          {x.years && x.quarters && <Choice small label="Period" value={every} onChange={setEvery} options={[['years', 'Yearly'], ['quarters', 'Quarterly']]} />}</div>
        {main && <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1 max-sm:gap-3">{main.rows.map(([name, values]) => <Bars key={name} name={nameOf(name)} periods={main.periods} values={values} yearly={main === x.years} />)}</div>}
      </section>
      <section aria-label="Statements" className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 pl-5"><h2 className="display mr-auto text-[18px]">Statements <span className="text-[14px] font-normal tracking-normal text-dim">₹ crore, by financial year</span></h2>
          <Choice small label="Statement" value={sheet} onChange={setSheet} options={[['income', 'Profit and loss'], ['balance', 'Balance sheet'], ['cash', 'Cash flow']]} /></div>
        {table ? <Statement table={table} growing={sheet !== 'cash'} /> : <p className="border-t p-5 text-dim">Upstox has no {sheet === 'income' ? 'profit and loss' : sheet === 'balance' ? 'balance sheet' : 'cash flow'} figures for this company.</p>}
      </section></>
      : <p className="card p-5 text-dim">Upstox has no yearly or quarterly statements for this company. This is usual for one that was listed recently.</p>}
    <div className="grid grid-cols-2 items-start gap-4 max-xl:grid-cols-1 max-sm:gap-3">
      {data.holdings && <Holders table={data.holdings} />}
      {data.actions.length > 0 && <Actions list={data.actions} />}
    </div>
    {(data.about || data.rivals.length > 0) && <section aria-label="About the company" className="card p-5">
      <h2 className="display text-[18px]">About the company</h2>{data.about && <p className="mt-2 max-w-[75ch] leading-relaxed text-dim">{data.about}</p>}
      {data.rivals.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2"><span className="mr-1">Competitors</span>{data.rivals.map(r => <Link key={r} href={financialsPath(r)} className="flex h-9 items-center gap-2 rounded-full bg-raise pr-3.5 pl-1.5 font-medium transition-colors hover:bg-hover"><Badge symbol={r} size={24} />{r}</Link>)}</div>}
    </section>}
    {data.fetched && <p className="text-[13px] text-dim">Figures from Upstox, downloaded on {longDay(data.fetched)}.</p>}
  </>;
}
const Ratios: Record<string, string> = {'P/E': 'Share price divided by the yearly profit per share', 'P/B': 'Share price divided by the book value per share', ROA: 'Yearly profit as a share of everything the company owns', ROE: 'Yearly profit as a share of the shareholders’ money', ROCE: 'Operating profit as a share of the money the business uses', 'EV/EBITDA': 'Value of the whole business, debt included, divided by its yearly profit before interest, tax and depreciation'};

/** One measure over time, oldest at the left. Each has its own scale, so small profits stay readable beside large sales. */
function Bars({name, periods, values, yearly}: {name: string; periods: string[]; values: (number | null)[]; yearly: boolean}) {
  const items = periods.map((p, i) => [p, values[i]] as const).slice(0, 8).reverse(), seen = items.flatMap(x => x[1] ?? []), hi = Math.max(0, ...seen), lo = Math.min(0, ...seen), size = hi - lo || 1, change = growth(values[0], values[1]), tight = items.length > 5;
  return <figure className="card flex flex-col p-5">
    <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="text-dim">{name}</span>{change !== null && <span className={cn('text-[13px] font-medium', tone(change))}>{pct(change)} <span className="font-normal text-dim">on {yearly ? 'the year' : 'the quarter'} before</span></span>}</figcaption>
    <p className="display mt-1 text-[28px]">{values[0] == null ? '–' : crore(values[0])}</p>
    <div className="mt-4 flex h-44 gap-2" role="list">{items.map(([p, v], i) => <div key={p} role="listitem" aria-label={`${p}: ${v == null ? 'no figure' : crore(v) + ' crore'}`} className="group flex min-w-0 flex-1 flex-col">
      <div className="relative my-5 flex-1">{v != null && <div className={cn('absolute inset-x-0 mx-auto w-full max-w-14')} style={v < 0 ? {top: `${hi / size * 100}%`, height: `max(2px, ${-v / size * 100}%)`} : {bottom: `${-lo / size * 100}%`, height: `max(2px, ${v / size * 100}%)`}}>
        <span aria-hidden className={cn('absolute inset-0 transition-opacity', v < 0 ? 'rounded-b bg-down' : 'rounded-t bg-accent', i < items.length - 1 && 'opacity-55 group-hover:opacity-100')} />
        <span className={cn('absolute left-1/2 -translate-x-1/2 text-[12px] whitespace-nowrap', v < 0 ? 'top-full mt-0.5' : 'bottom-full mb-0.5', tight && 'opacity-0 group-hover:opacity-100', tight && i === items.length - 1 && 'opacity-100')}>{crore(v)}</span></div>}
        <span aria-hidden className="absolute inset-x-[-4px] h-px bg-line" style={{bottom: `${-lo / size * 100}%`}} /></div>
      <span className="text-center text-[12px] leading-tight text-dim">{tight ? p.split(' ').map(w => <span key={w} className="block">{w}</span>) : p}</span></div>)}</div>
  </figure>;
}

const cell = '[&_td]:border-t [&_td]:py-2.5 [&_td]:pl-6 [&_td]:whitespace-nowrap [&_td:last-child]:pr-5 [&_th]:py-2 [&_th]:pl-6 [&_th]:font-normal [&_th]:whitespace-nowrap [&_th]:text-dim [&_th:last-child]:pr-5';
const lead = 'sticky left-0 z-10 bg-card text-left max-w-[44vw] !pl-5';
function Statement({table: {periods, rows}, growing}: {table: Table; growing: boolean}) {
  const total = (s: string) => /^(total|profit (before|after) tax|net profit|cash flow from)/i.test(s);
  return <div className="overflow-x-auto"><table className={cn('w-full text-right', cell)}><thead><tr><th scope="col" className={lead}><span className="sr-only">Line</span></th>{periods.map(p => <th key={p} scope="col">{p}</th>)}{growing && periods.length > 1 && <th scope="col">Last year’s change</th>}</tr></thead>
    <tbody>{rows.map(([name, v]) => { const g = growth(v[0], v[1]); return <tr key={name} className={cn(total(name) && 'font-semibold')}><td className={cn(lead, '!whitespace-normal')}>{nameOf(name)}</td>{v.map((x, i) => <td key={i} className={cn(x != null && x < 0 && 'text-down')}>{x == null ? '–' : crore(x)}</td>)}{growing && periods.length > 1 && <td className="font-normal text-dim">{g === null ? '–' : pct(g)}</td>}</tr>; })}</tbody></table></div>;
}

function Holders({table: {periods, rows}}: {table: Table}) {
  const first = periods.length - 1;
  return <section aria-label="Who owns the shares" className="card overflow-hidden"><div className="p-5 pb-3"><h2 className="display text-[18px]">Who owns the shares</h2><p className="mt-1 text-dim">% of all shares</p></div>
    <div className="overflow-x-auto"><table className={cn('w-full text-right', cell)}><thead><tr><th scope="col" className={lead}><span className="sr-only">Owner</span></th>{periods.map(p => <th key={p} scope="col">{p}</th>)}{first > 0 && <th scope="col">Change</th>}</tr></thead>
      <tbody>{rows.map(([name, v]) => { const d = v[0] != null && v[first] != null ? v[0] - v[first] : null; return <tr key={name}><td className={cn(lead, '!whitespace-normal')}>{nameOf(name)}<span aria-hidden className="mt-1.5 block h-1 w-full min-w-24 rounded-full bg-hover"><span className="block h-full rounded-full bg-accent" style={{width: `${v[0] ?? 0}%`}} /></span></td>{v.map((x, i) => <td key={i} className={i ? 'text-dim' : 'font-semibold'}>{x == null ? '–' : x.toFixed(2)}</td>)}{first > 0 && <td>{d === null ? '–' : (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toFixed(2)}</td>}</tr>; })}</tbody></table></div></section>;
}
function Actions({list}: {list: Company['actions']}) {
  const [all, setAll] = useState(false), sorted = [...list].sort((a, b) => (Date.parse(b.date ?? '') || 0) - (Date.parse(a.date ?? '') || 0));
  return <section aria-label="Dividends, splits and bonuses" className="card overflow-hidden"><h2 className="display p-5 pb-3 text-[18px]">Dividends, splits and bonuses</h2>
    <ul>{sorted.slice(0, all ? undefined : 6).map((a, i) => <li key={i} className="flex items-baseline gap-4 border-t px-5 py-2.5"><span className="w-24 shrink-0 text-dim">{a.date ?? '–'}</span><span className="min-w-0 flex-1">{a.name}</span><span className="font-medium" title={a.details ?? undefined}>{a.ratio ?? (a.amount ? `₹${f1(a.amount).endsWith('.0') ? a.amount.toFixed(0) : a.amount} a share` : '')}</span></li>)}</ul>
    {list.length > 6 && <div className="border-t p-2"><Button kind="quiet" className="w-full" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</Button></div>}</section>;
}
