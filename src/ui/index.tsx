// Small building blocks, on top of Radix for keyboard and screen reader behaviour
import {clsx, type ClassValue} from 'clsx';
import {Check, ChevronDown} from 'lucide-react';
import {motion} from 'motion/react';
import {Popover as P, Select as S, Switch as W, ToggleGroup as G, Tooltip as T} from 'radix-ui';
import {type ComponentProps, type ReactNode, useEffect, useId, useRef, useState, Fragment} from 'react';
import {twMerge} from 'tailwind-merge';
import logos from '@/lib/logos.json';

export const cn = (...x: ClassValue[]) => twMerge(clsx(x));

const kinds = {
  plain: 'text-text hover:bg-hover', quiet: 'text-dim hover:bg-hover hover:text-text', main: 'bg-button text-button-ink font-semibold hover:opacity-90', soft: 'bg-raise border hover:bg-hover',
};
export function Button({kind = 'plain', on, className, ...p}: ComponentProps<'button'> & {kind?: keyof typeof kinds; on?: boolean}) {
  return <button type="button" aria-pressed={on} {...p} className={cn('inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 font-medium whitespace-nowrap transition-colors disabled:opacity-40 disabled:pointer-events-none', kinds[kind], on && 'bg-hover text-text', className)} />;
}
export function Tip({text, children}: {text: string; children: ReactNode}) {
  return <T.Root><T.Trigger asChild>{children}</T.Trigger><T.Portal><T.Content sideOffset={6} collisionPadding={8} className="z-50 max-w-64 rounded-lg bg-text px-2.5 py-1.5 text-[12.5px] text-ground shadow-lift">{text}</T.Content></T.Portal></T.Root>;
}
export const TipProvider = T.Provider;

export function Popover({trigger, children, className, align = 'start'}: {trigger: ReactNode; children: ReactNode; className?: string; align?: 'start' | 'end'}) {
  return <P.Root><P.Trigger asChild>{trigger}</P.Trigger><P.Portal><P.Content align={align} sideOffset={6} collisionPadding={8} className={cn('z-40 rounded-2xl border bg-card p-1.5 shadow-lift', className)}>{children}</P.Content></P.Portal></P.Root>;
}
export function Select<V extends string>({value, onChange, options, label, className}: {value: V; onChange: (v: V) => void; /** With a third word, a title above that one */ options: [V, string, string?][]; label: string; className?: string}) {
  return <S.Root value={value} onValueChange={v => onChange(v as V)}>
    <S.Trigger aria-label={label} className={cn('flex h-9 w-full items-center justify-between gap-2 rounded-xl border bg-raise px-3 text-left transition-colors hover:border-dim', className)}><S.Value /><S.Icon><ChevronDown size={15} className="text-dim" /></S.Icon></S.Trigger>
    <S.Portal><S.Content position="popper" sideOffset={4} className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) rounded-2xl border bg-card p-1.5 shadow-lift"><S.Viewport>
      {options.map(([v, name, title]) => <Fragment key={v}>{title && <div className="px-2.5 pt-2 pb-1 text-[12.5px] text-dim">{title}</div>}<S.Item value={v} className="flex h-8 cursor-pointer items-center justify-between gap-6 rounded-xl px-2.5 outline-none data-highlighted:bg-hover"><S.ItemText>{name}</S.ItemText><S.ItemIndicator><Check size={15} className="text-accent" /></S.ItemIndicator></S.Item></Fragment>)}
    </S.Viewport></S.Content></S.Portal>
  </S.Root>;
}
export function Switch({on, onChange, children}: {on: boolean; onChange: (v: boolean) => void; children: ReactNode}) {
  const id = useId();
  return <div className="flex min-h-8 items-center justify-between gap-3"><label htmlFor={id} className="flex-1 cursor-pointer">{children}</label>
    <W.Root id={id} checked={on} onCheckedChange={onChange} className="h-[22px] w-[38px] shrink-0 rounded-full bg-hover transition-colors data-[state=checked]:bg-accent"><W.Thumb className="block size-4 translate-x-[3px] rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[19px]" /></W.Root></div>;
}
/** A row of choices where exactly one is on. The highlight slides to the new one. */
export function Choice<V extends string | number>({value, onChange, options, label, className, small}: {value: V; onChange: (v: V) => void; options: readonly (readonly [V, ReactNode])[]; label: string; className?: string; small?: boolean}) {
  const id = useId();
  return <G.Root type="single" value={String(value)} aria-label={label} onValueChange={v => { const o = options.find(x => String(x[0]) === v); if (o) onChange(o[0]); }} className={cn('flex w-fit shrink-0 rounded-full bg-raise p-[3px]', className)}>
    {options.map(([v, name]) => <G.Item key={v} value={String(v)} className={cn('relative isolate rounded-full font-medium whitespace-nowrap text-dim transition-colors hover:text-text data-[state=on]:text-text', small ? 'h-7 px-2.5 text-[13px]' : 'h-8 px-3.5')}>
      {v === value && <motion.span layoutId={id} transition={{type: 'spring', duration: 0.35, bounce: 0.12}} className="absolute inset-0 -z-10 rounded-full bg-hover shadow-[inset_0_1px_0_var(--sheen)] [[data-theme=light]_&]:bg-card [[data-theme=light]_&]:shadow-[0_1px_4px_rgb(30_50_90/.18)]" />}{name}</G.Item>)}
  </G.Root>;
}
/** A number that is used as soon as it is valid. An invalid one is marked and the last valid one stays in use. */
export function NumberField({label, value, onChange, min, max, step, whole, problem, changed, hideLabel, className}: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; whole?: boolean; problem?: (v: number) => string; changed?: boolean; hideLabel?: boolean; className?: string}) {
  const [text, setText] = useState(String(value)), [bad, setBad] = useState(''), timer = useRef(0), id = useId();
  useEffect(() => { setText(t => (t !== '' && +t === value ? t : String(value))); setBad(''); }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const check = (s: string) => { const v = Number(s); return s.trim() === '' || !Number.isFinite(v) || v < min || v > max ? `Use ${min} to ${max}` : whole && !Number.isInteger(v) ? 'Use a whole number' : problem?.(v) ?? ''; };
  return <div className={className}>
    <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1 block text-[12.5px] text-dim'}>{label}</label>
    <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={text} aria-invalid={!!bad} aria-describedby={bad ? id + 'e' : undefined}
      onChange={e => { const s = e.target.value, why = check(s); setText(s); setBad(why); clearTimeout(timer.current); if (!why) timer.current = window.setTimeout(() => onChange(+s), 140); }}
      onBlur={() => { if (bad) { setText(String(value)); setBad(''); } }}
      className={cn('h-9 w-full rounded-xl border bg-raise px-3 outline-none transition-colors hover:border-dim focus:border-accent', changed && 'border-signal', bad && 'border-down focus:border-down')} />
    {bad && <p id={id + 'e'} role="alert" className="mt-1 text-[12px] text-down">{bad}</p>}
  </div>;
}
export function Star({on, className}: {on: boolean; className?: string}) {
  return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden className={cn(on ? 'fill-signal text-signal' : 'fill-none text-dim', className)} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="m12 3.2 2.7 5.6 6.1.8-4.5 4.2 1.2 6.1L12 16.9l-5.5 3 1.2-6.1L3.2 9.600l6.1-.8z" /></svg>;
}

const Hues = ['#3b6ff0', '#c2410c', '#0f8a6c', '#a3389f', '#b3263e', '#5b54d6', '#0b7fa3', '#8a6100', '#4b7a1d', '#9a4a2a'];
/** The company's logo, or its first letter on a colour of its own when there is no logo. See scripts/make_logos.py. */
export function Badge({symbol, size = 32}: {symbol: string; size?: number}) {
  const file = (logos as Record<string, string>)[symbol], [broken, setBroken] = useState('');
  if (file && broken !== file) return <img src={`/logos/${file}.webp`} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(file)} className="shrink-0 rounded-full bg-raise object-cover ring-1 ring-line" style={{width: size, height: size}} />;
  let n = 7;
  for (const c of symbol) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-semibold text-white" style={{width: size, height: size, fontSize: size * 0.44, background: `linear-gradient(145deg, color-mix(in oklab, ${Hues[n % Hues.length]}, white 16%), ${Hues[n % Hues.length]} 60%)`}}>{symbol[0]}</span>;
}
/** A small line of prices, with a soft fill under it */
export function Spark({values, color, width = 96, height = 28, fill}: {values: number[]; color: string; width?: number; height?: number; fill?: boolean}) {
  const id = useId(), lo = Math.min(...values), hi = Math.max(...values), at = values.map((v, i) => `${(i / Math.max(1, values.length - 1) * (width - 2) + 1).toFixed(1)},${(height - 3 - (hi > lo ? (v - lo) / (hi - lo) : 0.5) * (height - 6)).toFixed(1)}`).join(' ');
  return <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} preserveAspectRatio="none" aria-hidden className={cn('block', fill && 'h-auto w-full')} style={fill ? {height} : undefined}>
    {fill && <><defs><linearGradient id={id} x2="0" y2="1"><stop stopColor={color} stopOpacity=".32" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs><polygon points={`1,${height} ${at} ${width - 1},${height}`} fill={`url(#${id})`} /></>}
    <polyline fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" points={at} /></svg>;
}
