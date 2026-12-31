// Keeps a chart up to date: candles from the candle API at the start, each minute and after the close, and live prices in between.
import {useEffect, useRef, useState} from 'react';
import type {Stock} from './data';
import {type Candle, dayAfter, extend, type Forming, loadCandles, MarketError, merge, tick, today} from './market';
import {useFeed, useQuote} from './quotes';
import {now as clock} from './site';

export type Live = {state: 'loading' | 'off' | 'failed' | 'ready'; chart: Stock; why: string; retry: () => void};
/** The stock with the newest candles added, once they have arrived. Until then, or without them, the stored ones.
 *  onMove is told when only the last candle changed, which is drawn without setting the whole chart again. */
export function useLive(stock: Stock, onMove: () => void): Live {
  const [got, setGot] = useState<{of: Stock; state: Live['state']; chart: Stock; why: string} | null>(null), [tries, setTries] = useState(0), quote = useQuote(stock.symbol);
  const own = useRef<{take: (price: number, traded: string) => void} | null>(null), move = useRef(onMove);
  move.current = onMove;
  useEffect(() => {
    const stop = new AbortController(), five = new Map<number, Forming>(), first = dayAfter(stock.info.to);
    let daily: Candle[] = [], chart = stock, ready = false, asked = 0, busy = false;
    const build = () => { chart = extend(stock, [...five.values()], daily); setGot({of: stock, state: 'ready', chart, why: ''}); };
    /** Puts changes on the chart, starting at a candle's time */
    const show = (from: number | null) => {
      const last = chart.bars[chart.bars.length - 1], c = from !== null && five.get(from);
      if (!c) return;
      if (from !== last[0] || Math.max(...five.keys()) !== from) return build();
      last[1] = c.open; last[2] = c.high; last[3] = c.low; last[4] = c.close; last[5] = c.volume ?? 0;
      move.current();
    };
    const ask = async (from: string) => {
      busy = true;
      try {
        const to = dayAfter(today()), [a, b] = await Promise.all([loadCandles(stock.symbol, '5m', from, to, stop.signal), loadCandles(stock.symbol, '1d', from, to, stop.signal)]);
        if (stop.signal.aborted) return;
        asked = Date.now();
        const from5 = merge(five, a), news = b.filter(c => c.complete && !daily.some(d => d.session_date === c.session_date && d.close === c.close));
        if (news.length) daily = [...daily.filter(d => !news.some(c => c.session_date === d.session_date)), ...news];
        if (!ready || news.length) { ready = true; build(); } else show(from5);
      } finally { busy = false; }
    };
    /** Nothing more will change until the next session: no candles today, or today's are final. In market hours there may still be candles without live prices */
    const settled = () => { const t = new Date(clock() + 19_800_000), m = t.getUTCHours() * 60 + t.getUTCMinutes(); if (m >= 555 && m < 935 && t.getUTCDay() % 6) return false; const now = [...five.values()].filter(c => c.session_date === today()); return now.every(c => c.complete) && (!now.length || daily.some(d => d.session_date === today())); };
    const again = () => {
      const {status} = useFeed.getState();
      if (!ready || busy || document.visibilityState !== 'visible' || status === 'off' || status === 'waiting' || (status === 'closed' && settled())) return;
      // Usually today only. After a night with the page open, also the day that was not final yet
      const open = [...five.values()].filter(c => !c.complete).map(c => c.session_date).sort()[0];
      ask(open && open < today() ? open : today()).catch(() => { /* the candles stay as they are, and the next minute tries again */ });
    };
    setGot(null);
    own.current = {take: (price, traded) => { if (ready) show(tick(five, price, traded)); }};
    ask(first).then(() => { const q = useFeed.getState().quotes[stock.symbol]; if (q && !q.stale) own.current?.take(q.price, q.traded); }, (e: Error) => {
      if (stop.signal.aborted) return;
      const why = e instanceof MarketError ? e.message : 'The website could not be reached';
      setGot({of: stock, state: why === 'not-set-up' ? 'off' : 'failed', chart: stock, why: why === 'token-refused' ? 'The market data server refused the token' : why});
    });
    // A few seconds after each minute, when the API has that minute. After the close, every five minutes until the final candles are there.
    let timer: ReturnType<typeof setTimeout>;
    const plan = () => { timer = setTimeout(() => { if (useFeed.getState().status !== 'closed' || Date.now() - asked > 290_000) again(); plan(); }, 60_000 - (clock() - 5000) % 60_000); };
    plan();
    const back = () => { if (Date.now() - asked > 60_000) again(); }, closed = useFeed.subscribe((now, old) => { if (now.closings !== old.closings) again(); });
    document.addEventListener('visibilitychange', back);
    return () => { stop.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', back); closed(); own.current = null; };
  }, [stock, tries]);
  useEffect(() => { if (quote && !quote.stale) own.current?.take(quote.price, quote.traded); }, [quote]);
  const now = got?.of === stock ? got : {state: 'loading' as const, chart: stock, why: ''};
  return {...now, retry: () => setTries(n => n + 1)};
}
