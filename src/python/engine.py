"""Runs a strategy written in Python on one stock's 5-minute candles. src/python/worker.ts loads it inside the browser.

The strategy only decides. This file fills its orders and closes its trades by the same rules as walk() in src/engine/rules.js:
inside a candle the price goes from the open to the nearer end first, then to the other end, then to the close. An order is filled at its
price, or at the open when the candle opens beyond it. The strategy is asked at the close of each candle and never sees a later one."""
import json, math, traceback
from collections import namedtuple

FILE = "your code"
NAN = math.nan


class Stopped(Exception):
    """A mistake in how the strategy uses the site's own commands. The text is shown as it is."""


class Missing(Stopped, AttributeError):
    pass


class Candle:
    __slots__ = ("time", "open", "high", "low", "close", "volume", "before", "number")

    def __init__(self, time, open, high, low, close, volume, before, number):
        self.time, self.open, self.high, self.low = time, open, high, low
        self.close, self.volume, self.before, self.number = close, volume, before, number

    def crosses_above(self, level):
        """This candle closed above the level, and the close before it had not"""
        return self.close > level and self.before <= level

    def crosses_below(self, level):
        return self.close < level and self.before >= level

    @property
    def green(self): return self.close > self.open

    @property
    def red(self): return self.close < self.open

    def __repr__(self): return f"Candle({self.time} open={self.open} high={self.high} low={self.low} close={self.close} volume={self.volume:.0f})"


class Day:
    """One session. The strategy may keep anything of its own on it, such as day.waiting. The next day starts empty."""
    def __init__(self, date, bottom, pivot, top, width, open, previous):
        self.date, self.bottom, self.pivot, self.top, self.width = date, bottom, pivot, top, width
        self.open, self.previous = open, previous        # previous[0] is yesterday, previous[1] the day before
        self.yesterday = previous[0] if previous else None
        self.candles, self.trade, self.order, self.trades = [], None, None, 0

    def __getattr__(self, name):
        if name.startswith("__"): raise AttributeError(name)
        raise Missing(f"day has no '{name}'. If it is your own, set it first in on_day(day)")

    def __repr__(self): return f"Day({self.date} top={self.top} pivot={self.pivot} bottom={self.bottom} width={self.width})"


class Order:
    """limit waits for a better price, trigger for the price to go beyond it. With neither it is filled at the next open"""
    __slots__ = ("dir", "limit", "trigger", "worst", "stop", "target", "stop_percent", "target_percent", "part", "sig", "time")

    def __init__(self, dir, limit, trigger, worst, stop, target, stop_percent, target_percent, part, sig, time):
        self.dir, self.limit, self.trigger, self.worst, self.stop, self.target = dir, limit, trigger, worst, stop, target
        self.stop_percent, self.target_percent, self.part, self.sig, self.time = stop_percent, target_percent, part, sig, time

    side = property(lambda self: "long" if self.dir > 0 else "short")

    def __repr__(self): return f"Order({self.side} limit={self.limit} {'above' if self.dir > 0 else 'below'}={self.trigger} stop={self.stop} target={self.target})"


class Trade:
    __slots__ = ("dir", "entry", "stop", "target", "sig", "time", "entry_time", "_tick", "first_stop", "first_target", "part", "taken")

    def __init__(self, order, entry, at, tick):
        self._tick = tick
        self.dir, self.entry, self.sig, self.time, self.entry_time = order.dir, entry, order.sig, order.time, at
        self.stop, self.target = order.stop, order.target
        if order.stop_percent is not None: self.stop = self.away(-order.stop_percent)
        if order.target_percent is not None: self.target = self.away(order.target_percent)
        self.first_stop, self.first_target = self.stop, self.target
        self.part, self.taken = order.part, None        # taken: (% of the shares, time, price) once a part has left at the target

    def away(self, percent):
        """A price this % from the entry, at least one price step"""
        price = tidy(self.entry * (1 + self.dir * percent / 100), self._tick)
        side = self.dir if percent > 0 else -self.dir
        return price if (price - self.entry) * side > 0 else tidy(self.entry + side * self._tick, self._tick)

    side = property(lambda self: "long" if self.dir > 0 else "short")

    def __repr__(self): return f"Trade({self.side} entry={self.entry} stop={self.stop} target={self.target})"


Yesterday = namedtuple("Yesterday", "open high low close volume")


def number(value, what):
    if value is None: return None
    if isinstance(value, bool) or not isinstance(value, (int, float)): raise Stopped(f"The {what} must be a number, not {value!r}")
    if not math.isfinite(value): return NAN
    return float(value)


def tidy(x, tick):
    return round(round(x / tick) * tick, 4)


def hhmm(value, what):
    if value is None: return None
    ok = isinstance(value, str) and len(value) == 5 and value[2] == ":" and value[:2].isdigit() and value[3:].isdigit()
    if not ok: raise Stopped(f'{what} must be a time such as "12:20", not {value!r}')
    return int(value[:2]) * 60 + int(value[3:])


def on_path(order, pos, t, o, h, l, c, tick):
    """The same as walk() in rules.js, which has no triggers and no parts. Returns (order, pos, exit price, reason)."""
    price = None
    for nxt in ((o, h, l, c) if h - o < o - l else (o, l, h, c)):
        gap = price is None
        start = nxt if gap else price
        if order is not None and ((nxt - order.limit) * order.dir <= 0 if order.trigger is None else (nxt - order.trigger) * order.dir > 0):
            fill = nxt if gap else order.limit if order.trigger is None else order.trigger
            pos = Trade(order, fill, t, tick)
            order, start = None, fill
        if pos is not None:
            d, stop, target = pos.dir, pos.stop, pos.target
            if stop is not None and (nxt - stop) * d <= 0: return order, pos, (start if (start - stop) * d <= 0 else stop), "Stop"
            if target is not None and (nxt - target) * d >= 0:
                out = start if (start - target) * d >= 0 else target
                if pos.part is None or pos.taken is not None: return order, pos, out, "Target"
                pos.taken, pos.target = (pos.part, t, out), None      # the rest stays, with its stop
        price = nxt
    return order, pos, None, None


class Run:
    """One stock. study(name, params) gives the values of one of the chart's indicators, a list for each of its lines."""
    def __init__(self, code, columns, days, tick, studies, study, say):
        self.T, self.O, self.H, self.L, self.C, self.V = columns
        self.days, self.tick, self.studies, self.study, self.kept = days, tick, studies, study, {}
        self.at, self.day, self.bar_time, self.signals, self.trades, self.status = 0, None, 0, [], [], []
        self.asked = False              # the strategy asked to leave the trade
        self.open_for_orders = False
        self.ns = ns = {"__name__": "strategy", "print": say, "buy": self.buy, "short": self.short, "cancel": self.cancel, "exit_trade": self.exit_trade, "indicator": self.indicator}
        for name in studies: ns[name] = self.shortcut(name)
        exec(code, ns)
        self.on_candle, self.on_day = ns.get("on_candle"), ns.get("on_day")
        if not callable(self.on_candle): raise Stopped("The code needs a function called on_candle(c, day). It is asked at the close of each candle")
        most = ns.get("MAX_TRADES")
        if most is not None and (isinstance(most, bool) or not isinstance(most, int) or most < 1): raise Stopped("MAX_TRADES must be a whole number from 1")
        self.most = most or 1_000_000
        last, out = ns.get("LAST_ENTRY"), ns.get("EXIT_AT", "15:10")
        self.last = hhmm(last, "LAST_ENTRY") if last is not None else 1440
        self.last_text = last
        self.out = hhmm(out, "EXIT_AT")
        if self.out is None or not 555 < self.out <= 925: raise Stopped('EXIT_AT must be from "09:20" to "15:25"')

    # ───── What the strategy can call ─────
    def order(self, dir, limit, trigger, worst, stop, target, stop_percent, target_percent, target_part):
        day = self.day
        if day is None: raise Stopped("buy() and short() belong inside on_candle(c, day)")
        up, limit, stop, target = dir > 0, number(limit, "limit"), number(stop, "stop"), number(target, "target")
        if limit != limit or stop != stop or target != target: return False   # an indicator without a value yet
        if trigger is not None or worst is not None or stop_percent is not None or target_percent is not None or target_part is not None:
            beyond, far = ("above", "max_price") if up else ("below", "min_price")
            trigger, worst = number(trigger, beyond), number(worst, far)
            stop_percent, target_percent, target_part = number(stop_percent, "stop_percent"), number(target_percent, "target_percent"), number(target_part, "target_part")
            if any(x != x for x in (trigger, worst, stop_percent, target_percent, target_part)): return False
            if limit is not None and (trigger is not None or worst is not None): raise Stopped(f"Use either limit, or {beyond} and {far}")
            if stop is not None and stop_percent is not None: raise Stopped("Use either stop or stop_percent")
            if target is not None and target_percent is not None: raise Stopped("Use either target or target_percent")
            for x, what in (stop_percent, "stop_percent"), (target_percent, "target_percent"), (target_part, "target_part"):
                if x is not None and not 0 < x < 100: raise Stopped(f"{what} must be more than 0 and less than 100, not {x:g}")
            if target_part is not None and target is None and target_percent is None: raise Stopped("target_part needs a target or target_percent")
        if day.trade is not None: return self.note("Skipped, already in a trade")
        if day.trades >= self.most: return self.note("Skipped, daily trade limit reached")
        if not self.open_for_orders: return self.note(f"Skipped, after {self.last_text}" if self.last_text else "Skipped, too late in the day")
        tick = self.tick
        if trigger is not None and worst is not None and (trigger - worst) * dir >= 0: return self.note("Skipped, the price is already too far")
        entry = limit if trigger is None else trigger
        if entry is not None:                          # before rounding: on a very cheap share both can round to one price
            if stop is not None and (entry - stop) * dir <= 0: raise Stopped(f"The stop of a {'long' if dir > 0 else 'short'} must be {'below' if dir > 0 else 'above'} its entry. Entry {entry:g}, stop {stop:g}")
            if target is not None and (target - entry) * dir <= 0: raise Stopped(f"The target of a {'long' if dir > 0 else 'short'} must be {'above' if dir > 0 else 'below'} its entry. Entry {entry:g}, target {target:g}")
        limit, trigger, stop, target = (None if x is None else tidy(x, tick) for x in (limit, trigger, stop, target))
        if day.order is not None: self.signals[day.order.sig][1] = "Replaced by a newer order"
        self.note("")
        day.order = Order(dir, limit, trigger, worst, stop, target, stop_percent, target_percent, target_part, len(self.signals) - 1, self.bar_time)
        return True

    def note(self, text):
        s = self.signals
        if s and s[-1][0] == self.bar_time and (self.day.order is None or self.day.order.sig != len(s) - 1): s[-1][1] = text
        else: s.append([self.bar_time, text])
        return False

    def buy(self, limit=None, *, above=None, max_price=None, stop=None, target=None, stop_percent=None, target_percent=None, target_part=None):
        """With neither limit nor above it buys at the next candle's open"""
        return self.order(1, limit, above, max_price, stop, target, stop_percent, target_percent, target_part)

    def short(self, limit=None, *, below=None, min_price=None, stop=None, target=None, stop_percent=None, target_percent=None, target_part=None):
        return self.order(-1, limit, below, min_price, stop, target, stop_percent, target_percent, target_part)

    def cancel(self):
        day = self.day
        if day is not None and day.order is not None:
            self.signals[day.order.sig][1] = "Cancelled by the code"
            day.order = None

    def exit_trade(self):
        """Leaves the trade at the next candle's open"""
        if self.day is not None and self.day.trade is not None: self.asked = True

    def shortcut(self, name):
        def study(*lengths, ago=0, **settings): return self.value(name, lengths, ago, settings)
        study.__name__ = name
        return study

    def indicator(self, name, *lengths, ago=0, **settings):
        if name not in self.studies: raise Stopped(f"There is no indicator called {name!r}. There are: {', '.join(self.studies)}")
        return self.value(name, lengths, ago, settings)

    def value(self, name, lengths, ago, settings):
        key = (name, lengths, *settings.items()) if settings else (name, lengths)
        kept = self.kept.get(key)
        if kept is None: kept = self.kept[key] = self.load(name, lengths, settings)
        kind, lines = kept
        if type(ago) is not int or ago < 0: raise Stopped("ago must be a whole number from 0. Later candles can't be read")
        i = self.at - ago
        if i < 0: return NAN if kind is None else kind(*(NAN for _ in lines))
        return lines[0][i] if kind is None else kind(*[x[i] for x in lines])

    def load(self, name, lengths, settings):
        about = self.studies[name]
        params = dict(settings)
        numbers = [k for k, v in about["inputs"].items() if not isinstance(v["value"], str)]
        if len(lengths) > len(numbers): raise Stopped(f"{name}() has these settings: {', '.join(about['inputs']) or 'none'}")
        for k, v in zip(numbers, lengths):
            if k in params: raise Stopped(f"{name}() was given {k} twice")
            params[k] = v
        for k, v in params.items():
            rule = about["inputs"].get(k)
            if rule is None: raise Stopped(f"{name}() has no setting {k!r}. It has: {', '.join(about['inputs']) or 'none'}")
            if isinstance(rule["value"], str):
                if v not in rule["options"]: raise Stopped(f"{k} of {name}() can be {', '.join(rule['options'])}, not {v!r}")
            elif isinstance(v, bool) or not isinstance(v, (int, float)) or not rule["min"] <= v <= rule["max"] or (rule["whole"] and v != int(v)):
                raise Stopped(f"{k} of {name}() must be {'a whole number' if rule['whole'] else 'a number'} from {rule['min']} to {rule['max']}, not {v!r}")
        lines = self.study(name, params)
        return (None if len(lines) == 1 else namedtuple(name, about["lines"])), lines

    # ───── Going through the days ─────
    def go(self):
        previous, kept = [], self.status      # the finished days, the newest first
        for date, bottom, pivot, top, width, base, a, b in self.days:
            if base.startswith("Price jump"): previous = []      # a split or the like: the prices before it can't be compared
            yesterday = previous[0] if previous else None
            if yesterday is not None and pivot is not None:      # the exchange's official close, which the CPR is made from
                close = round(3 * pivot - yesterday.high - yesterday.low, 2)
                if abs(close / yesterday.close - 1) < 0.03: previous[0] = yesterday._replace(close=close)
            if base == "Open":
                self.at = a - 1 if a else 0      # before the open, only yesterday's values are known
                day = self.day = Day(date, bottom, pivot, top, width, self.O[a], previous[:])
                self.open_for_orders, self.asked, self.bar_time = False, False, self.T[a]
                if self.on_day is not None:
                    self.day = None              # no orders before the first candle
                    trade_it = self.on_day(day)
                    self.day = day
                else: trade_it = True
                if trade_it is False: kept.append("Left out by the code")
                else:
                    kept.append("Eligible")
                    self.session(day, a, b)
            else: kept.append(base)
            H, L = self.H, self.L
            previous = [Yesterday(self.O[a], max(H[a:b]), min(L[a:b]), self.C[b - 1], sum(self.V[a:b])), *previous[:19]]
        return self

    def finish(self, day, price, t, reason):
        p = day.trade
        self.trades.append((day.date, p.dir, p.time, p.entry_time, p.entry, p.first_stop, p.first_target, t, price, reason, p.taken))
        self.signals[p.sig][1] = reason
        day.trade = None
        day.trades += 1

    def session(self, day, a, b):
        T, O, H, L, C, V, tick = self.T, self.O, self.H, self.L, self.C, self.V, self.tick
        on_candle, candles, times, signals = self.on_candle, day.candles, Times, self.signals
        before, last, out, n = O[a], self.last, self.out, 0
        for i in range(a, b):
            t, o, h, l, c = T[i], O[i], H[i], L[i], C[i]
            minute = t % 86400 // 60
            if minute >= out:
                if day.trade is not None: self.finish(day, o, t, "Square-off")
                if day.order is not None: signals[day.order.sig][1], day.order = "Not filled", None
                return
            late = minute >= last
            order, pos = day.order, day.trade
            if order is not None and late:
                signals[order.sig][1] = f"Cancelled at {self.last_text}, not filled"
                order = day.order = None
            if self.asked:
                self.asked = False
                if pos is not None: self.finish(day, o, t, "Exit by the code"); pos = None
            # Filled at this open: a market order, or one whose price was jumped over
            if order is not None and order.limit is None and (order.trigger is None or (o - order.trigger) * order.dir > 0):
                d, beyond = order.dir, None
                if order.stop is not None and (o - order.stop) * d <= 0: beyond = "stop"
                elif order.target is not None and (order.target - o) * d <= 0: beyond = "target"
                if order.worst is not None and (o - order.worst) * d >= 0: signals[order.sig][1] = "Skipped, opened too far away"
                elif beyond: signals[order.sig][1] = f"Skipped, opened beyond the {beyond}"
                else: pos = day.trade = Trade(order, o, t, tick)
                order = day.order = None
            # Most candles reach neither the order nor the trade's prices, and then there is nothing to work out
            if (order is not None and ((l <= order.limit if order.dir > 0 else h >= order.limit) if order.trigger is None else (h > order.trigger if order.dir > 0 else l < order.trigger))) or (pos is not None and (
                    (pos.stop is not None and (l <= pos.stop if pos.dir > 0 else h >= pos.stop)) or (pos.target is not None and (h >= pos.target if pos.dir > 0 else l <= pos.target)))):
                order, pos, price, reason = on_path(order, pos, t, o, h, l, c, tick)
                day.order, day.trade = order, pos
                if reason is not None: self.finish(day, price, t, reason)
            candle = Candle(times[minute], o, h, l, c, V[i], before, n)
            candles.append(candle)
            self.at, self.bar_time, self.open_for_orders = i, t, not late
            before = c
            n += 1
            on_candle(candle, day)
            pos = day.trade
            if pos is not None: self.check(pos)
        if day.trade is not None: self.finish(day, C[b - 1], T[b - 1], "Square-off")
        if day.order is not None: signals[day.order.sig][1], day.order = "Not filled", None

    def check(self, pos):
        """The code may move the stop and the target of its trade"""
        if pos.stop is not pos.first_stop and pos.stop is not None: pos.stop = tidy(self.moved(pos.stop, "stop"), self.tick)
        if pos.target is not pos.first_target and pos.target is not None: pos.target = tidy(self.moved(pos.target, "target"), self.tick)

    def moved(self, value, what):
        value = number(value, what)
        if value != value: raise Stopped(f"The {what} was moved to an indicator that has no value yet")
        return value


Times = {m: f"{m // 60:02d}:{m % 60:02d}" for m in range(1440)}


# ───── Between the page and the strategy ─────
class Output:
    """What print() writes, cut off before it can fill the memory"""
    def __init__(self, most=20_000): self.parts, self.left = [], most

    def say(self, *values, sep=" ", end="\n", file=None, flush=False):
        if self.left <= 0: return
        text = (" " if sep is None else sep).join(map(str, values)) + ("\n" if end is None else end)
        if len(text) >= self.left: text = text[:self.left] + "\n… more was printed than fits here\n"; self.left = 0
        else: self.left -= len(text)
        self.parts.append(text)


def explain(e, source):
    """The mistake in words, and the line of the strategy it is on"""
    if isinstance(e, SyntaxError) and e.filename == FILE:
        return {"text": f"{type(e).__name__}: {e.msg}", "line": e.lineno, "column": e.offset}
    line = None
    for frame in traceback.extract_tb(e.__traceback__):
        if frame.filename == FILE: line = frame.lineno
    return {"text": str(e) if isinstance(e, Stopped) else f"{type(e).__name__}: {e}", "line": line, "column": None}


compiled = (None, None)


def run(source, columns, days, tick, studies, calculate):
    """The answer is one text, because that crosses to the page fastest"""
    global compiled
    out = Output()
    columns, days, studies = [x.to_py().tolist() for x in columns], json.loads(days), json.loads(studies)
    study = lambda name, params: [x.to_py().tolist() for x in calculate(name, json.dumps(params))]
    try:
        if compiled[0] != source: compiled = (source, compile(source, FILE, "exec"))
        r = Run(compiled[1], columns, days, tick, studies, study, out.say).go()
    except (Exception, SystemExit) as e:
        r = None
        problem = explain(e, source)
    text = "".join(out.parts)
    if r is None: return json.dumps({"problem": problem, "printed": text})
    return json.dumps({"trades": r.trades, "signals": r.signals, "status": r.status, "printed": text})
