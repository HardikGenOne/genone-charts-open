// The large price line on the home page
import {AreaSeries, createChart, type IChartApi, type ISeriesApi, type Logical, type Time, type UTCTimestamp} from 'lightweight-charts';
import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {regroup, type Stock} from '@/lib/data';
import {clock, dayName, price} from '@/lib/format';
import {useStore} from '@/lib/store';
import {fontOf, palette} from './view';

export const Spans = [[1, '1D'], [5, '5D'], [21, '1M'], [125, '6M'], [250, '1Y'], [0, 'All']] as const;
export const SpanNames: Record<number, string> = {1: 'in a day', 5: 'in 5 days', 21: 'in a month', 125: 'in 6 months', 250: 'in a year', 0: 'over all your data'};
export type Span = (typeof Spans)[number][0];
/** Closing prices over a span, and the close just before it. Short spans use 5-minute candles, long ones days. */
export function lineOf(stock: Stock, span: Span) {
  const {days} = stock, short = span === 1 || span === 5, bars = short ? stock.bars : regroup(stock.bars, 375).bars;
  const from = !span || days.length <= span ? 0 : short ? stock.index.get(days[days.length - span].start)! : bars.length - span;
  return {points: bars.slice(from).map(b => ({time: b[0] as UTCTimestamp, value: b[4]})), before: from ? bars[from - 1][4] : bars[0][1], short};
}

/** moves: counts the live changes to the last candle. Pointing at the line shows the price and time there, just above it. */
export function HeroChart({stock, span, moves}: {stock: Stock; span: Span; moves: number}) {
  const theme = useStore(s => s.theme), box = useRef<HTMLDivElement>(null), label = useRef<HTMLParagraphElement>(null), [made, setMade] = useState<{chart: IChartApi; line: ISeriesApi<'Area'>; gone: boolean} | null>(null), data = useMemo(() => lineOf(stock, span), [stock, span, moves]);
  const [at, setAt] = useState<number | null>(null), {points, short} = data, point = at === null ? undefined : points[at];
  useEffect(() => {
    const p = palette(), chart = createChart(box.current!, {
      autoSize: true, handleScroll: false, handleScale: false, layout: {background: {color: 'transparent'}, textColor: p.dim, fontFamily: fontOf(), fontSize: 12.5}, grid: {vertLines: {visible: false}, horzLines: {color: p.line}},
      // Room for the label above the highest point
      rightPriceScale: {borderVisible: false, scaleMargins: {top: 0.2, bottom: 0.08}}, timeScale: {borderVisible: false, minBarSpacing: 0.01, secondsVisible: false}, crosshair: {horzLine: {visible: false, labelVisible: false}, vertLine: {color: p.dim, labelVisible: false}},
      localization: {priceFormatter: price},
    });
    const line = chart.addSeries(AreaSeries, {lineWidth: 2, priceLineVisible: false, crosshairMarkerRadius: 5}), own = {chart, line, gone: false};
    chart.subscribeCrosshairMove(e => setAt(e.logical !== undefined && e.seriesData.has(line) ? e.logical : null));
    setMade(own);
    return () => { own.gone = true; chart.remove(); };
  }, [theme]);
  useEffect(() => {
    if (!made || made.gone) return;
    const {chart, line} = made, p = palette(), {points, before, short} = data, color = points[points.length - 1].value >= before ? p.up : p.down;
    line.applyOptions({lineColor: color, topColor: color + '55', bottomColor: color + '00'});
    chart.applyOptions({timeScale: {timeVisible: short}, localization: {timeFormatter: (t: Time) => dayName(t as number) + (short ? ` ${clock(t as number)}` : '')}});
    line.setData(points);
    chart.timeScale().fitContent();
  }, [made, data]);
  useEffect(() => setAt(null), [stock.info.symbol, span]);
  // The label sits above the highest part of the line it covers, and never leaves the chart
  useLayoutEffect(() => {
    const el = label.current;
    if (!el || !point || !made || made.gone) return;
    const time = made.chart.timeScale(), x = time.logicalToCoordinate(at as Logical) ?? 0, w = el.offsetWidth, left = Math.max(8, Math.min(time.width() - w - 8, x - w / 2));
    const from = Math.max(0, Math.floor(time.coordinateToLogical(left) ?? 0)), to = Math.min(points.length - 1, Math.ceil(time.coordinateToLogical(left + w) ?? 0));
    let high = point.value;
    for (let i = from; i <= to; i++) high = Math.max(high, points[i].value);
    el.style.transform = `translate(${left}px, ${Math.max(4, (made.line.priceToCoordinate(high) ?? 0) - el.offsetHeight - 12)}px)`;
  });
  // The chart library follows a mouse by itself, but a finger only after a long press
  const touch = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || !made || made.gone) return;
    const i = made.chart.timeScale().coordinateToLogical(e.clientX - box.current!.getBoundingClientRect().left);
    if (i === null) return;
    const near = Math.max(0, Math.min(points.length - 1, Math.round(i)));
    made.chart.setCrosshairPosition(points[near].value, points[near].time, made.line);
    setAt(near);
  };
  const lift = (e: React.PointerEvent) => { if (e.pointerType === 'touch' && made && !made.gone) { made.chart.clearCrosshairPosition(); setAt(null); } };
  return <div className="absolute inset-0 touch-pan-y select-none" onPointerDownCapture={touch} onPointerMoveCapture={touch} onPointerUpCapture={lift} onPointerCancelCapture={lift}><div ref={box} className="absolute inset-0" />
    {point && <p ref={label} className="pointer-events-none absolute top-0 left-0 z-10 rounded-lg border bg-raise px-3 py-1.5 text-[14px] whitespace-nowrap tabular-nums shadow-lift"><b className="font-semibold">{price(point.value)}</b><span className="ml-2.5 text-dim">{[span !== 1 && dayName(point.time), short && clock(point.time)].filter(Boolean).join(' ')}</span></p>}</div>;
}
