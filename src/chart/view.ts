// The price chart. React only tells it what to show; all drawing happens here.
import {
  CandlestickSeries, createChart, CrosshairMode, HistogramSeries, type IPriceLine, type IPrimitivePaneRenderer, type ISeriesApi,
  LineSeries, LineStyle, LineType, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import {type Bar, type Day, type Filters, type Result, type Trade, trendFor} from '@/engine/rules.js';
import {type Frame, regroup, type Stock} from '@/lib/data';
import {clock, dateOf, dayName, f2, price, seconds, signed} from '@/lib/format';
import {site} from '@/lib/site';
import type {Layer} from '@/lib/store';
import {Inks} from '@/lib/drawings';
import type {Added} from '@/lib/indicators';
import {type ShownId, usesBreaks} from '@/lib/strategies';
import {DrawLayer} from './draw';
import {FilterId, StudyLayer} from './studies';

export const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim();
const Names = ['ground', 'line', 'text', 'dim', 'tc', 'bc', 'up', 'down', 'signal'] as const;
/** Charts sit on cards, so a card's colour is their ground */
export const palette = () => Object.fromEntries(Names.map(n => [n, colour(n === 'ground' ? 'card' : n)])) as Record<(typeof Names)[number], string>;
export const fontOf = () => getComputedStyle(document.body).fontFamily;
const at = (t: number) => t as UTCTimestamp;

export interface Shown {
  stock: Stock; frame: Frame; result: Result; strategy: ShownId; cost: number; filters: Filters; show: Record<Layer, boolean>; indicators: Added[];
}
type Ctx = CanvasRenderingContext2D;

export class ChartView {
  /** Told which candle to describe: the one under the pointer, or the resting one */
  onHover: (bar: number) => void = () => {};
  private latest = false;
  /** The pointer over the prices or an RSI: how far down the chart, the value there, and the length of that RSI, 0 on the prices. null: it left */
  cross: {y: number; value: number; rsi: number} | null = null;
  onCross: () => void = () => {};
  /** Told when the last candle moved */
  onMove: () => void = () => {};
  bars: Bar[] = [];
  private now: Shown | null = null;
  private part: (i: number) => number = i => i;
  private firstOf: number[] = [];                 // for each candle shown, its first 5-minute candle
  private days = new Map<string, Day>();
  private c = palette(); private inks: Record<string, string> = {};
  /** Trend lines and everything else drawn by hand */
  drawing: DrawLayer;
  /** The indicators somebody added */
  studies: StudyLayer;
  private chart; private candles: ISeriesApi<'Candlestick'>; private volume: ISeriesApi<'Histogram'>; private sma: ISeriesApi<'Line'>;
  private last: IPriceLine | null = null; private alertLines: IPriceLine[] = []; private paperLines: IPriceLine[] = []; private redraw = () => {};
  /** Close enough for candles and volume to be drawn here, with round corners. Further out the library draws them. */
  private round = true;
  private selected = -1; private rest = 0;
  private focus: {from: number; lo: number; hi: number; date: string} | null = null;

  constructor(el: HTMLElement) {
    this.chart = createChart(el, {
      autoSize: true, crosshair: {mode: CrosshairMode.Normal}, layout: {fontSize: 12, fontFamily: fontOf()},
      timeScale: {timeVisible: true, secondsVisible: false, minBarSpacing: 0.002, rightOffset: 6, enableConflation: true},
      localization: {timeFormatter: (t: Time) => this.now?.frame === 375 ? dayName(t as number) : `${dayName(t as number)}  ${clock(t as number)}`},
    });
    this.candles = this.chart.addSeries(CandlestickSeries, {
      borderVisible: false, priceLineVisible: false, lastValueVisible: false, priceFormat: {type: 'custom', formatter: price, minMove: 0.01},
      // After picking a trade, prices are scaled to that day only, so an overnight gap doesn't flatten it
      autoscaleInfoProvider: (original: () => any) => this.focus ? {priceRange: {minValue: this.focus.lo, maxValue: this.focus.hi}} : original(),
    });
    this.volume = this.chart.addSeries(HistogramSeries, {priceScaleId: '', priceFormat: {type: 'volume'}, lastValueVisible: false, priceLineVisible: false});
    this.volume.priceScale().applyOptions({scaleMargins: {top: 0.88, bottom: 0}});
    this.sma = this.chart.addSeries(LineSeries, {lineWidth: 2, lineType: LineType.WithSteps, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null});
    const layer = (zOrder: 'bottom' | 'normal' | 'top', draw: (c: Ctx) => void) => ({
      zOrder: () => zOrder,
      renderer: (): IPrimitivePaneRenderer => ({draw: target => target.useMediaCoordinateSpace(({context}) => { context.save(); draw(context); context.restore(); })}),
    });
    const layers = [layer('bottom', c => this.drawBack(c)), layer('normal', c => this.drawCandles(c)), layer('top', c => this.drawFront(c))];
    this.candles.attachPrimitive({
      attached: p => { this.redraw = p.requestUpdate; }, updateAllViews() {}, paneViews: () => layers,
      // Keep stops and targets of the visible trades inside the price scale
      autoscaleInfo: (from, to) => {
        if (!this.now || this.focus) return null;
        const {days} = this.now.stock, d = days[days.length - 1], cpr = this.latest && this.now.frame !== 375 && this.now.show.cpr && d.pivot != null && to >= this.pos(d.start) ? [d.cpr_bottom!, d.cpr_top!] : [];
        const ps = !this.now.show.trades ? cpr : this.now.result.trades.filter(t => this.pos(t.exit_time) >= from && this.pos(t.entry_time) <= to).flatMap(t => [t.stop ?? t.entry, t.target ?? t.exit]).concat(cpr);
        return ps.length ? {priceRange: {minValue: Math.min(...ps), maxValue: Math.max(...ps)}} : null;
      },
    });
    this.drawing = new DrawLayer(el, {
      bars: () => this.bars, frame: () => this.now!.frame, symbol: () => this.now?.stock.symbol ?? '', tick: () => this.now?.stock.tick || 0.05,
      x: this.x, y: this.y, priceAt: y => this.candles.coordinateToPrice(y) ?? 0, gap: this.spacing, size: () => this.chart.paneSize(0), colour: name => this.inks[name], font: fontOf,
    });
    this.studies = new StudyLayer(el, this.chart, this.candles, {gap: this.spacing, x: this.x, colour: name => this.inks[name], held: () => !!this.focus});
    this.candles.attachPrimitive(this.drawing);
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(r => {
      if (this.focus && r && (Math.abs(r.from - this.focus.from) > 3 || r.to - r.from > 95)) this.focus = null;
      const round = this.spacing() > 3.5;
      if (round !== this.round) { this.round = round; queueMicrotask(() => this.dress()); }   // not while the library is still zooming, or its lines are left with an old range
    });
    this.chart.subscribeCrosshairMove(p => { if (this.bars.length) this.onHover(p.time !== undefined && p.logical !== undefined && this.bars[p.logical] ? p.logical : this.rest);
      const pane = p.point && p.paneIndex ? this.studies.under(p.paneIndex, p.point.y) : undefined, a = pane?.item.a, rsi = a?.kind === 'rsi' && a.params.source === 'close' ? a.params.length as number : 0;
      const value = !p.point || (p.paneIndex && !rsi) ? null : pane ? pane.value : this.candles.coordinateToPrice(p.point.y);
      this.cross = value === null ? null : {y: p.point!.y + (pane?.top ?? 0), value, rsi};
      this.onCross();
    });
    this.theme();
  }
  destroy() { this.drawing.destroy(); this.studies.destroy(); this.chart.remove(); }

  theme() {
    this.inks = Object.fromEntries(['card', ...Inks].map(n => [n, colour(n)]));
    const c = this.c = palette(), cross = {color: c.dim + '80', style: LineStyle.Dashed, width: 1 as const, labelBackgroundColor: colour('hover')};
    this.chart.applyOptions({
      layout: {background: {color: 'transparent'}, textColor: c.dim, panes: {separatorColor: c.line, separatorHoverColor: c.line}},
      grid: {vertLines: {visible: false}, horzLines: {color: c.line + '70'}}, rightPriceScale: {borderVisible: false, entireTextOnly: true}, timeScale: {borderVisible: false}, crosshair: {vertLine: cross, horzLine: cross},
    });
    this.sma.applyOptions({color: c.signal});
    this.dress();
    if (this.now) { this.setBars(); this.setLines(); this.studies.dress(); }
  }
  private dress() {
    const c = this.c, none = 'transparent', up = this.round ? none : c.up, down = this.round ? none : c.down;
    this.candles.applyOptions({upColor: up, downColor: down, wickUpColor: up, wickDownColor: down});
    this.volume.applyOptions({visible: !this.round && !!this.now?.show.volume});
  }

  /** Shows a stock, or the same stock with other settings. Only what changed is set again. */
  update(next: Shown) {
    const old = this.now, stock = old?.stock !== next.stock, bars = stock || old?.frame !== next.frame;
    // Live candles only add to the end, so the view and the chosen trade stay where they are
    const added = stock && old?.stock.info === next.stock.info && old.frame === next.frame, range = added ? this.chart.timeScale().getVisibleLogicalRange() as {from: number; to: number} | null : null, length = this.bars.length;
    this.now = next;
    if (stock) this.days = new Map(next.stock.days.map(d => [d.date, d]));
    if (bars) {
      const g = regroup(next.stock.bars, next.frame);
      this.bars = g.bars; this.part = g.part; this.firstOf = [];
      next.stock.bars.forEach((_, i) => { this.firstOf[g.part(i)] ??= i; });
      if (next.frame === 375 && next.stock.daily) this.bars = this.bars.map(b => { const d = next.stock.daily!.get(dateOf(b[0])); return d ? [b[0], d[1], d[2], d[3], d[4], d[5]] : b; });
      if (!added) { this.drawing.reset(old?.stock.symbol !== next.stock.symbol); this.focus = null; this.rest = this.bars.length - 1; this.selected = -1; }
      else if (this.latest || this.bars.length - length < 4) {
        // Live candles: whoever is looking at the newest one keeps looking at the newest one
        const more = this.bars.length - length;
        if (this.rest === length - 1) this.rest += more;
        if (range && range.to >= length - 1) { range.from += more; range.to += more; if (this.focus) this.focus.from += more; }
      }
      this.chart.applyOptions({timeScale: {timeVisible: next.frame !== 375}});
    }
    if (bars) { this.studies.lift(); this.setBars(); }
    if (range) this.chart.timeScale().setVisibleLogicalRange(range);
    if (bars || old!.show !== next.show || old!.filters !== next.filters) this.setLines();
    if (bars || old!.indicators !== next.indicators || old!.show.rsi !== next.show.rsi || old!.filters.rsi !== next.filters.rsi) this.setStudies();
    this.volume.applyOptions({visible: next.show.volume && !this.round});
    if (this.focus) this.focusOn(this.days.get(this.focus.date)!);
    if (bars) this.onHover(this.rest);
    this.redraw();
  }
  /** Draws the last candle again after a live price changed it */
  touch() {
    if (!this.now || !this.bars.length) return;
    const i = this.bars.length - 1, b = this.bars[i], {stock, frame} = this.now, c = this.c, day = this.days.get(dateOf(b[0]));
    if (frame !== 5) {
      const own = stock.bars.slice(this.firstOf[i]);
      b[2] = Math.max(...own.map(x => x[2])); b[3] = Math.min(...own.map(x => x[3])); b[4] = own[own.length - 1][4]; b[5] = own.reduce((n, x) => n + x[5], 0);
    }
    const color = b[4] >= b[1] ? c.up : c.down;
    this.candles.update({time: at(b[0]), open: b[1], high: b[2], low: b[3], close: b[4]});
    this.volume.update({time: at(b[0]), value: b[5], color: color + '59'});
    this.last?.applyOptions({price: b[4], color: color + '99', axisLabelColor: color});
    this.studies.touch();
    if (this.focus && day && this.focus.date === day.date) this.focusOn(day);
    this.onMove(); this.redraw();
  }
  /** How wide the prices on the right are */
  axis = () => this.chart.priceScale('right').width();
  /** Entry, stop and target of an open paper trade */
  paper(lines: [number, string, 'accent' | 'up' | 'down'][]) {
    for (const l of this.paperLines) this.candles.removePriceLine(l);
    this.paperLines = lines.map(([price, title, name]) => { const color = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim(); return this.candles.createPriceLine({price, color, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: this.c.ground, title}); });
  }
  /** A thin line with a price label at each active price alert */
  alerts(levels: [price: number, title: string][]) {
    for (const l of this.alertLines) this.candles.removePriceLine(l);
    this.alertLines = levels.map(([price, title]) => this.candles.createPriceLine({price, color: this.c.signal + 'b3', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, axisLabelColor: this.c.signal, axisLabelTextColor: this.c.ground, title}));
  }
  /** The 5-minute candle to describe for a candle on the chart */
  source = (i: number) => this.firstOf[i];

  // ───── Data on the chart ─────
  private setBars() {
    const c = this.c, end = this.bars[this.bars.length - 1];
    this.candles.setData(this.bars.map(b => ({time: at(b[0]), open: b[1], high: b[2], low: b[3], close: b[4]})));
    if (this.last) this.candles.removePriceLine(this.last);
    const color = end[4] >= end[1] ? c.up : c.down;
    this.last = this.candles.createPriceLine({price: end[4], color: color + '99', lineWidth: 1, lineStyle: LineStyle.SparseDotted, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: c.ground, title: ''});
    this.volume.setData(this.bars.map(b => ({time: at(b[0]), value: b[5], color: (b[4] >= b[1] ? c.up : c.down) + '59'})));
  }
  private setLines() {
    const {show, stock, filters, frame} = this.now!, c = this.c;
    this.sma.applyOptions({visible: show.sma});
    if (show.sma) {
      const values = trendFor(stock, filters.trend.minutes, filters.trend.length), out = new Map<number, number | null>();
      stock.bars.forEach((b, i) => out.set(this.part(i), values.get(b[0])!.sma));
      this.sma.setData(this.bars.map((b, i) => { const v = out.get(i); return v == null ? {time: at(b[0])} : {time: at(b[0]), value: v}; }));
    }
  }
  private setStudies() {
    const {show, filters: {rsi: {length, low, high}}, indicators, frame} = this.now!, own: Added[] = show.rsi ? [{id: FilterId, kind: 'rsi', params: {length, low, high, source: 'close'}, looks: {0: {ink: 'text'}}}] : [];
    this.studies.set([...own, ...indicators], this.bars, {frame, pivot: date => this.days.get(date)?.pivot});
    this.studies.onLayout();                               // the names beside them
  }
  // ───── Moving around ─────
  private pos = (time: number) => this.part(this.now!.stock.index.get(time)!);
  private spacing = () => this.chart.timeScale().options().barSpacing;
  private focusOn(d: Day) {
    const {stock, result, strategy, frame, show} = this.now!;
    if (frame !== 5) return;
    const bars = stock.barsOf(d), levels = !show.trades ? [] : result.trades.filter(t => t.date === d.date).flatMap(t => [t.stop ?? t.entry, t.target ?? t.exit, ...(t.zone ? [t.zone[1], t.zone[2]] : [])]);
    // A virgin CPR can be far from today's CPR, so today's lines are not forced into view there
    const lines = !show.cpr || strategy === 'virgin' || d.pivot == null ? [] : [d.cpr_bottom!, d.cpr_top!];
    this.focus = {from: this.pos(d.start) - 4, date: d.date, lo: Math.min(...lines, ...bars.map(b => b[3]), ...levels), hi: Math.max(...lines, ...bars.map(b => b[2]), ...levels)};
  }
  /** The newest candles, with today's CPR in view. It stays with them when newer ones arrive, until something else is chosen. */
  goLatest() {
    if (!this.now) return;
    const n = this.bars.length;
    this.focus = null; this.latest = true; this.rest = n - 1;
    this.chart.priceScale('right').applyOptions({autoScale: true});
    this.chart.timeScale().setVisibleLogicalRange({from: Math.max(0, n - (this.chart.timeScale().width() < 500 ? 45 : 90)), to: n + 5});
    this.onHover(this.rest);
  }
  goTo(date: string) {
    const d = this.days.get(date);
    if (!d || !this.now) return;
    this.latest = false;
    this.focusOn(d);
    const from = this.pos(d.start), to = this.pos(d.end), space = this.now.frame === 5 ? 4 : Math.max(4, 32 - (to - from) / 2);
    this.chart.priceScale('right').applyOptions({autoScale: true});
    this.chart.timeScale().setVisibleLogicalRange({from: from - space, to: to + space});
    this.rest = to;
    this.onHover(to);
  }
  pick(i: number) {
    this.selected = i;
    const t = this.now?.result.trades[i];
    if (t) this.goTo(t.date);
    this.redraw();
  }
  /** Marks a trade without moving the chart */
  mark(i: number) { this.selected = i; this.redraw(); }
  /** The last so many days */
  lastDays(n: number) {
    const {days} = this.now!.stock, d = days[Math.max(0, days.length - n)];
    this.focus = null; this.chart.priceScale('right').applyOptions({autoScale: true});
    this.chart.timeScale().setVisibleLogicalRange({from: this.pos(d.start) - 1, to: this.bars.length + Math.min(6, n * 2)});
  }
  fit() { this.focus = null; this.chart.priceScale('right').applyOptions({autoScale: true}); this.chart.timeScale().fitContent(); }
  /** The chart has no ground of its own, so a picture gets the card's */
  picture() {
    const shot = this.chart.takeScreenshot(true), out = document.createElement('canvas'), c = out.getContext('2d')!;
    out.width = shot.width; out.height = shot.height; c.fillStyle = this.c.ground; c.fillRect(0, 0, out.width, out.height); c.drawImage(shot, 0, 0);
    if (site.guest) { c.fillStyle = this.c.text; c.globalAlpha = 0.5; c.font = `600 ${out.width / 40}px sans-serif`; c.textAlign = 'center'; c.fillText('Demo data, not real prices', out.width / 2, out.height / 8); }
    return out;
  }

  // ───── Everything below is drawn on the chart itself ─────
  private x = (i: number) => this.chart.timeScale().logicalToCoordinate(i as never) ?? 0;
  private y = (p: number) => this.candles.priceToCoordinate(p) ?? 0;
  private seen() { const r = this.chart.timeScale().getVisibleLogicalRange(); return (a: number, b: number) => !!r && b >= r.from && a <= r.to; }
  private line(c: Ctx, x1: number, y1: number, x2: number, y2: number, color: string, width: number, dash: number[] = []) {
    c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.setLineDash(dash); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]);
  }
  /** Text with a thin edge in the ground's colour, so it stays readable on top of candles */
  private text(c: Ctx, x: number, y: number, text: string, color: string) {
    c.lineJoin = 'round'; c.strokeStyle = this.c.ground; c.lineWidth = 4; c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y);
  }
  private pill(c: Ctx, x: number, y: number, text: string, color: string) {
    const w = c.measureText(text).width + 18;
    c.beginPath(); c.roundRect(x, y - 11, w, 22, 11); c.fillStyle = this.c.ground; c.fill(); c.fillStyle = color + '2b'; c.fill();
    c.fillStyle = color; c.fillText(text, x + 9, y + 4);
  }
  /** From the entry to the target or the stop: clear at the entry, stronger towards the level, round at the far end */
  private zone(c: Ctx, x: number, w: number, from: number, to: number, color: string, chosen: boolean) {
    const h = Math.abs(to - from), top = Math.min(from, to), round = Math.min(10, h / 2, w / 2), fill = c.createLinearGradient(0, from, 0, to);
    if (h < 0.5) return;
    fill.addColorStop(0, color + (chosen ? '12' : '08')); fill.addColorStop(1, color + (chosen ? '4a' : '24'));
    c.fillStyle = fill; c.beginPath(); c.roundRect(x, top, w, h, to < from ? [round, round, 0, 0] : [0, 0, round, round]); c.fill();
    if (chosen) { c.save(); c.clip(); this.line(c, x, to, x + w, to, color, 5); c.restore(); }
  }

  private drawCandles(c: Ctx) {
    const r = this.chart.timeScale().getVisibleLogicalRange();
    if (!this.now || !this.round || !r) return;
    const {show, stock, strategy, frame} = this.now, k = this.c, marked = show.breaks && usesBreaks(strategy) && frame === 5, gap = this.spacing(), a = Math.max(0, Math.floor(r.from)), b = Math.min(this.bars.length - 1, Math.ceil(r.to));
    // Whole screen pixels, with an odd width, keep each wick sharp and in the middle of its body
    const dpr = devicePixelRatio || 1, snap = (v: number) => Math.round(v * dpr) / dpr, wick = Math.max(1, Math.round(dpr * 1.1)) / dpr, half = Math.max(1, Math.round(Math.min(gap * 0.33, 11) * dpr)) / dpr, wide = 2 * half + wick;
    if (show.volume) {
      const floor = this.chart.paneSize(0).height, tall = floor * 0.13;
      let most = 1;
      for (let i = a; i <= b; i++) most = Math.max(most, this.bars[i][5]);
      for (let i = a; i <= b; i++) {
        const v = this.bars[i], h = v[5] / most * tall;
        if (h < 0.5) continue;
        c.fillStyle = (v[4] >= v[1] ? k.up : k.down) + '3d'; c.beginPath(); c.roundRect(snap(this.x(i)) - half, floor - h, wide, h, [Math.min(3, half, h), Math.min(3, half, h), 0, 0]); c.fill();
      }
    }
    for (let i = a; i <= b; i++) {
      const v = this.bars[i], fresh = marked && stock.breakAt.get(v[0]), x = snap(this.x(i)), top = snap(this.y(Math.max(v[1], v[4]))), h = Math.max(wick, snap(this.y(Math.min(v[1], v[4]))) - top), high = this.y(v[2]), low = this.y(v[3]);
      c.fillStyle = fresh ? (fresh > 0 ? k.tc : k.bc) : v[4] >= v[1] ? k.up : k.down;
      c.beginPath(); c.roundRect(x, high, wick, Math.max(wick, low - high), wick / 2); c.fill();
      c.beginPath(); c.roundRect(x - half, top, wide, h, Math.min(3.5, half * 0.7, h / 2)); c.fill();
    }
  }

  private drawBack(c: Ctx) {
    if (!this.now) return;
    const {stock, show, result, frame} = this.now, live = (date: string) => date > stock.info.to, seen = this.seen(), half = this.spacing() / 2, k = this.c, dayWidth = half * 750 / frame, fine = dayWidth > 8;   // zoomed far out, thousands of days are in view: draw each one simply
    if (show.cpr) for (const d of stock.days) {
      if (d.pivot == null) continue;
      const a = this.pos(d.start), b = this.pos(d.end);
      if (!seen(a, b)) continue;
      const x1 = this.x(a) - half, x2 = this.x(b) + half, top = this.y(d.cpr_top!), bottom = this.y(d.cpr_bottom!), pivot = this.y(d.pivot);
      c.globalAlpha = live(d.date) || result.status.get(d.date) === 'Eligible' ? 1 : 0.4;
      if (!fine) { c.fillStyle = k.tc; c.fillRect(x1, top, Math.max(1, x2 - x1), 1); c.fillStyle = k.bc; c.fillRect(x1, bottom, Math.max(1, x2 - x1), 1); c.globalAlpha = 1; continue; }
      // Each line glows into the band, and a small space separates one day from the next
      const inset = Math.min(3, dayWidth * 0.06), l = x1 + inset, w = x2 - x1 - 2 * inset, band = c.createLinearGradient(0, top, 0, bottom > top ? bottom : top + 1);
      band.addColorStop(0, k.tc + '38'); band.addColorStop(0.5, k.tc + '0a'); band.addColorStop(0.5, k.bc + '0a'); band.addColorStop(1, k.bc + '38');
      c.fillStyle = band; c.beginPath(); c.roundRect(l, top, w, bottom - top, Math.min(4, (bottom - top) / 2, w / 2)); c.fill();
      if (dayWidth > 60 && bottom - top > 8) this.line(c, l + 2, pivot, l + w - 2, pivot, k.dim + 'b3', 1.2, [0.1, 5]);
      this.line(c, l, top, l + w, top, k.tc, 1.6);
      this.line(c, l, bottom, l + w, bottom, k.bc, 1.6);
      c.globalAlpha = 1;
    }
    if (!show.trades) return;
    result.trades.forEach((t, i) => {
      if (t.zone) {
        const d = this.days.get(t.date)!, a = this.pos(d.start), b = this.pos(d.end);
        if (seen(a, b)) {
          const x1 = this.x(a) - half, x2 = this.x(b) + half, top = this.y(t.zone[2]), bottom = this.y(t.zone[1]);
          c.fillStyle = k.signal + '1c'; c.beginPath(); c.roundRect(x1, top, x2 - x1, bottom - top, Math.min(4, (bottom - top) / 2)); c.fill();
          this.line(c, x1, top, x2, top, k.signal, 1.2, [5, 5]); this.line(c, x1, bottom, x2, bottom, k.signal, 1.2, [5, 5]);
        }
      }
      const a = this.pos(t.entry_time), b = this.pos(t.exit_time);
      if (!fine || !seen(a, b)) return;
      const x1 = this.x(a) - half, w = Math.max(this.x(b) + half - x1, 2), e = this.y(t.entry), chosen = i === this.selected;
      this.zone(c, x1, w, e, this.y(t.target ?? (t.points > 0 ? t.exit : t.entry)), k.up, chosen);
      this.zone(c, x1, w, e, this.y(t.stop ?? (t.points < 0 ? t.exit : t.entry)), k.down, chosen);
      if (chosen) this.line(c, x1, e, x1 + w, e, k.text + '99', 1);
    });
  }

  private drawFront(c: Ctx) {
    if (!this.now) return;
    const {stock, show, result, frame, cost, strategy} = this.now, live = (date: string) => date > stock.info.to, seen = this.seen(), gap = this.spacing(), k = this.c, dayWidth = gap * 375 / frame, small = frame === 5, words = gap > 7 && frame !== 375;
    c.font = `600 11.5px ${fontOf()}`;
    if (show.cpr && dayWidth > 75) for (const d of stock.days) {
      if (d.pivot == null) continue;
      const a = this.pos(d.start);
      // A day cut off by the left edge is named only while enough of it is left
      if (seen(a, this.pos(d.end)) && this.x(this.pos(d.end)) > 110) this.text(c, Math.max(this.x(a) - gap / 2, 0) + 6, this.y(d.cpr_top!) - 7, `CPR ${f2(d.width_pct!)}%`, live(d.date) || result.status.get(d.date) === 'Eligible' ? k.tc : k.dim);
    }
    if (dayWidth <= 10) return;
    // Marks beyond the same candle line up instead of covering each other
    const used = new Map<string, number>(), place = (i: number, above: boolean, height: number) => {
      const key = i + (above ? 'a' : 'b'), off = used.get(key) ?? 7; used.set(key, off + height);
      return above ? this.y(this.bars[i][2]) - off : this.y(this.bars[i][3]) + off;
    };
    const arrow = (i: number, up: boolean, size: number, color: string) => {
      const x = this.x(i), y = place(i, !up, size * 1.7 + 3), d = up ? 1 : -1;
      c.fillStyle = c.strokeStyle = color; c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x - size, y + d * size * 1.4); c.lineTo(x + size, y + d * size * 1.4); c.closePath(); c.fill(); c.stroke();
    };
    const middle = (i: number, above: boolean, text: string, color: string) => { const y = place(i, above, 15); this.text(c, this.x(i) - c.measureText(text).width / 2, above ? y - 1 : y + 9, text, color); };
    if (show.breaks && usesBreaks(strategy) && small) for (const [t, d] of stock.breaks) { const i = this.pos(t); if (seen(i, i)) arrow(i, d > 0, Math.min(3, gap * 0.4), d > 0 ? k.tc : k.bc); }
    if (!show.trades) return;
    if (strategy !== 'retest' && small) for (const t of result.signals.keys()) { const i = this.pos(t); if (seen(i, i)) { c.fillStyle = k.signal; c.beginPath(); c.arc(this.x(i), this.y((this.bars[i][2] + this.bars[i][3]) / 2), 3, 0, 7); c.fill(); } }
    result.trades.forEach((t, i) => {
      const a = this.pos(t.entry_time), b = this.pos(t.exit_time);
      if (!seen(a, b)) return;
      const long = t.dir > 0, net = t.points - t.entry * cost / 100, x1 = this.x(a), x2 = this.x(b), e = this.y(t.entry), x = this.y(t.exit), tint = net > 0 ? k.up : k.down, chosen = i === this.selected;
      if (dayWidth > 60) arrow(a, long, Math.min(4.5, Math.max(2.5, gap * 0.5)), k.text);
      if (words) { middle(a, !long, `#${i + 1}`, k.text); if (!chosen) middle(b, long, `#${i + 1} ${signed(net)}`, tint); }
      this.line(c, x1, e, x2, x, k.text + (chosen ? 'd9' : '73'), 1.6, [0.1, 5]);
      for (const [px, py, f] of [[x1, e, k.text], [x2, x, tint]] as const) { c.fillStyle = f; c.strokeStyle = k.ground; c.lineWidth = 2; c.beginPath(); c.arc(px, py, chosen ? 5 : dayWidth > 60 ? 3.5 : 2.5, 0, 7); c.stroke(); c.fill(); }
      if (t.part) { c.fillStyle = k.up; c.strokeStyle = k.ground; c.lineWidth = 2; c.beginPath(); c.arc(this.x(this.pos(t.part[1])), this.y(t.part[2]), chosen ? 5 : dayWidth > 60 ? 3.5 : 2.5, 0, 7); c.stroke(); c.fill(); }
      if (chosen && gap > 4) this.levels(c, t, x1, x2, e, x, gap, net);
    });
  }
  /** Prices of the chosen trade, beside its box, or inside its right end when the screen edge is too close */
  private levels(c: Ctx, t: Trade, x1: number, x2: number, e: number, x: number, gap: number, net: number) {
    const k = this.c, room = this.chart.timeScale().width() - x2 > 210, made = (p: number) => (p === t.exit ? `   ${signed(net)}` : ''), left = room ? x2 + gap / 2 + 8 : Math.max(x1, x2 - 200), taken: number[] = [];
    const put = (y: number, text: string, color: string) => { let to = y; for (const o of taken) if (Math.abs(to - o) < 25) to = o + (to < o ? -25 : 25); taken.push(to); this.pill(c, left, to, text, color); };
    if (t.target !== null) put(this.y(t.target), `Target ${price(t.target)}${t.part ? `   ${t.part[0]}% out` : made(t.target)}`, k.up);
    if (t.stop !== null) put(this.y(t.stop), `Stop ${price(t.stop)}${made(t.stop)}`, k.down);
    put(e, `${t.side} ${price(t.entry)}`, k.text);
    if ((t.exit !== t.target || t.part) && t.exit !== t.stop) put(x, `Exit ${price(t.exit)}${made(t.exit)}`, net > 0 ? k.up : k.down);
    if (t.zone) this.text(c, Math.max(this.x(this.pos(this.days.get(t.date)!.start)), 0) + 6, this.y(t.zone[1]) + 16, `Virgin CPR of ${dayName(seconds(t.zone[0]))}`, k.signal);
  }
  dateAt = (i: number) => dateOf(this.bars[i][0]);
}
