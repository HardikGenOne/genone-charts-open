import {Code, RotateCcw, X} from 'lucide-react';
import {type ReactNode, useEffect} from 'react';
import {useLocation} from 'wouter';
import {loadSaved, openScript, useSaved} from '@/lib/code';
import {site} from '@/lib/site';
import {choose, costKind, changeSetting, set, useSettings, useStore} from '@/lib/store';
import {fieldOf, type StrategyId, Strategies, StrategyIds, TrendFrames} from '@/lib/strategies';
import {baseOf} from '@/lib/strategies';
import {chartPath} from './Search';
import {Button, Choice, cn, NumberField, Select, Switch} from '@/ui';

const Section = ({children, className}: {children: ReactNode; className?: string}) => <section className={cn('border-b px-4 py-4 last:border-b-0', className)}>{children}</section>;

/** Strategy, its settings, the filters and the costs. The chart and the backtest page share these. */
export function StrategyPanel({note}: {note?: ReactNode}) {
  const id = useStore(s => s.strategy), now = useSettings(id), {side, trend, rsi} = useStore(), python = useStore(s => s.python), last = useStore(s => s.last), [at, go] = useLocation(), kind = costKind(python ? 'code' : id), cost = useStore(s => s.costs[kind]), base = baseOf(id), changed = Strategies[id].keys.some(k => now[k] !== base[k]);
  const middle = +((rsi.low + rsi.high) / 2).toFixed(2);
  const own = useSaved(s => s.own), mine = python && own.find(s => s.code === python.source && s.name === python.name);
  useEffect(() => { if (!useSaved.getState().place) void loadSaved(); }, []);
  // The editor is on the chart page
  const edit = () => { if (mine) openScript(`own:${mine.name}`); set({code: true, report: false}); if (!at.startsWith('/chart')) go(chartPath(last)); };
  // The chart can also hold code that isn't saved, or an example. That one stands on top
  const pick = <Select label="Strategy" className="h-11 text-[15px] font-semibold" value={mine ? `own:${mine.name}` : python ? 'code' : id} onChange={v => { const o = own.find(s => `own:${s.name}` === v); if (o) set({python: {name: o.name, source: o.code}}); else if (v !== 'code') choose(v as StrategyId); }}
    options={[...(python && !mine ? [['code', python.name, 'In the editor']] : []), ...own.map((s, i) => [`own:${s.name}`, s.name, i ? undefined : 'Your strategies']), ...StrategyIds.map((s, i) => [s, Strategies[s].name, i ? undefined : 'Built in'])] as [string, string, string?][]} />;
  const costs = <Section>
    <Switch on={cost.on} onChange={on => set(s => ({costs: {...s.costs, [kind]: {...cost, on}}}))}>Take off costs</Switch>
    <div className="mt-1 flex items-center gap-2 text-dim"><NumberField hideLabel label="Costs per trade in %" className="w-20" value={cost.pct} min={0} max={1} step={0.01} onChange={pct => set(s => ({costs: {...s.costs, [kind]: {...cost, pct}}}))} />% per trade</div>
  </Section>;
  if (python) return <><Section className="space-y-3">{pick}<p className="leading-relaxed text-dim">Your own strategy in Python. Its settings are in the code, and the filters of the other strategies don’t change it.</p><Button kind="soft" className="w-full" onClick={edit}><Code size={15} />Edit the code</Button></Section>{costs}</>;
  return <>
    <Section className="space-y-3">
      {pick}
      <details className="text-dim"><summary className="w-fit hover:text-text">Rules</summary><p className="mt-1.5 leading-relaxed">{Strategies[id].rules}</p></details>
      <div key={id} className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        {Strategies[id].keys.map(k => { const f = fieldOf(id, k); return f.time
          ? <div key={k}><label htmlFor={k} className="mb-1 block text-[12.5px] text-dim">{f.label}</label><input id={k} type="time" min="09:20" max="15:10" step={300} value={now[k] as string} onChange={e => { const v = e.target.value; if (v >= '09:20' && v <= '15:10') changeSetting(id, k, v); }} className={cn('h-9 w-full rounded-xl border bg-raise px-3 outline-none hover:border-dim focus:border-accent', now[k] !== base[k] && 'border-signal')} /></div>
          : <NumberField key={k} label={f.label} value={now[k] as number} min={f.min!} max={f.max!} step={f.step!} whole={f.whole} changed={now[k] !== base[k]} onChange={v => changeSetting(id, k, v)}
            problem={k === 'minWidth' ? v => (v >= +now.maxWidth ? 'Must be below the upper width' : '') : k === 'maxWidth' ? v => (v <= +now.minWidth ? 'Must be above the lower width' : '') : undefined} />; })}
      </div>
      {changed && <Button kind="quiet" className="-ml-3" onClick={() => set(s => ({changes: {...s.changes, [id]: undefined}}))}><RotateCcw size={14} />Back to starting settings</Button>}
      {note}
    </Section>
    <Section className="flex items-center justify-between gap-2"><span>Trades to take</span><Choice small label="Trades to take" value={side} onChange={v => set({side: v})} options={[['both', 'Both'], ['long', 'Longs'], ['short', 'Shorts']]} /></Section>
    <Section>
      <Switch on={trend.on} onChange={on => set({trend: {...trend, on}})}>Trend filter</Switch>
      {trend.on && <><div className="mt-2 grid grid-cols-2 gap-3"><div><span className="mb-1 block text-[12.5px] text-dim">Timeframe</span><Select label="Trend timeframe" className="h-9" value={String(trend.minutes)} onChange={v => set({trend: {...trend, minutes: +v}})} options={Object.entries(TrendFrames)} /></div>
        <NumberField label="SMA length" value={trend.length} min={2} max={200} step={1} whole onChange={v => set({trend: {...trend, length: v}})} /></div>
        <p className="mt-2 text-[12.5px] text-dim">Longs only when the last finished {TrendFrames[trend.minutes]} candle closed above its {trend.length} SMA. Shorts only when it closed below.</p></>}
    </Section>
    <Section>
      <Switch on={rsi.on} onChange={on => set({rsi: {...rsi, on}})}>RSI filter</Switch>
      {rsi.on && <><div className="mt-2 grid grid-cols-3 gap-3"><NumberField label="Length" value={rsi.length} min={2} max={100} step={1} whole onChange={v => set({rsi: {...rsi, length: v}})} />
        <NumberField label="Oversold" value={rsi.low} min={0} max={100} step={1} problem={v => (v >= rsi.high ? 'Too high' : '')} onChange={v => set({rsi: {...rsi, low: v}})} />
        <NumberField label="Overbought" value={rsi.high} min={0} max={100} step={1} problem={v => (v <= rsi.low ? 'Too low' : '')} onChange={v => set({rsi: {...rsi, high: v}})} /></div>
        <p className="mt-2 text-[12.5px] text-dim">Shorts only when RSI is between {rsi.low} and {middle}. Longs only between {middle} and {rsi.high}. Read at the close of the signal candle.</p></>}
    </Section>
    {(side !== 'both' || trend.on || rsi.on) && <Section><Button kind="soft" className="w-full" onClick={() => set({side: 'both', trend: {...trend, on: false}, rsi: {...rsi, on: false}})}><X size={14} />Clear filters</Button></Section>}
    {costs}
    <Section><Button kind="soft" className="w-full" onClick={edit}><Code size={15} />Write your own in Python</Button></Section>
  </>;
}
