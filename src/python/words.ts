// The commands a strategy can use, for the help beside the editor and for what it suggests while typing.
import {studyOf, type StudyId, StudyIds} from '@/engine/indicators';
import {lineNames} from './host';

type Word = [name: string, what: string];
export const Groups: {title: string; words: Word[]}[] = [
  {title: 'Your two functions', words: [['on_candle(c, day)', 'Asked at the close of every 5-minute candle. Decide here'], ['on_day(day)', 'Asked before each day. Return False to leave the day out. You can leave this function out']]},
  {title: 'Orders', words: [['buy(stop=…, target=…)', 'Buys at the next candle’s open'], ['buy(limit=…, stop=…, target=…)', 'Waits until the price comes to the limit'], ['buy(above=…, max_price=…)', 'Buys inside a candle, as soon as the price goes above the first. Not if it is already at max_price or more'], ['short(…)', 'The same, for a short, with below and min_price'], ['stop_percent=1, target_percent=2', 'Stop and target as % from the real entry price'], ['target_part=50', 'Closes only 50% at the target. The rest stays, with its stop'], ['cancel()', 'Takes back an order that is still waiting'], ['exit_trade()', 'Out at the next candle’s open']]},
  {title: 'Read by the site', words: [['MAX_TRADES = 2', 'Most trades a day'], ['LAST_ENTRY = "12:20"', 'No entry from this time on'], ['EXIT_AT = "15:10"', 'Out at this time at the latest']]},
  {title: 'The candle, c', words: [['c.open  c.high  c.low  c.close', 'Its prices'], ['c.volume', 'Shares traded'], ['c.time', 'When it started, such as "09:15"'], ['c.number', '0 for the first candle of the day'], ['c.before', 'The close before it, or the day’s open'], ['c.crosses_above(level)', 'It closed above, and the close before had not'], ['c.crosses_below(level)', 'The same, downwards'], ['c.green  c.red', 'Closed above or below its open']]},
  {title: 'The day', words: [['day.top  day.pivot  day.bottom', 'Today’s CPR'], ['day.width', 'CPR width in %'], ['day.date  day.open', 'Such as "2026-01-05", and the first price'], ['day.yesterday.high', 'Also open, low, close and volume. None on a stock’s first day'], ['day.previous[1].high', 'The day before yesterday. [0] is yesterday, up to 20 days back'], ['day.candles', 'Today’s candles so far. day.candles[-2] is the one before this'], ['day.trades', 'Trades finished today'], ['day.anything = …', 'Keep something of your own until the day ends']]},
  {title: 'An open trade', words: [['day.trade', 'The open trade, or None'], ['day.trade.side', '"long" or "short"'], ['day.trade.entry', 'The entry price'], ['day.trade.stop = …', 'Move the stop. The target works the same way'], ['day.order', 'The waiting order, or None']]},
];
const settingsOf = (id: StudyId) => studyOf(id).inputs.map(i => `${i.key}=${typeof i.value === 'string' ? `"${i.value}"` : i.value}`).join(', ');
export const Indicators = StudyIds.map(id => ({id, call: `${id}(${settingsOf(id)})`, name: studyOf(id).name, lines: studyOf(id).lines.length > 1 ? lineNames(id) : []}));

export interface Hint { label: string; type: string; detail?: string; apply?: string }
const field = (label: string, detail = ''): Hint => ({label, type: 'property', detail});
export const Hints: Record<string, Hint[]> = {
  c: ['open', 'high', 'low', 'close', 'volume', 'time', 'number', 'before', 'green', 'red'].map(x => field(x)).concat([{label: 'crosses_above', type: 'method', apply: 'crosses_above('}, {label: 'crosses_below', type: 'method', apply: 'crosses_below('}]),
  day: [field('top', 'CPR'), field('pivot', 'CPR'), field('bottom', 'CPR'), field('width', 'CPR width in %'), field('date'), field('open'), field('yesterday'), field('previous', 'the last 20 days, newest first'), field('candles', 'so far'), field('trade', 'open trade or None'), field('order', 'waiting order or None'), field('trades', 'finished today')],
  'day.trade': [field('side', '"long" or "short"'), field('entry'), field('stop'), field('target'), field('entry_time')],
  'day.order': [field('side'), field('limit'), field('stop'), field('target')],
  'day.yesterday': ['open', 'high', 'low', 'close', 'volume'].map(x => field(x)),
  '': [{label: 'buy', type: 'function', detail: '(above=, limit=, stop=, target=)', apply: 'buy('}, {label: 'short', type: 'function', detail: '(below=, limit=, stop=, target=)', apply: 'short('}, {label: 'cancel', type: 'function', apply: 'cancel()'}, {label: 'exit_trade', type: 'function', apply: 'exit_trade()'},
    ...['MAX_TRADES', 'LAST_ENTRY', 'EXIT_AT'].map(label => ({label, type: 'constant'})), ...Indicators.map(i => ({label: i.id, type: 'function', detail: i.name, apply: `${i.id}(`}))],
};
