#!/usr/bin/env python3
"""Sync one Interactive Brokers account to the private portfolio data.

Runs in GitHub Actions (standard library only). It:
  1. asks the IBKR Flex Web Service for the saved Activity Flex Query,
  2. checks the statement covers exactly one account (the RRSP),
  3. turns it into percentages only: weights, returns, prices, daily index levels,
  4. adds index comparisons, and writes portfolio.json to DATA_DIR. The workflow then
     stores it in Supabase (scripts/private_store.py). It is never committed.

The log is public, so it must not name holdings or show returns.

Privacy: the output never contains the account number, share counts, cash
balances, deposits or any dollar values. Prices per share are included.
Exact weights plus public prices would let someone work back to whole share
counts and so the account size. To prevent that, weights are shifted by a small
private factor (up to 2% of themselves, derived from the token), and commission
is taken out of average prices and realized returns.

Environment variables (GitHub Actions secrets):
  IBKR_FLEX_TOKEN     Flex Web Service token (read-only reporting token)
  IBKR_FLEX_QUERY_ID  ID of the saved Activity Flex Query
  IBKR_ACCOUNT_ID     optional; if set, the statement must be for this account

Local testing:  python3 scripts/ibkr_sync.py --xml statement.xml
"""
import argparse
import datetime as dt
import hashlib
import hmac
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

import market

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.environ.get("DATA_DIR") or os.path.join(ROOT, "data")
OUT_PATH = os.path.join(DATA_DIR, "portfolio.json")
CONFIG_PATH = os.path.join(ROOT, "scripts", "sync_config.json")
NOTES_PATH = os.path.join(DATA_DIR, "trade-notes.json")
INFO_PATH = os.path.join(DATA_DIR, "security-info.json")
OVERRIDES_PATH = os.path.join(DATA_DIR, "overrides.json")
FLEX_BASE = "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService"
UA = "InflectionResearchSync/1.0 (+https://inflection-research.com)"

# Cash moving in or out of the account (not investment performance).
FLOW_FIELDS = ["depositsWithdrawals", "internalCashTransfers", "assetTransfers", "linkingAdjustments",
               "donations", "paxosTransfers", "excessFundSweep", "debitCardActivity", "billPay"]

FLEX_ERRORS = {
    "1003": "The statement isn't available yet. IBKR usually has the previous day's data ready by early morning; try again later.",
    "1012": "The Flex token has expired. Generate a new one in IBKR (Performance & Reports > Flex Queries > Flex Web Service Configuration) and update the IBKR_FLEX_TOKEN secret.",
    "1013": "The token is restricted to an IP address. Generate a new token with no IP restriction.",
    "1014": "The Query ID is invalid. Check the IBKR_FLEX_QUERY_ID secret.",
    "1015": "The token is invalid. Check the IBKR_FLEX_TOKEN secret.",
    "1016": "The account is invalid for this query.",
    "1018": "Too many requests to IBKR. The next scheduled run will try again.",
    "1020": "Invalid request. Check the token and Query ID secrets.",
}


def log(msg):
    print(msg, flush=True)


def fail(msg):
    print("ERROR: " + msg, file=sys.stderr, flush=True)
    sys.exit(1)


# ----------------------------------------------------------------- helpers
def num(v, default=None):
    if v is None:
        return default
    s = str(v).strip().replace(",", "")
    if s in ("", "--", "N/A"):
        return default
    try:
        f = float(s)
        return f if math.isfinite(f) else default
    except ValueError:
        return default


def parse_date(s):
    if not s:
        return None
    s = str(s).strip().split(";")[0].split(" ")[0].split(",")[0]
    for fmt in ("%Y%m%d", "%Y-%m-%d", "%m/%d/%Y", "%d/%m/%Y"):
        try:
            return dt.datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    return None


def http_get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def mask(symbol, key):
    """Private, stable factor between 0.98 and 1.02 for one holding."""
    digest = hmac.new(key.encode(), symbol.encode(), hashlib.sha256).digest()
    return 0.98 + 0.04 * int.from_bytes(digest[:8], "big") / 2 ** 64


def nice_name(desc, symbol):
    if not desc:
        return symbol
    small = {"OF", "AND", "THE", "DE", "DU", "LA", "FOR"}
    words = []
    for i, w in enumerate(desc.split()):
        if i and w.upper() in small:
            words.append(w.lower())
        elif len(w) <= 3 and w.isalpha() and w.isupper() and w not in ("INC", "CO", "LTD", "THE", "AND"):
            words.append(w)  # keep short tickers and acronyms such as AMD or SA
        else:
            words.append(w.capitalize())
    return " ".join(words)


# ----------------------------------------------------------------- IBKR Flex
def fetch_statement(token, query_id):
    q = urllib.parse.urlencode({"t": token, "q": query_id, "v": "3"})
    try:
        root = ET.fromstring(http_get(f"{FLEX_BASE}/SendRequest?{q}"))
    except (urllib.error.URLError, ET.ParseError) as e:
        fail(f"Couldn't reach the IBKR Flex Web Service ({type(e).__name__}).")
    status = (root.findtext("Status") or "").strip()
    if status != "Success":
        code = (root.findtext("ErrorCode") or "").strip()
        fail(FLEX_ERRORS.get(code, f"IBKR refused the request (code {code or 'unknown'}): {root.findtext('ErrorMessage') or ''}"))
    ref = root.findtext("ReferenceCode")
    base = (root.findtext("Url") or f"{FLEX_BASE}/GetStatement").strip()
    log("IBKR accepted the request; waiting for the statement…")
    for attempt in range(30):
        time.sleep(5 if attempt == 0 else 10)
        q2 = urllib.parse.urlencode({"t": token, "q": ref, "v": "3"})
        try:
            body = http_get(f"{base}?{q2}")
        except urllib.error.URLError as e:
            log(f"  retrying after network error ({type(e).__name__})")
            continue
        try:
            doc = ET.fromstring(body)
        except ET.ParseError:
            fail("IBKR returned something that isn't XML. Make sure the query's Format is set to XML.")
        if doc.tag == "FlexQueryResponse":
            return doc
        code = (doc.findtext("ErrorCode") or "").strip()
        if code in ("1001", "1004", "1005", "1006", "1007", "1008", "1009", "1019", "1021"):  # still generating / try again shortly
            continue
        fail(FLEX_ERRORS.get(code, f"IBKR couldn't produce the statement (code {code or 'unknown'}): {doc.findtext('ErrorMessage') or ''}"))
    fail("IBKR took too long to produce the statement. The next run will try again.")


# ----------------------------------------------------------------- parsing
def single_statement(doc, expected_account):
    """Combine the response into one statement for one account.

    With "Breakout by Day" on, IBKR can send one FlexStatement per day, so the
    daily NAV rows and trades are gathered from all of them, and the open
    positions are taken from the latest day only.
    """
    stmts = doc.findall(".//FlexStatement")
    if not stmts:
        fail("The statement is empty. Check that the query has sections selected.")
    accounts = {el.get("accountId", "").strip().upper()
                for s in stmts for el in [s, *s.iter("ChangeInNAV"), *s.iter("OpenPosition"), *s.iter("Trade"), *s.iter("Order")]}
    accounts -= {"", "-"}
    if len(accounts) > 1:
        fail(f"The query returned {len(accounts)} accounts. Edit the Flex Query so only the RRSP account is selected.")
    if expected_account and accounts and accounts != {expected_account.strip().upper()}:
        fail("The statement is for a different account than IBKR_ACCOUNT_ID. Select only the RRSP in the Flex Query.")

    def end(s):
        return parse_date(s.get("toDate")) or dt.date.min

    stmts = sorted(stmts, key=end)
    out = ET.Element("FlexStatement", {"currency": stmts[-1].get("currency", "")})
    seen = set()
    for s in stmts:
        for el in s.iter("ChangeInNAV"):
            for k in ("fromDate", "toDate"):
                if not el.get(k) and s.get(k):
                    el.set(k, s.get(k))
            out.append(el)
        for el in [*s.iter("Trade"), *s.iter("Order"), *s.iter("SymbolSummary")]:
            tid = el.get("tradeID") or el.get("ibExecID") or el.get("transactionID")
            if tid:
                key = (tid, el.get("levelOfDetail"))
                if key in seen:
                    continue
                seen.add(key)
            out.append(el)
    pos = [el for s in stmts if end(s) == end(stmts[-1]) for el in s.iter("OpenPosition")]
    latest = max((parse_date(el.get("reportDate")) or dt.date.min for el in pos), default=None)
    out.extend(el for el in pos if (parse_date(el.get("reportDate")) or dt.date.min) == latest)
    return out


def describe(doc):
    """Log which sections arrived. Names and row counts only: the log is public."""
    rows = {}
    for el in doc.iter():
        if el.tag in ("FlexQueryResponse", "FlexStatements", "FlexStatement") or not el.attrib:
            continue
        r = rows.setdefault(el.tag, {"n": 0, "levels": set(), "fields": set()})
        r["n"] += 1
        r["levels"].add(el.get("levelOfDetail", "-"))
        r["fields"].update(k for k, v in el.attrib.items() if v.strip())
    log(f"Report structure: {len(doc.findall('.//FlexStatement'))} statement(s)")
    empty = sorted({c.tag for s in doc.iter("FlexStatement") for c in s if len(c) == 0 and not c.attrib})
    for tag, r in sorted(rows.items()):
        log(f"  {tag}: {r['n']} rows, level {'/'.join(sorted(r['levels']))}, fields {', '.join(sorted(r['fields']))}")
    if empty:
        log("  empty sections: " + ", ".join(empty))


def daily_returns(st):
    """[(date, ending_nav, daily_return)] using IBKR's own daily time-weighted return."""
    rows = []
    for el in st.iter("ChangeInNAV"):
        a = el.attrib
        d_from, d_to = parse_date(a.get("fromDate")), parse_date(a.get("toDate") or a.get("reportDate"))
        if d_to is not None:
            rows.append((d_from, d_to, a))
    if not rows:
        fail("No 'Change in NAV' data found. Add the Change in NAV section to the Flex Query and set 'Breakout by Day' to Yes.")
    daily = [r for r in rows if r[0] is None or r[0] == r[1]]
    if len(daily) < 2:
        fail("'Change in NAV' isn't broken out by day. In the Flex Query's Delivery Configuration, set 'Breakout by Day' to Yes.")
    out, seen, used = [], set(), 0
    for _, d, a in sorted(daily, key=lambda r: r[1]):
        if d in seen:
            continue
        seen.add(d)
        start, end = num(a.get("startingValue"), 0.0), num(a.get("endingValue"))
        flow = sum(num(a.get(f), 0.0) for f in FLOW_FIELDS)
        est = None
        if end is not None and start > 1e-9 and start + 0.5 * flow > 1e-9:
            est = (end - start - flow) / (start + 0.5 * flow)
        twr = num(a.get("twr"))
        if twr is not None and (start > 0 or (end or 0) > 0):
            r, used = twr / 100.0, used + 1
        else:
            r = est
        out.append((d, end, r))
    log(f"  daily returns: {used} of {len(out)} days from IBKR")
    return out


def positions(st, config):
    """{(symbol, currency): position}. The same ticker can trade in two currencies."""
    exclude = {s.upper() for s in config.get("excludeSymbols", [])}
    held = {}
    rows = [el.attrib for el in st.iter("OpenPosition")]
    summary = [a for a in rows if a.get("levelOfDetail", "SUMMARY").upper() in ("SUMMARY", "")]
    for a in summary or rows:  # fall back to individual lots
        sym = (a.get("symbol") or "").strip()
        qty = num(a.get("position"), num(a.get("quantity"), 0.0))
        if not sym or not qty:
            continue
        p = held.setdefault((sym, a.get("currency", "")), {"qty": 0.0, "value_base": 0.0, "pct": 0.0, "cost_sum": 0.0, "cost_qty": 0.0})
        p.update({"desc": a.get("description", ""), "exchange": a.get("listingExchange", ""), "isin": a.get("isin", ""),
                  "mark": num(a.get("markPrice")), "excluded": sym.upper() in exclude})
        cost = num(a.get("costBasisPrice"))
        if cost:
            p["cost_sum"] += cost * qty
            p["cost_qty"] += qty
        p["cost"] = p["cost_sum"] / p["cost_qty"] if p["cost_qty"] else None
        p["qty"] += qty
        p["value_base"] += (num(a.get("positionValue"), 0.0) or 0.0) * num(a.get("fxRateToBase"), 1.0)
        p["pct"] += num(a.get("percentOfNAV"), 0.0) or 0.0
    return held


def trades(st):
    """(one row per day, holding and side; {holding: purchases still held, as [quantity, commission per share, date, price]})."""
    rows, found = [], {}
    for tag in ("Trade", "Order", "SymbolSummary"):
        for el in st.iter(tag):
            lvl = el.get("levelOfDetail", "").upper() or {"Trade": "EXECUTION", "Order": "ORDER"}.get(tag, "SYMBOL_SUMMARY")
            found.setdefault(lvl, []).append(el.attrib)
    for a in found.get("EXECUTION") or found.get("ORDER") or found.get("SYMBOL_SUMMARY") or []:
        if a.get("assetCategory", "STK").upper() not in ("STK", ""):
            continue
        d = parse_date(a.get("tradeDate") or a.get("dateTime"))
        qty, price = num(a.get("quantity"), 0.0), num(a.get("tradePrice"))
        side = (a.get("buySell") or ("BUY" if qty > 0 else "SELL")).upper().replace("(CA.)", "").strip()
        if not d or not qty or price is None or side not in ("BUY", "SELL"):
            continue
        rows.append({"date": d, "time": a.get("dateTime", ""), "key": (a.get("symbol", "").strip(), a.get("currency", "")),
                     "side": side, "qty": abs(qty), "price": price, "fx": num(a.get("fxRateToBase"), 1.0),
                     "pnl": num(a.get("fifoPnlRealized"), 0.0) or 0.0, "comm": abs(num(a.get("ibCommission"), 0.0) or 0.0)})
    rows.sort(key=lambda t: (t["date"], t["time"]))

    # IBKR folds commission into cost and profit. Follow it lot by lot so it can be taken back out:
    # average cost minus the public trade price would otherwise reveal the number of shares.
    lots = {}
    for t in rows:
        book = lots.setdefault(t["key"], [])
        if t["side"] == "BUY":
            book.append([t["qty"], t["comm"] / t["qty"], t["date"], t["price"]])
            continue
        left, paid = t["qty"], 0.0
        while left > 1e-9 and book:
            take = min(left, book[0][0])
            paid += take * book[0][1]
            left -= take
            book[0][0] -= take
            if book[0][0] <= 1e-9:
                book.pop(0)
        t["buy_comm"] = paid

    grouped = {}
    for t in rows:
        g = grouped.setdefault((t["date"], t["key"], t["side"]), {**t, "qty": 0.0, "notional": 0.0, "pnl": 0.0, "comm": 0.0, "buy_comm": 0.0})
        g["qty"] += t["qty"]
        g["notional"] += t["qty"] * t["price"]
        for f in ("pnl", "comm", "buy_comm"):
            g[f] += t.get(f, 0.0)
    out = list(grouped.values())
    for g in out:
        g["price"] = g["notional"] / g["qty"]
    out.sort(key=lambda t: (t["date"], 0 if t["side"] == "SELL" else 1))
    return out, {k: b for k, b in lots.items() if b}


def align(series, dates):
    """Last value on or before each date."""
    keys = sorted(series)
    out, i, last = [], 0, None
    for d in dates:
        while i < len(keys) and keys[i] <= d:
            last = series[keys[i]]
            i += 1
        out.append(last)
    return out


# ----------------------------------------------------------------- build
def portfolio_levels(rets, previous):
    """Growth of 100, starting the day before the account's first return."""
    start = next((i for i, (_, end, _) in enumerate(rets) if end and end > 0), None)
    if start is None:
        fail("The account has no value in this report.")
    dates = [rets[start][0] - dt.timedelta(days=1)]
    levels = [100.0]
    for d, _, r in rets[start:]:
        dates.append(d)
        levels.append(levels[-1] * (1 + (r or 0.0)))
    hist = (previous or {}).get("history") or {}
    if previous and previous.get("version") == 2 and hist.get("dates"):  # keep days older than IBKR's one-year window
        old = {parse_date(d): v for d, v in zip(hist["dates"], hist["portfolio"]) if v is not None}
        joint = dates[1]
        if joint in old and min(old) < dates[0]:
            k = old[joint] / levels[1]
            levels = [v * k for v in levels]
            older = sorted(d for d in old if d < joint)
            dates, levels = older + dates[1:], [old[d] for d in older] + levels[1:]
    return dates, [round(v, 2) for v in levels]


def index_history(config, previous, first):
    """{key: {name, series}} for each comparison index."""
    out = {}
    hist = (previous or {}).get("history") or {}
    for ix in config.get("indexes", []):
        series = {}
        try:
            series = market.chart(ix["yahoo"], start=first)[0]
        except Exception as e:  # noqa: BLE001
            log(f"  index {ix['name']} unavailable ({type(e).__name__}); keeping the previous values")
        if not series and hist.get("indexes", {}).get(ix["key"]):
            series = {parse_date(d): v for d, v in zip(hist["dates"], hist["indexes"][ix["key"]]) if v is not None}
        if series:
            out[ix["key"]] = {"name": ix["name"], "series": series}
    return out


def period_returns(series, first, as_of):
    """Year to date, since inception and each finished calendar year, in percent.

    Nothing starts before the portfolio did, so the indexes always cover the same dates as the portfolio.
    """
    def change(a, b):
        x, y = align(series, [a, b])
        return round((y / x - 1) * 100, 2) if x and y else None

    year = as_of.year
    out = {"ytd": change(max(dt.date(year - 1, 12, 31), first), as_of), "since": change(first, as_of), "years": {}}
    for y in range(first.year, year):
        out["years"][str(y)] = change(max(dt.date(y - 1, 12, 31), first), dt.date(y, 12, 31))
    return out


def enrich(held, config, cache, as_of):
    """Sector, beta and a few public figures for each holding."""
    info = {}
    try:
        spx = market.weekly_returns("^GSPC", as_of)
    except Exception as e:  # noqa: BLE001
        log(f"  beta unavailable ({type(e).__name__})")
        spx = {}
    for (sym, cur), p in held.items():
        key, x = f"{sym}:{cur}", {}
        known = cache.get(key) or {}
        if not known.get("sector") or not known.get("underlying"):
            try:
                known = {k: v for k, v in market.identify(sym, cur, p["exchange"], p["desc"], p["isin"]).items() if v}
                cache[key] = known
                log(f"  a new holding was looked up; sector {'found' if known.get('sector') else 'not found yet'}")
            except Exception as e:  # noqa: BLE001
                log(f"  one holding: lookup failed ({type(e).__name__})")
        x["sector"] = config.get("sectors", {}).get(sym) or known.get("sector") or "Other"
        under = known.get("underlying")
        if spx and under:
            try:
                b = market.beta(market.weekly_returns(under, as_of), spx)
                x["beta"] = round(b, 2) if b is not None else None
            except Exception as e:  # noqa: BLE001
                log(f"  one holding: beta failed ({type(e).__name__})")
        try:
            closes, highs, _ = market.chart(known.get("yahoo") or sym, span="1y")
            last, high = closes[max(closes)], max(highs.values())
            if p["mark"] and abs(last / p["mark"] - 1) < 0.1:  # make sure it's the same listing
                x["fromHighPct"] = round((p["mark"] / max(high, p["mark"]) - 1) * 100, 2)
            else:
                log(f"  one holding: price check failed, leaving 52-week figures blank")
        except Exception as e:  # noqa: BLE001
            log(f"  one holding: 52-week range failed ({type(e).__name__})")
        x["underlying"], x["yahoo"] = under, known.get("yahoo")
        if under:
            try:
                g = market.growth(under)
                if g is not None:
                    known["growth"], known["growthAsOf"] = round(g, 2), as_of.isoformat()
                    cache[key] = known
            except Exception as e:  # noqa: BLE001
                log(f"  one holding: growth forecast failed ({type(e).__name__})")
            seen = parse_date(known.get("growthAsOf"))
            if seen and (as_of - seen).days <= 14:  # a missed day or two keeps the last forecast
                x["growthPct"] = known["growth"]
        info[(sym, cur)] = x
    try:
        q = market.quotes(sorted({x["underlying"] for x in info.values() if x.get("underlying")}))
        for x in info.values():
            r = q.get(x.get("underlying")) or {}
            if r.get("forwardPE") and r["forwardPE"] > 0:
                x["forwardPE"] = round(r["forwardPE"], 1)
                if (x.get("growthPct") or 0) > 0:
                    x["peg"] = round(r["forwardPE"] / x["growthPct"], 2)
            if r.get("marketCap"):
                x["marketCap"], x["marketCapCurrency"] = r["marketCap"], r.get("currency")
    except Exception as e:  # noqa: BLE001
        log(f"  P/E and market cap unavailable ({type(e).__name__})")
    return info


def usd_average(k, p, avg, x, lots, old):
    """Approximate US-listed price behind a CDR's average purchase price. None for anything that isn't a CDR."""
    if not avg or not market.is_cdr(p["desc"]) or not x.get("underlying"):
        return None
    prev = old["avgPriceUsd"] / old["avgPrice"] if old and old.get("avgPriceUsd") and old.get("avgPrice") else None
    qty = abs(p["qty"])
    covered = min(1.0, sum(b[0] for b in lots) / qty) if qty else 0.0
    ratio = None
    if covered > 0.001:
        try:
            ratio = market.us_ratio(x.get("yahoo") or k[0], x["underlying"], [(b[0], b[2], b[3]) for b in lots])
        except Exception as e:  # noqa: BLE001
            log(f"  one holding: US price history failed ({type(e).__name__})")
    if ratio is None:
        ratio = prev
    elif covered < 0.999 and prev:  # some purchases are older than IBKR's one-year window
        ratio = covered * ratio + (1 - covered) * prev
    return round(avg * ratio, 2) if ratio else None


def round_weights(values):
    """One decimal each, adjusted so the total still matches."""
    tenths = [int(v * 10) for v in values]
    spare = round(sum(values) * 10) - sum(tenths)
    for i in sorted(range(len(values)), key=lambda i: tenths[i] - values[i] * 10)[:max(0, spare)]:
        tenths[i] += 1
    return [t / 10 for t in tenths]


def build(doc, config, previous, notes, expected_account, mask_key, cache=None):
    cache = {} if cache is None else cache
    st = single_statement(doc, expected_account)
    rets = daily_returns(st)
    navs = {d: end for d, end, _ in rets if end is not None}
    p_dates, p_levels = portfolio_levels(rets, previous)
    as_of, first = p_dates[-1], p_dates[0]
    p_series = dict(zip(p_dates, p_levels))

    # comparison indexes over exactly the portfolio's dates
    indexes = index_history(config, previous, first - dt.timedelta(days=10))
    dates = p_dates
    hist_ix = {k: [round(v, 2) if v else None for v in align(ix["series"], dates)] for k, ix in indexes.items()}

    held = positions(st, config)
    if not held and any(abs(r or 0) > 0.001 for _, _, r in rets[-5:]):
        fail("The account is moving with the market but the report has no holdings, so nothing was published. "
             "Edit the Flex Query and add the Open Positions section with Summary and all fields ticked.")
    all_trades, open_lots = trades(st)
    info = enrich(held, config, cache, as_of)
    nav_end = navs.get(as_of) or sum(p["value_base"] for p in held.values()) or 1.0

    prev_as_of = parse_date((previous or {}).get("asOf"))
    prev_h = {(h["ticker"], h.get("currency", "")): h for h in (previous or {}).get("holdings", [])}
    first_buy = {}
    for t in all_trades:
        if t["side"] == "BUY":
            first_buy.setdefault(t["key"], t["date"])
    true_w = {k: (p["pct"] or 100 * p["value_base"] / nav_end) for k, p in held.items()}
    blurred = {k: w * mask(":".join(k), mask_key) for k, w in true_w.items()}
    scale = sum(true_w.values()) / sum(blurred.values()) if blurred else 1.0
    names = config.get("names", {})
    holdings, other_w = [], 0.0
    for k, p in held.items():
        w = blurred[k] * scale
        if p["excluded"]:
            other_w += w
            continue
        avg = None
        if p["cost"]:
            comm = sum(b[0] * b[1] for b in open_lots.get(k, []))
            avg = round(p["cost"] - comm / abs(p["qty"]), 2)
            old = (prev_h.get(k) or {}).get("avgPrice")
            traded = any(t["key"] == k and prev_as_of and t["date"] > prev_as_of for t in all_trades)
            if old and not traded and abs(avg / old - 1) < 0.02:
                avg = old  # unchanged position: stays put even after its trades leave IBKR's one-year window
        price, x = round(p["mark"], 2) if p["mark"] is not None else None, info.get(k, {})
        h = {"ticker": k[0], "name": names.get(k[0]) or nice_name(p["desc"], k[0]), "sector": x.get("sector", "Other"), "currency": k[1],
             "price": price, "weight": w, "avgPrice": avg,
             "avgPriceUsd": usd_average(k, p, avg, x, open_lots.get(k, []), prev_h.get(k)),
             "returnPct": round((price / avg - 1) * 100, 2) if price and avg else None}
        for f in ("beta", "fromHighPct", "forwardPE", "growthPct", "peg", "marketCap", "marketCapCurrency"):
            h[f] = x.get(f)
        fb = first_buy.get(k)
        if fb and (as_of - fb).days <= 30:
            h["isNew"] = True
        holdings.append(h)
    holdings.sort(key=lambda h: -h["weight"])
    invested = sum(true_w.values())
    *rounded, cash_w, other_w = round_weights([h["weight"] for h in holdings] + [max(0.0, 100.0 - invested), other_w])
    for h, w in zip(holdings, rounded):
        h["weight"] = w
    with_beta = [(h["weight"], h["beta"]) for h in holdings if h["beta"] is not None]
    pf_beta = round(sum(w * b for w, b in with_beta) / 100, 2) if sum(w for w, _ in with_beta) > 0.9 * invested else None

    # trade log with weights before and after, walking back from today's positions
    pos, log_rows = {k: p["qty"] for k, p in held.items()}, []
    for t in reversed(all_trades):
        k = t["key"]
        after = pos.get(k, 0.0)
        before = after - (t["qty"] if t["side"] == "BUY" else -t["qty"])
        pos[k] = before
        nav_d = navs.get(t["date"]) or next((navs[d] for d in sorted(navs) if d >= t["date"]), None)
        tag = f"{k[0]}:{k[1]}:{t['date']}:{t['side']}"
        wb = wa = None
        if nav_d:
            unit = t["price"] * t["fx"] / nav_d * 100
            lo, hi = max(0.0, min(before, after)), max(0.0, max(before, after))
            # blur the starting size and the change separately, so their ratio doesn't give away share counts
            small = lo * unit * mask(tag, mask_key)
            large = small + (hi - lo) * unit * (1 + 2.5 * (mask(tag + ":change", mask_key) - 1))
            wb, wa = (small, large) if t["side"] == "BUY" else (large, small)
        action = ("Buy" if before <= 1e-9 else "Add") if t["side"] == "BUY" else ("Sell" if after <= 1e-9 else "Trim")
        row = {"date": t["date"].isoformat(), "action": action, "ticker": k[0], "price": round(t["price"], 2), "currency": k[1],
               "weightBefore": round(wb, 1) if wb is not None else None, "weightAfter": round(wa, 1) if wa is not None else None}
        if t["side"] == "SELL" and t["pnl"]:
            cost = t["notional"] - t["comm"] - t["pnl"] - t["buy_comm"]
            if cost > 0:
                row["realizedReturnPct"] = round((t["notional"] / cost - 1) * 100, 2)
        note = notes.get(f"{row['date']}:{row['ticker']}")
        if note:
            row["note"] = note
        log_rows.append(row)
        if len(log_rows) >= int(config.get("maxTrades", 50)):
            break

    pf = period_returns(p_series, first, as_of)
    return {
        "version": 2, "sample": False,
        "syncedAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "asOf": as_of.isoformat(), "inception": (first + dt.timedelta(days=1)).isoformat(),
        "cashWeight": cash_w, "otherWeight": other_w, "beta": pf_beta,
        "returns": {"portfolio": pf, "indexes": [{"key": k, "name": ix["name"], **period_returns(ix["series"], first, as_of)} for k, ix in indexes.items()]},
        "holdings": holdings, "trades": log_rows,
        "history": {"dates": [d.isoformat() for d in dates], "portfolio": [p_series.get(d) for d in dates], "indexes": hist_ix},
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--xml", help="read a saved Flex statement instead of calling IBKR")
    ap.add_argument("--out", default=OUT_PATH)
    args = ap.parse_args()

    config = {**load_json(CONFIG_PATH, {}), **load_json(OVERRIDES_PATH, {})}
    notes = load_json(NOTES_PATH, {})
    cache = load_json(INFO_PATH, {})
    previous = load_json(args.out, None)

    if os.environ.get("SYNC_BACKUP") == "true" and previous:
        today = dt.datetime.now(dt.timezone.utc).date()
        due = today - dt.timedelta(days=1)
        while due.weekday() > 4:
            due -= dt.timedelta(days=1)
        if (parse_date(previous.get("asOf")) or dt.date.min) >= due and str(previous.get("syncedAt", ""))[:10] == today.isoformat():
            log("This morning's sync already ran; nothing to do.")
            return

    if args.xml:
        doc = ET.parse(args.xml).getroot()
        token = os.urandom(16).hex()
    else:
        token, query = os.environ.get("IBKR_FLEX_TOKEN", "").strip(), os.environ.get("IBKR_FLEX_QUERY_ID", "").strip()
        if not token or not query:
            log("IBKR secrets aren't set yet; skipping the sync and keeping the current portfolio data.")
            return
        doc = fetch_statement(token, query)

    describe(doc)
    data = build(doc, config, previous, notes, os.environ.get("IBKR_ACCOUNT_ID", ""), token, cache)
    with open(INFO_PATH, "w", encoding="utf-8") as f:
        json.dump(cache, f, indent=1, sort_keys=True)
        f.write("\n")
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1)
        f.write("\n")
    log(f"Portfolio updated (as of {data['asOf']}).")


if __name__ == "__main__":
    main()
