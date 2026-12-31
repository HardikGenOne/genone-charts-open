# CPR break and retest
# A candle closes outside the CPR. A limit order then waits at the line it broke.
# Change any number below, then press Run.

MIN_WIDTH = 0.2          # trade only days with a CPR width between these, in %
MAX_WIDTH = 0.7
STOP_SPACE = 0.10        # the stop is this % beyond the opposite CPR line
TARGET = 2.2             # the target is this many times the CPR width

# The site reads these three itself
MAX_TRADES = 2           # a day
LAST_ENTRY = "12:20"     # no entry from this time on
EXIT_AT = "15:10"        # out at this time at the latest


def on_day(day):
    day.waiting = None                              # a break the other way, seen during a trade
    return MIN_WIDTH < day.width < MAX_WIDTH        # False leaves the day out


def on_candle(c, day):
    # A break the other way counts after the trade, if the price is still outside the CPR
    if day.waiting == "up" and c.close <= day.top: day.waiting = None
    if day.waiting == "down" and c.close >= day.bottom: day.waiting = None
    if day.waiting and not day.trade:
        place_order(day.waiting, day)
        day.waiting = None

    if c.crosses_above(day.top): broke = "up"
    elif c.crosses_below(day.bottom): broke = "down"
    else: return

    if not day.trade: place_order(broke, day)
    elif (broke == "up") != (day.trade.side == "long"): day.waiting = broke


def place_order(broke, day):
    width = day.top - day.bottom
    if broke == "up":
        buy(limit=day.top, stop=day.bottom * (1 - STOP_SPACE / 100), target=day.top + TARGET * width)
    else:
        short(limit=day.bottom, stop=day.top * (1 + STOP_SPACE / 100), target=day.bottom - TARGET * width)
