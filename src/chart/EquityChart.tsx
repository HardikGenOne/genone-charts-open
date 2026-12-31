import {createChart, type IChartApi, type ISeriesApi, LineSeries, LineStyle, type Time} from 'lightweight-charts';
import {useEffect, useMemo, useRef, useState} from 'react';
import {buyAndHold, equity, type Trade} from '@/engine/rules.js';
import type {Stock} from '@/lib/data';
import {dayName, f1, rupees, tone} from '@/lib/format';
import {costKind, set, shownId, useStore} from '@/lib/store';
import {NumberField} from '@/ui';
import {fontOf, palette} from './view';

/** One account that takes every trade of the strategy, next to simply holding the stock */
export function EquityReport({stock, trades}: {stock: Stock; trades: Trade[]}) {
  const {capital, leverage} = useStore(s => s.account), cost = useStore(s => s.costs[costKind(shownId(s))].pct), theme = useStore(s => s.theme);
  const box = useRef<HTMLDivElement>(null), chart = useRef<IChartApi | null>(null), lines = useRef<ISeriesApi<'Line'>[]>([]), [day, setDay] = useState<string>();
  const curves = useMemo(() => {
    const run = (name: string, tint: 'tc' | 'signal', c: number) => {
      const r = equity(trades, capital, leverage, c), close = new Map(r.after.map(t => [t.date, t.balance])), byDay = new Map<string, number>();
      let balance = capital;
      for (const d of stock.days) byDay.set(d.date, (balance = close.get(d.date) ?? balance));
      return {name, tint, ...r, byDay};
    };
    return [run('No costs at all', 'tc', 0), run(`After ${cost}% costs a trade`, 'signal', cost), {name: 'Bought and held', tint: 'dim' as const, ...buyAndHold(stock.bars, stock.days, stock.index, capital)}];
  }, [stock, trades, capital, leverage, cost]);
  useEffect(() => {
    const p = palette(), c = chart.current = createChart(box.current!, {
      autoSize: true, layout: {background: {color: p.ground}, textColor: p.dim, fontFamily: fontOf(), fontSize: 12}, grid: {vertLines: {visible: false}, horzLines: {color: p.line + '88'}},
      crosshair: {horzLine: {visible: false, labelVisible: false}}, rightPriceScale: {borderColor: p.line}, timeScale: {borderColor: p.line, minBarSpacing: 0.01, rightOffset: 2},
      localization: {priceFormatter: rupees, timeFormatter: (t: Time) => dayName(t as string)},
    });
    lines.current = (['tc', 'signal', 'dim'] as const).map(k => c.addSeries(LineSeries, {color: p[k], lineWidth: 2, priceLineVisible: false}));
    c.subscribeCrosshairMove(e => setDay(e.time as string | undefined));
    return () => { c.remove(); lines.current = []; };
  }, [theme]);
  useEffect(() => {
    lines.current.forEach((l, i) => l.setData([...curves[i].byDay].map(([time, value]) => ({time, value}))));
    const start = lines.current[0].createPriceLine({price: capital, color: palette().dim, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: 'Start'}), l = lines.current[0];
    chart.current!.timeScale().fitContent();
    return () => { if (lines.current.includes(l)) l.removePriceLine(start); };
  }, [curves, capital, theme]);
  const on = day !== undefined && curves[0].byDay.has(day), stopped = curves.filter(c => c.stopped);
  return <div className="flex h-full min-h-0 flex-col gap-2 px-5 pt-1 pb-3">
    <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
      <div className="min-w-0 flex-1 overflow-x-auto"><table className="w-full min-w-[640px] whitespace-nowrap text-right [&_td]:py-0.5 [&_td]:pl-4 [&_th]:pl-4 [&_th]:font-normal [&_th]:text-dim">
        <thead><tr><th className="pl-0! text-left">{on ? `Balance on ${dayName(day)}` : 'Balance at the end'}</th><th>{on ? 'That day' : 'Final'}</th><th>Return</th><th>Biggest fall</th><th>Lowest</th><th>Losses in a row</th><th>Costs paid</th></tr></thead>
        <tbody>{curves.map(c => { const b = on ? c.byDay.get(day)! : c.final, g = (b / capital - 1) * 100; return <tr key={c.tint}><td className="pl-0! text-left"><i aria-hidden className="mr-2 inline-block h-[3px] w-3.5 rounded align-middle" style={{background: `var(--${c.tint})`}} />{c.name}</td><td>{rupees(b)}</td><td className={tone(g)}>{(g > 0 ? '+' : g < 0 ? '−' : '') + f1(Math.abs(g))}%</td><td>{f1(c.drawdown)}%</td><td>{rupees(c.lowest)}</td><td>{c.streak ?? '–'}</td><td>{c.paid === null ? '–' : rupees(c.paid)}</td></tr>; })}</tbody>
      </table></div>
      <div className="flex gap-2"><NumberField className="w-28" label="Capital (₹)" value={capital} min={1000} max={100000000} step={1000} onChange={v => set(s => ({account: {...s.account, capital: v}}))} /><NumberField className="w-20" label="Leverage (×)" value={leverage} min={1} max={5} step={0.5} onChange={v => set(s => ({account: {...s.account, leverage: v}}))} /></div>
    </div>
    <div ref={box} className="min-h-24 flex-1" />
    <p className="text-[12.5px] text-dim">Each trade uses the full {leverage}× of the current balance, in whole shares. ₹0 brokerage does not cover taxes, exchange charges and slippage, which the second line takes off. Bought and held has no leverage, costs or dividends.{stopped.map(c => ` ${c.name}: too small to buy one share from ${dayName(c.stopped!)}, so trading stops.`)}</p>
  </div>;
}
