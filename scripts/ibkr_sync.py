#!/usr/bin/env python3
"""Sync one Interactive Brokers account to data/portfolio.json.

Runs in GitHub Actions (standard library only). It:
  1. asks the IBKR Flex Web Service for the saved Activity Flex Query,
  2. checks the statement covers exactly one account (the RRSP),
  3. turns it into percentages only: weights, returns, prices, daily index levels,
  4. adds a benchmark series, and writes data/portfolio.json.

Privacy: the output never contains the account number, share counts, cash
balances, deposits or any dollar values. Prices per share are included.
Exact weights plus public prices would let someone work back to whole share
counts and so the account size. To prevent that, each holding's weight is
shifted by a small private factor (up to 2% of itself, derived from the token),
weights and returns are rounded to whole percentages, and the performance
index to 0.1.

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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(ROOT, "data", "portfolio.json")
CONFIG_PATH = os.path.join(ROOT, "scripts", "sync_config.json")
NOTES_PATH = os.path.join(ROOT, "data", "trade-notes.json")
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
    """[(date, ending_nav, daily_return)] from Change in NAV broken out by day."""
    rows = []
    for el in st.iter("ChangeInNAV"):
        a = el.attrib
        d_from, d_to = parse_date(a.get("fromDate")), parse_date(a.get("toDate") or a.get("reportDate"))
        if d_to is None:
            continue
        rows.append((d_from, d_to, a))
    if not rows:
        fail("No 'Change in NAV' data found. Add the Change in NAV section to the Flex Query and set 'Breakout by Day' to Yes.")
    daily = [r for r in rows if r[0] is None or r[0] == r[1]]
    if len(daily) < 2:
        fail("'Change in NAV' isn't broken out by day. In the Flex Query's Delivery Configuration, set 'Breakout by Day' to Yes.")
    out, seen = [], set()
    for _, d, a in sorted(daily, key=lambda r: r[1]):
        if d in seen:
            continue
        seen.add(d)
        start, end = num(a.get("startingValue")), num(a.get("endingValue"))
        flow = sum(num(a.get(f), 0.0) for f in FLOW_FIELDS)
        r = None
        if start is not None and end is not None:
            denom = start + 0.5 * flow  # Modified Dietz, cash moves mid-day
            if denom > 1e-9 and start > 1e-9:
                r = (end - start - flow) / denom
        if r is None and num(a.get("twr")) is not None and (start or 0) > 0:
            r = num(a.get("twr")) / 100.0
        out.append((d, end, r))
    return out


def positions(st, config):
    exclude = {s.upper() for s in config.get("excludeSymbols", [])}
    held = {}
    rows = [el.attrib for el in st.iter("OpenPosition")]
    summary = [a for a in rows if a.get("levelOfDetail", "SUMMARY").upper() in ("SUMMARY", "")]
    for a in summary or rows:  # fall back to individual lots
        sym = (a.get("symbol") or "").strip()
        if not sym:
            continue
        qty = num(a.get("position"), num(a.get("quantity"), 0.0))
        if not qty:
            continue
        p = held.setdefault(sym, {"symbol": sym, "qty": 0.0, "value_base": 0.0, "pct": 0.0})
        fx = num(a.get("fxRateToBase"), 1.0)
        p.update({
            "desc": a.get("description", ""), "currency": a.get("currency", ""), "asset": a.get("assetCategory", ""),
            "mark": num(a.get("markPrice")),
        })
        cost = num(a.get("costBasisPrice"))
        if cost:
            p["cost_sum"] = p.get("cost_sum", 0.0) + cost * qty
            p["cost_qty"] = p.get("cost_qty", 0.0) + qty
        p["cost"] = p["cost_sum"] / p["cost_qty"] if p.get("cost_qty") else None
        p["qty"] += qty
        p["value_base"] += (num(a.get("positionValue"), 0.0) or 0.0) * fx
        p["pct"] += num(a.get("percentOfNAV"), 0.0) or 0.0
        p["excluded"] = sym.upper() in exclude
    return held


def trades(st):
    rows = []
    found = {}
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
        rows.append({"date": d, "symbol": a.get("symbol", "").strip(), "side": side, "qty": abs(qty), "price": price,
                     "fx": num(a.get("fxRateToBase"), 1.0), "pnl": num(a.get("fifoPnlRealized"), 0.0) or 0.0,
                     "currency": a.get("currency", "")})
    # one row per day, symbol and side
    grouped = {}
    for t in rows:
        k = (t["date"], t["symbol"], t["side"])
        g = grouped.setdefault(k, {**t, "qty": 0.0, "notional": 0.0, "pnl": 0.0})
        g["qty"] += t["qty"]
        g["notional"] += t["qty"] * t["price"]
        g["pnl"] += t["pnl"]
    out = []
    for g in grouped.values():
        g["price"] = g["notional"] / g["qty"]
        out.append(g)
    out.sort(key=lambda t: (t["date"], 0 if t["side"] == "SELL" else 1))
    return out


# ----------------------------------------------------------------- benchmark
def fetch_benchmark(cfg, start):
    """{date: close} for the benchmark, or {} if unavailable."""
    p1 = int(dt.datetime.combine(start - dt.timedelta(days=10), dt.time()).timestamp())
    p2 = int(time.time()) + 86400
    ysym = urllib.parse.quote(cfg.get("yahoo", "^GSPC"))
    for host in ("query1", "query2"):
        try:
            data = json.loads(http_get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{ysym}?period1={p1}&period2={p2}&interval=1d", 30))
            res = data["chart"]["result"][0]
            closes = res["indicators"]["quote"][0]["close"]
            out = {}
            for ts, c in zip(res["timestamp"], closes):
                if c is not None:
                    out[dt.datetime.fromtimestamp(ts, dt.timezone.utc).date()] = float(c)
            if out:
                return out
        except Exception as e:  # noqa: BLE001 - any failure falls through to the next source
            log(f"  benchmark source {host} unavailable ({type(e).__name__})")
    if cfg.get("stooq"):
        try:
            text = http_get(f"https://stooq.com/q/d/l/?s={urllib.parse.quote(cfg['stooq'])}&i=d", 30).decode()
            out = {}
            for line in text.splitlines()[1:]:
                parts = line.split(",")
                if len(parts) >= 5 and parse_date(parts[0]) and num(parts[4]):
                    out[parse_date(parts[0])] = num(parts[4])
            if out:
                return out
        except Exception as e:  # noqa: BLE001
            log(f"  benchmark source stooq unavailable ({type(e).__name__})")
    return {}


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
def build(doc, config, previous, notes, expected_account, mask_key):
    st = single_statement(doc, expected_account)
    rets = daily_returns(st)

    # index levels, starting when the account first has money in it
    dates, levels, navs = [], [], {}
    level = None
    for d, end, r in rets:
        if end is not None:
            navs[d] = end
        if level is None:
            if end and end > 0:
                level = 100.0
                dates.append(d)
                levels.append(level)
            continue
        if r is not None:
            level *= (1 + r)
        dates.append(d)
        levels.append(round(level, 1))
    if len(dates) < 2:
        fail("Not enough history yet to draw a chart (need at least two days with money in the account).")
    as_of = dates[-1]

    # keep history older than this statement's window from the previous run
    prev_hist = (previous or {}).get("history") or {}
    if previous and not previous.get("sample") and prev_hist.get("dates"):
        pd_ = [parse_date(x) for x in prev_hist["dates"]]
        pmap = dict(zip(pd_, prev_hist.get("portfolio") or []))
        if dates[0] in pmap and pd_[0] < dates[0]:
            k = pmap[dates[0]] / levels[0]
            older = [(d, v) for d, v in zip(pd_, prev_hist["portfolio"]) if d < dates[0]]
            levels = [v for _, v in older] + [round(v * k, 1) for v in levels]
            dates = [d for d, _ in older] + dates

    # benchmark
    bcfg = config.get("benchmark", {})
    bench_series = fetch_benchmark(bcfg, dates[0]) if bcfg else {}
    bench = None
    if bench_series:
        al = align(bench_series, dates)
        first = next((v for v in al if v), None)
        if first:
            bench = [round(100 * (v if v else first) / first, 4) for v in al]
    elif prev_hist.get("benchmark") and len(prev_hist.get("dates", [])) == len(dates):
        bench = prev_hist["benchmark"]
        log("  kept the previous benchmark series")

    # holdings
    held = positions(st, config)
    if not held and any(abs(r or 0) > 0.001 for _, _, r in rets[-5:]):
        fail("The account is moving with the market but the report has no holdings, so nothing was published. "
             "Edit the Flex Query and add the Open Positions section with Summary and all fields ticked.")
    nav_end = navs.get(as_of) or sum(p["value_base"] for p in held.values()) or 1.0
    prev_prices, prev_days = {}, {}
    if previous and not previous.get("sample") and previous.get("asOf") == as_of.isoformat():
        prev_days = {h["ticker"]: h.get("dayChangePct") for h in previous.get("holdings", [])}  # re-run, same day
    if previous and not previous.get("sample") and previous.get("asOf") and parse_date(previous["asOf"]) and parse_date(previous["asOf"]) < as_of:
        prev_prices = {h["ticker"]: h.get("price") for h in previous.get("holdings", [])}
    sectors, names = config.get("sectors", {}), config.get("names", {})
    all_trades = trades(st)
    first_buy = {}
    for t in all_trades:
        if t["side"] == "BUY":
            first_buy.setdefault(t["symbol"], t["date"])
    holdings, other_w, invested_w = [], 0.0, 0.0
    for sym, p in held.items():
        w = p["pct"] if p["pct"] else 100 * p["value_base"] / nav_end
        invested_w += w
        w *= mask(sym, mask_key)
        if p.get("excluded"):
            other_w += w
            continue
        h = {
            "ticker": sym, "name": names.get(sym) or nice_name(p.get("desc"), sym),
            "sector": sectors.get(sym, "Unclassified"), "currency": p.get("currency") or "",
            "price": round(p["mark"], 4) if p.get("mark") is not None else None,
            "weight": round(w),
            "returnPct": round((p["mark"] / p["cost"] - 1) * 100) if p.get("mark") and p.get("cost") else None,
            "dayChangePct": prev_days.get(sym),
        }
        pp = prev_prices.get(sym)
        if pp and h["price"]:
            h["dayChangePct"] = round((h["price"] / pp - 1) * 100, 2)
        fb = first_buy.get(sym)
        if fb and (as_of - fb).days <= 30:
            h["isNew"] = True
        holdings.append(h)
    holdings.sort(key=lambda h: -h["weight"])
    cash_w = max(0.0, 100.0 - invested_w)

    # trade log with weights before and after, walking back from today's positions
    pos = {s: p["qty"] for s, p in held.items()}
    log_rows = []
    for t in sorted(all_trades, key=lambda t: t["date"], reverse=True):
        after = pos.get(t["symbol"], 0.0)
        signed = t["qty"] if t["side"] == "BUY" else -t["qty"]
        before = after - signed
        pos[t["symbol"]] = before
        nav_d = navs.get(t["date"]) or next((navs[d] for d in sorted(navs) if d >= t["date"]), None)
        to_w = (lambda q: round(max(0.0, q) * t["price"] * t["fx"] / nav_d * 100 * mask(t["symbol"], mask_key))) if nav_d else (lambda q: None)
        if t["side"] == "BUY":
            action = "Buy" if before <= 1e-9 else "Add"
        else:
            action = "Sell" if after <= 1e-9 else "Trim"
        row = {"date": t["date"].isoformat(), "action": action, "ticker": t["symbol"], "price": round(t["price"], 4),
               "currency": t["currency"], "weightBefore": to_w(before), "weightAfter": to_w(after)}
        if t["side"] == "SELL" and t["pnl"]:
            proceeds = t["qty"] * t["price"]
            if proceeds - t["pnl"] > 0:
                row["realizedReturnPct"] = round(t["pnl"] / (proceeds - t["pnl"]) * 100)
        note = notes.get(f"{row['date']}:{row['ticker']}")
        if note:
            row["note"] = note
        log_rows.append(row)
        if len(log_rows) >= int(config.get("maxTrades", 50)):
            break

    inception = config.get("inception")
    if not inception and previous and not previous.get("sample"):
        inception = previous.get("inception")
    inception = inception or dates[0].isoformat()

    return {
        "sample": False,
        "syncedAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "asOf": as_of.isoformat(),
        "inception": inception,
        "baseCurrency": st.get("currency") or next((el.get("currency") for el in st.iter("ChangeInNAV") if el.get("currency")), ""),
        "showDollarAmounts": False,
        "cashWeight": round(cash_w),
        "otherWeight": round(other_w),
        "holdings": holdings,
        "trades": log_rows,
        "history": {
            "benchmarkName": bcfg.get("name", "Benchmark") if bench else None,
            "dates": [d.isoformat() for d in dates],
            "portfolio": levels,
            "benchmark": bench,
        },
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--xml", help="read a saved Flex statement instead of calling IBKR")
    ap.add_argument("--out", default=OUT_PATH)
    args = ap.parse_args()

    config = load_json(CONFIG_PATH, {})
    notes = load_json(NOTES_PATH, {})
    previous = load_json(args.out, None)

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
    data = build(doc, config, previous, notes, os.environ.get("IBKR_ACCOUNT_ID", ""), token)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1)
        f.write("\n")
    log(f"Wrote {os.path.relpath(args.out, ROOT)}: {len(data['holdings'])} holdings, {len(data['trades'])} trades, "
        f"{len(data['history']['dates'])} days of history (as of {data['asOf']}).")


if __name__ == "__main__":
    main()
