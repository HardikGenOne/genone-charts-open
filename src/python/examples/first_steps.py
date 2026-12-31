# A small strategy to start from: buy when a fast average crosses above a slow one.
# It is here to show how the code works. It is not a tested idea.

MAX_TRADES = 1           # a day
LAST_ENTRY = "14:00"     # no entry from this time on
EXIT_AT = "15:10"        # out at this time at the latest


def on_candle(c, day):
    fast, slow = ema(9), ema(21)                        # at this candle
    fast_before, slow_before = ema(9, ago=1), ema(21, ago=1)

    if not day.trade:
        if fast > slow and fast_before <= slow_before and c.close > day.pivot:
            buy(stop=c.low, target=c.close + 2 * (c.close - c.low))      # in at the next candle's open
    elif fast < slow:
        exit_trade()                                    # out at the next candle's open
