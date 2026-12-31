"""Downloads every company's financials from Upstox, for the Financials page.

    double-click "Get Financials.command", or:  python3 scripts/get_financials.py

It needs a free Upstox Analytics Token (read-only, lasts a year, can't trade). The token is typed here once, hidden, and kept
in this Mac's Keychain. It is never written to a file. "--new-token" asks for a new one, "--forget-token" deletes it.

    financials-source/isin.json         the code Upstox uses for each stock, from NSE's list of listed companies
    financials-source/answers/X.json    Upstox's answers, unchanged
    data/v1/financials/X.json           what the page reads, made from the answers

It can be stopped and started again: only what is missing or older than a week is fetched."""
import collections, getpass, json, ssl, subprocess, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
SOURCE, ANSWERS, OUT = HERE / "financials-source", HERE / "financials-source/answers", HERE / "data/v1/financials"
API = "https://api.upstox.com/v2/fundamentals"
# Python from python.org comes without the list of trusted sites, so use the one macOS has
TRUST = ssl.create_default_context(cafile="/etc/ssl/cert.pem" if Path("/etc/ssl/cert.pem").exists() else None)
KEYCHAIN = ["-a", "genone-charts", "-s", "GenOne Charts Upstox token"]
PARTS = {"profile": "profile", "ratios": "key-ratios", "holdings": "share-holdings", "actions": "corporate-actions", "rivals": "competitors"}
for t in ("consolidated", "standalone"):
    PARTS |= {f"{t} income": f"income-statement?type={t}&time_period=yearly&fs=true", f"{t} quarters": f"income-statement?type={t}&time_period=quarterly",
              f"{t} balance": f"balance-sheet?type={t}&fs=true", f"{t} cash": f"cash-flow?type={t}&fs=true"}


class Stop(Exception):
    """Nothing more can be fetched until the person does something"""


class Pace:
    """Upstox allows 50 requests a second, 500 a minute and 2,000 in 30 minutes for each API. This stays a little under."""
    LIMITS = ((1, 10), (60, 450), (1800, 1990))

    def __init__(self): self.lock, self.past, self.hold = threading.Lock(), collections.defaultdict(collections.deque), 0.0

    def wait(self, api):
        while True:
            with self.lock:
                now, past = time.monotonic(), self.past[api]
                while past and past[0] < now - 1800: past.popleft()
                until = self.hold
                for seconds, most in self.LIMITS:
                    if len(past) >= most: until = max(until, past[-most] + seconds)
                if until <= now:
                    past.append(now)
                    return
            time.sleep(min(until - now + 0.01, 5))

    def rest(self, seconds):
        with self.lock:
            new = time.monotonic() > self.hold
            self.hold = max(self.hold, time.monotonic() + seconds)
        if new: print(f"\n  Upstox asked for a pause. Going on in {seconds // 60} min, leave this window open.", flush=True)


pace = Pace()


def ask(isin, path, token):
    """The answer, or None if Upstox has nothing for this company"""
    rests = 0
    for attempt in range(8):
        pace.wait(path.split("?")[0])
        try:
            r = urllib.request.Request(f"{API}/{isin}/{path}", headers={"Accept": "application/json", "Authorization": f"Bearer {token}", "User-Agent": "python"})
            with urllib.request.urlopen(r, timeout=30, context=TRUST) as f: return json.load(f).get("data") or None
        except urllib.error.HTTPError as e:
            if e.code in (401, 403): raise Stop("Upstox did not accept the token. Make a new one on the Analytics tab of the Upstox Developer Apps page, then run this again and paste it.")
            if e.code == 429:
                rests += 1
                if rests > 2: raise Stop("Upstox keeps asking to slow down. What was fetched is saved. Run this again in an hour to get the rest.")
                pace.rest(60 if rests == 1 else 1800)
            elif e.code in (400, 404): return None
            else: time.sleep(2 * attempt + 1)
        except (OSError, ValueError): time.sleep(2 * attempt + 1)
    raise ConnectionError(path)


# ───── What the page reads ─────
def table(lines, name):
    """Lines with a history each, as one table: periods newest first, None where a line has no value"""
    when = {}
    for x in lines or []:
        for h in x.get("history") or []: when.setdefault(h["period"], None)
    order = lambda p: (p.split()[-1], ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].index(p.split()[0][:3]))
    periods = sorted(when, key=order, reverse=True)
    rows = [[x[name], [{h["period"]: h.get("value") for h in x.get("history") or []}.get(p) for p in periods]] for x in lines or []]
    rows = [r for r in rows if any(v is not None for v in r[1])]
    return {"periods": periods, "rows": rows} if rows else None


def page(symbol, isin, parts, symbols):
    get = lambda k: (parts.get(k) or {}).get("data")
    out = {"symbol": symbol, "isin": isin, "fetched": max((p["date"] for p in parts.values()), default=None)}
    profile = get("profile") or {}
    out |= {"about": profile.get("company_profile"), "sector": profile.get("sector"),
            "ratios": [[r["name"], r.get("company_value"), r.get("sector_value")] for r in get("ratios") or []],
            "holdings": table(get("holdings"), "category"),
            "actions": [{"name": a.get("name"), "date": a.get("expiry_date"), "amount": a.get("amount"), "ratio": a.get("ratio"),
                         "details": next((d["value"] for d in a.get("event_details") or [] if d.get("name") == "Details"), None)} for a in get("actions") or []],
            "rivals": [s for r in get("rivals") or [] if (s := symbols.get(str(r.get("instrument_key")).split("|")[-1])) and s != symbol]}
    for t in ("consolidated", "standalone"):
        income, quarters, balance, cash = (get(f"{t} {k}") or {} for k in ("income", "quarters", "balance", "cash"))
        x = {"years": table(income.get("income_statement"), "category"), "quarters": table(quarters.get("income_statement"), "category"),
             "income": table(income.get("full_statement"), "particular"), "balance": table(balance.get("full_statement"), "particular"), "cash": table(cash.get("full_statement"), "particular")}
        out[t] = x if any(x.values()) else None
    return out


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_suffix(".new")
    new.write_text(json.dumps(value, separators=(",", ":"), ensure_ascii=False))
    new.replace(path)


def fetch(stock, isins, symbols, token, today):
    symbol, name, isin = stock["symbol"], f"{stock['file']}.json", isins[stock["symbol"]]
    path, old = ANSWERS / name, (date.fromisoformat(today) - timedelta(days=7)).isoformat()
    parts, failed = json.loads(path.read_text()) if path.exists() else {}, 0
    try:
        for k, address in PARTS.items():
            if k in parts and parts[k]["date"] > old: continue
            try: data = ask(isin, address, token)
            except ConnectionError: failed += 1; continue
            if data is None and (parts.get(k) or {}).get("data"): failed += 1; continue   # never replace good figures with nothing
            parts[k] = {"date": today, "data": data}
    finally:
        if parts: save(path, parts)
    made = page(symbol, isin, parts, symbols)
    save(OUT / name, made)
    return symbol, made, failed


# ───── The token ─────
def token_of(again):
    if not again:
        kept = subprocess.run(["security", "find-generic-password", *KEYCHAIN, "-w"], text=True, capture_output=True).stdout.strip()
        if kept: return kept, False
    print("Paste your Upstox Analytics Token and press Return. Nothing appears while you paste, that is normal.")
    typed = "".join(getpass.getpass("Token: ").split())
    if not typed or not all(c.isalnum() or c in "-_." for c in typed): raise Stop("That does not look like a token. Run this again and paste the whole token.")
    return typed, True


def keep(token):
    # Given on standard input, so the token never shows in the list of running programs
    r = subprocess.run(["security", "-i"], input=f'add-generic-password -U -a {KEYCHAIN[1]} -s "{KEYCHAIN[-1]}" -w "{token}"\n', text=True, capture_output=True)
    print("The token works and is saved in this Mac's Keychain." if r.returncode == 0 else "The token works, but could not be saved, so you will be asked again next time.")


def main():
    if "--forget-token" in sys.argv:
        subprocess.run(["security", "delete-generic-password", *KEYCHAIN], capture_output=True)
        return print("The token is deleted from this Mac's Keychain.")
    stocks = json.loads((HERE / "data/v1/list.json").read_text())["stocks"]
    isins = json.loads((SOURCE / "isin.json").read_text())
    symbols, today, t0 = {v: k for k, v in isins.items()}, date.today().isoformat(), time.time()
    token, new = token_of("--new-token" in sys.argv)
    try: first = ask(isins["TCS"], PARTS["ratios"], token)
    except Stop:
        if not new: token, new = token_of(True); first = ask(isins["TCS"], PARTS["ratios"], token)
        else: raise
    if not first: raise Stop("Upstox answered, but sent no figures for a test company.")
    if new: keep(token)
    print(f"Downloading financials for {len(stocks)} companies. This takes 10 minutes or more. You can use your Mac meanwhile.")
    done, stopped = [], None
    with ThreadPoolExecutor(6) as ex:
        jobs = [ex.submit(fetch, s, isins, symbols, token, today) for s in stocks]
        for j in jobs:
            try: done.append(j.result())
            except Stop as e:
                stopped = e
                ex.shutdown(wait=True, cancel_futures=True)
                break
            print(f"\r  {len(done)} of {len(stocks)}", end="", flush=True)
    best = lambda m: m["consolidated"] or m["standalone"] or {}
    full = [s for s, m, _ in done if len((best(m).get("income") or {}).get("periods", [])) >= 4]
    none = [s for s, m, _ in done if not best(m)]
    print(f"\n{len(done)} companies done in {(time.time() - t0) / 60:.0f} min. {len(full)} have 4 years of figures, {len(done) - len(full) - len(none)} have fewer.")
    if none: print("Upstox has no statements for: " + ", ".join(none))
    failed = [s for s, _, n in done if n]
    if failed: print("Not everything arrived for: " + ", ".join(failed) + ". Run this again to fetch the rest.")
    if stopped: raise stopped
    print("Refresh the website to see them.")


if __name__ == "__main__":
    try: main()
    except Stop as e: sys.exit(f"\n{e}")
    except KeyboardInterrupt: sys.exit("\nStopped. What was fetched is saved, so you can go on later.")
