import {Command} from 'cmdk';
import {BellRing, ChevronDown, LoaderCircle, RotateCw, Send, Smartphone} from 'lucide-react';
import {Popover as P} from 'radix-ui';
import {useEffect, useMemo, useState} from 'react';
import {toast} from 'sonner';
import {Link} from 'wouter';
import {type AlertEvent, changeAlert, connectTelegram, disconnectTelegram, happened, readAlerts, stateOf, testTelegram, useAlerts} from '@/lib/alerts';
import {findStocks, type StockInfo, stockOf, theList} from '@/lib/data';
import {clock, clockSeconds, dateOf, dayName, plural, price} from '@/lib/format';
import {now, site} from '@/lib/site';
import {useStore} from '@/lib/store';
import {AlertForm, AlertRow, failed} from '@/parts/Alerts';
import {LiveDot} from '@/parts/LivePrice';
import {chartPath} from '@/parts/Search';
import {Badge, Button, Choice} from '@/ui';

export function Alerts() {
  const {state, why, view} = useAlerts(), last = useStore(s => s.last), [info, setInfo] = useState<StockInfo>(() => stockOf(last) ?? theList().stocks[0]), [tab, setTab] = useState<'on' | 'past'>('on');
  useEffect(() => { document.title = 'Alerts, GenOne Charts'; void readAlerts(); }, []);
  if (state === 'off' || !view) return <div className="grid h-full place-content-center justify-items-center gap-3 p-6 text-center" role="status">
    {state === 'starting' ? <LoaderCircle className="animate-spin text-dim" /> : <><h1 className="display text-[22px]">{state === 'off' ? 'Alerts are not set up here yet' : 'Alerts can’t be reached just now'}</h1><p className="max-w-md text-dim">{state === 'off' ? 'This website is not connected to an alerts engine.' : `${why}. It keeps trying.`}</p><Button kind="main" onClick={() => void readAlerts()}>Try again</Button></>}</div>;
  const on = view.alerts.filter(a => stateOf(a) === 'active').sort((a, b) => a.symbol.localeCompare(b.symbol) || b.level - a.level), rest = view.alerts.filter(a => a.status === 'paused' || stateOf(a) === 'ended'), past = [...view.events].reverse();
  return <div className="h-full overflow-y-auto"><div className="mx-auto max-w-[1180px] space-y-4 px-6 pt-6 pb-16 max-md:px-4">
    <header className="pb-2"><h1 className="display text-[34px] max-sm:text-[28px]">Alerts</h1><Working count={on.length} /></header>
    <div className="grid grid-cols-[340px_minmax(0,1fr)] items-start gap-4 max-lg:grid-cols-1">
      <div className="space-y-4">
        <section aria-label="New alert" className="card lit space-y-3 p-5"><h2 className="display text-[18px]">New alert</h2><StockPicker info={info} onPick={setInfo} /><AlertForm key={info.symbol} info={info} /></section>
        <Phone />
      </div>
      <section aria-label="Your alerts" className="card overflow-hidden">
        <div className="p-4"><Choice label="Which alerts" value={tab} onChange={setTab} options={[['on', `Watching (${on.length})`], ['past', `Went off (${past.length})`]]} /></div>
        <div className="border-t">{tab === 'on' ? <>{on.map(a => <AlertRow key={a.id} alert={a} />)}{rest.map(a => <AlertRow key={a.id} alert={a} />)}
          {!on.length && !rest.length && <p className="px-6 py-10 text-center text-dim">No alerts yet. Choose a stock and what to watch, or set one from its chart.</p>}</>
          : past.length ? past.map(e => <Past key={e.id} event={e} />) : <p className="px-6 py-10 text-center text-dim">Alerts that went off are listed here.</p>}</div>
      </section>
    </div>
  </div></div>;
}

/** Whether the engine is watching right now, and from where */
function Working({count}: {count: number}) {
  const {state, view} = useAlerts(), {status, where, checked} = view!.engine, at = checked && Date.parse(checked) / 1000 + 19_800;
  const text = state === 'failed' ? 'The alerts engine can’t be reached just now' : !count ? 'Nothing to watch yet' : status === 'live' ? `Watching ${plural(count, 'alert')}, prices checked at ${at ? clockSeconds(at) : '–'}` : status === 'resting' || status === 'starting' ? `Starting to watch ${plural(count, 'alert')}` : status === 'closed' ? `${plural(count, 'alert')} set. The market is closed` : status === 'off' ? 'Live prices are not set up, so nothing is being watched' : 'New prices are not arriving. It keeps trying';
  const good = state === 'ready' && ['live', 'resting', 'closed', 'starting'].includes(status);
  return <p role="status" className="mt-1.5 text-dim">{count > 0 && (status === 'live' || !good) && <LiveDot on={good} className="mr-2.5" />}{text}{where === 'mac' && <span className="block text-[13px]">Alerts run on this Mac for now. They work only while it is awake and this website is running.</span>}</p>;
}

function Past({event: e}: {event: AlertEvent}) {
  const at = Date.parse(e.at) / 1000 + 19_800, newest = useAlerts(s => s.view!.alerts.some(a => a.id === e.alert && a.status === 'done') && s.view!.events.findLast(x => x.alert === e.alert)?.id === e.id);
  return <div className="flex items-center gap-3 border-t px-5 py-3 first:border-t-0 max-sm:px-3"><Link href={chartPath(e.symbol)} aria-label={`Open the chart of ${e.symbol}`}><Badge symbol={e.symbol} size={36} /></Link>
    <span className="min-w-0 flex-1"><span className="block truncate"><b className="font-semibold">{e.symbol}</b> <span className="tabular-nums">{happened(e)}</span></span><span className="block truncate text-[12.5px] text-dim">{e.late ? 'Found late, after an interruption' : `Price ${price(e.price)}`}{e.note && ` · ${e.note}`}</span></span>
    <span className="shrink-0 text-right text-[12.5px] text-dim tabular-nums"><span className="block text-text">{e.late ? clock(at) : clockSeconds(at)}</span>{dateOf(at) === dateOf(now() / 1000 + 19_800) ? 'Today' : dayName(at)}</span>
    {e.sent && <Smartphone size={15} className="shrink-0 text-dim" aria-label="Sent to the phone" />}
    {newest && <Button kind="soft" onClick={() => void changeAlert(e.alert, {active: true}).then(() => toast.success(`Watching ${e.symbol} again`), failed)}><RotateCw size={14} /><span className="max-sm:sr-only">Set again</span></Button>}</div>;
}

function StockPicker({info, onPick}: {info: StockInfo; onPick: (s: StockInfo) => void}) {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), found = useMemo(() => (open ? findStocks(text).slice(0, 40) : []), [open, text]);
  return <P.Root open={open} onOpenChange={o => { setOpen(o); setText(''); }}>
    <P.Trigger asChild><button type="button" aria-label={`Stock: ${info.symbol}. Click to change`} className="flex h-14 w-full items-center gap-3 rounded-2xl border bg-raise px-3 text-left transition-colors hover:border-dim"><Badge symbol={info.symbol} size={34} /><span className="min-w-0 flex-1"><b className="block truncate leading-tight font-semibold">{info.symbol}</b><span className="block truncate text-[12.5px] text-dim">{info.name}</span></span><ChevronDown size={16} className="text-dim" /></button></P.Trigger>
    <P.Portal><P.Content role="dialog" align="start" sideOffset={6} collisionPadding={8} className="z-50 w-(--radix-popover-trigger-width) overflow-hidden rounded-2xl border bg-card shadow-lift"><Command shouldFilter={false} loop label="Choose a stock">
      <Command.Input autoFocus value={text} onValueChange={setText} placeholder="Company name or code" className="h-12 w-full border-b bg-transparent px-4 outline-none placeholder:text-dim" />
      <Command.List key={text} className="max-h-72 overflow-y-auto p-1.5"><Command.Empty className="px-3 py-4 text-dim">No stock matches “{text}”.</Command.Empty>
        {found.map(s => <Command.Item key={s.symbol} value={s.symbol} onSelect={() => { onPick(s); setOpen(false); setText(''); }} className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 data-[selected=true]:bg-raise"><Badge symbol={s.symbol} size={28} /><span className="min-w-0"><b className="block truncate leading-tight font-semibold">{s.symbol}</b><span className="block truncate text-[12.5px] text-dim">{s.name}</span></span></Command.Item>)}</Command.List>
    </Command></P.Content></P.Portal></P.Root>;
}

/** Connects a phone through Telegram */
function Phone() {
  const {ready, connected, who} = useAlerts(s => s.view!.telegram), [link, setLink] = useState(''), [busy, setBusy] = useState(false);
  // While the link is open, look often whether Start was pressed
  useEffect(() => { if (connected) setLink(''); else if (link) { const t = setInterval(() => void readAlerts(), 2500); return () => clearInterval(t); } }, [connected, link]);
  const run = (p: Promise<unknown>, done?: string) => { setBusy(true); p.then(() => { if (done) toast.success(done); }, failed).finally(() => setBusy(false)); };
  return <section aria-label="Phone" className="card space-y-3 p-5"><h2 className="flex items-center gap-2 font-semibold"><Smartphone size={17} className={connected ? 'text-up' : 'text-dim'} />Messages on your phone</h2>
    {connected ? <><p className="text-dim">Alerts are sent to {who ? `${who}’s` : 'your'} Telegram.</p><div className="flex gap-2"><Button kind="soft" disabled={busy} onClick={() => run(testTelegram(), 'Test sent. Look at your phone')}><Send size={14} />Send a test</Button><Button kind="quiet" disabled={busy} onClick={() => run(disconnectTelegram())}>Disconnect</Button></div></>
      : site.guest ? <p className="text-dim">In the real version, alerts also arrive as Telegram messages, day and night. In this demo they show on this website while it is open.</p>
      : !ready ? <p className="text-dim">Not set up yet, so alerts show only on this website while it is open.</p>
      : link ? <><p className="text-dim">Open the link on this computer or your phone and press <b className="text-text">Start</b> in Telegram. This page notices it by itself. The link works for 10 minutes.</p><a href={link} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full bg-button px-4 font-semibold text-button-ink">Open Telegram</a><p className="text-[12.5px] break-all text-dim select-all">{link}</p></>
      : <><p className="text-dim">Get each alert as a Telegram message, also when this page is closed.</p><Button kind="soft" disabled={busy} onClick={() => run(connectTelegram().then(r => setLink(r.link)))}><BellRing size={15} />Connect Telegram</Button></>}
  </section>;
}
