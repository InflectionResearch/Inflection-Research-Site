"""Public market data for the portfolio page: index levels, beta, sectors, 52-week highs.

Everything here comes from Yahoo Finance's public endpoints and is optional: if
a lookup fails the page leaves that cell blank and the next run tries again.
"""
import datetime as dt
import http.cookiejar
import json
import re
import time
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (compatible; InflectionResearchSync/2.0; +https://inflection-research.com)"
_jar = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_jar))
_crumb = None

SECTORS = {
    "technology": "Technology", "financial services": "Financials", "financial": "Financials", "healthcare": "Health Care",
    "consumer cyclical": "Consumer", "consumer defensive": "Consumer Staples", "communication services": "Communication",
    "basic materials": "Materials", "energy": "Energy", "industrials": "Industrials", "real estate": "Real Estate",
    "utilities": "Utilities",
}
US_EXCHANGES = {"NMS", "NYQ", "NGM", "NCM", "ASE", "PCX", "BTS"}
SUFFIX = {"TSE": ".TO", "VENTURE": ".V", "AEQLIT": ".NE", "AEQNEO": ".NE", "NEOE": ".NE", "AEQNEOE": ".NE", "PURE": ".CN", "CSE": ".CN"}


def _get(url, timeout=25):
    with _opener.open(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def _json(path):
    err = None
    for host in ("query1", "query2"):
        try:
            return json.loads(_get(f"https://{host}.finance.yahoo.com{path}"))
        except Exception as e:  # noqa: BLE001 - try the other host, then report
            err = e
            time.sleep(0.5)
    raise err


def chart(symbol, start=None, interval="1d", span=None):
    """({date: close}, {date: high}, meta), closes adjusted for splits."""
    if start:
        q = f"period1={int(dt.datetime.combine(start, dt.time(), dt.timezone.utc).timestamp())}&period2={int(time.time()) + 86400}"
    else:
        q = f"range={span}"
    res = _json(f"/v8/finance/chart/{urllib.parse.quote(symbol)}?{q}&interval={interval}")["chart"]["result"][0]
    quote, off = res["indicators"]["quote"][0], res["meta"].get("gmtoffset", 0)
    closes, highs = {}, {}
    for ts, c, h in zip(res.get("timestamp") or [], quote["close"], quote["high"]):
        d = dt.datetime.fromtimestamp(ts + off, dt.timezone.utc).date()
        if c is not None:
            closes[d] = float(c)
        if h is not None:
            highs[d] = float(h)
    return closes, highs, res["meta"]


def _search(q):
    return _json(f"/v1/finance/search?q={urllib.parse.quote(q)}&quotesCount=10&newsCount=0").get("quotes", [])


def listing_symbol(ticker, currency, exchange):
    t = ticker.strip().replace(" ", "-").replace(".", "-")
    if currency == "CAD":
        return t + SUFFIX.get((exchange or "").upper(), ".TO")
    return t


def is_cdr(desc):
    return bool(re.search(r"\bCDR\b", (desc or "").upper()))


def _company(desc):
    d = re.sub(r"\bCDR\b.*$", "", (desc or "").upper())
    d = re.sub(r"[^A-Z0-9&. ]", " ", d)
    d = re.sub(r"\b(INC|CORP|CORPORATION|CO|LTD|PLC|CLASS [A-C]|CL [A-C]|CAD HEDGED|HEDGED)\b\.?", " ", d)
    return " ".join(d.split())


def identify(ticker, currency, exchange, desc, isin):
    """{yahoo, underlying, sector} for one holding. CDRs map to the US company behind them."""
    out = {"yahoo": listing_symbol(ticker, currency, exchange)}
    if is_cdr(desc):
        name, hit = _company(desc), None
        first = name.split()[0] if name else ticker
        for q in (name, ticker, first):  # full company name, then the ticker, then the first word
            found = [r for r in _search(q) if r.get("quoteType") == "EQUITY" and r.get("exchange") in US_EXCHANGES
                     and first in f"{r.get('longname', '')} {r.get('shortname', '')}".upper()]
            found.sort(key=lambda r: r.get("symbol") != ticker)  # prefer the same ticker when it's offered
            if found:
                hit = found[0]
                break
        if hit:
            out["underlying"] = hit["symbol"]
    else:
        quotes = _search(out["yahoo"])
        hit = next((q for q in quotes if q.get("symbol") == out["yahoo"]), None)
        if not hit and isin:
            hit = next(iter(_search(isin)), None)
        out["underlying"] = out["yahoo"]
    if hit:
        if hit.get("quoteType") in ("ETF", "MUTUALFUND"):
            out["sector"] = "Funds"
        else:
            out["sector"] = SECTORS.get((hit.get("sector") or "").strip().lower())
    if not out.get("sector") and out.get("underlying"):
        try:
            c = crumb()
            prof = _json(f"/v10/finance/quoteSummary/{urllib.parse.quote(out['underlying'])}?modules=assetProfile&crumb={urllib.parse.quote(c)}")
            out["sector"] = SECTORS.get(prof["quoteSummary"]["result"][0]["assetProfile"].get("sector", "").lower())
        except Exception:  # noqa: BLE001
            pass
    return out


def crumb():
    global _crumb
    if not _crumb:
        try:
            _get("https://fc.yahoo.com/")
        except Exception:  # noqa: BLE001 - this address answers 404 but sets the cookie
            pass
        c = _json_text("/v1/test/getcrumb")
        if not c or "<" in c or len(c) > 40:
            raise ValueError("no crumb")
        _crumb = c
    return _crumb


def _json_text(path):
    for host in ("query1", "query2"):
        try:
            return _get(f"https://{host}.finance.yahoo.com{path}").strip()
        except Exception:  # noqa: BLE001
            continue
    return ""


def quotes(symbols):
    """{symbol: quote} with forward P/E and market cap."""
    q = _json(f"/v7/finance/quote?symbols={urllib.parse.quote(','.join(symbols))}&crumb={urllib.parse.quote(crumb())}")
    return {r["symbol"]: r for r in q["quoteResponse"]["result"]}


def growth(symbol):
    """Expected earnings growth for the next fiscal year, in percent (the furthest forecast Yahoo publishes)."""
    r = _json(f"/v10/finance/quoteSummary/{urllib.parse.quote(symbol)}?modules=earningsTrend&crumb={urllib.parse.quote(crumb())}")
    for t in r["quoteSummary"]["result"][0]["earningsTrend"]["trend"]:
        if t.get("period") == "+1y":
            g = (t.get("growth") or {}).get("raw")
            return g * 100 if g is not None else None
    return None


def us_ratio(cdr, underlying, buys):
    """US share price per $1 of CDR price for a list of (quantity, date, price) purchases.

    Each purchase is matched to the US stock's close that day, shifted by how far the
    purchase price was from the CDR's own close.
    """
    start = min(d for _, d, _ in buys) - dt.timedelta(days=10)
    us, ca = chart(underlying, start=start)[0], chart(cdr, start=start)[0]
    cost = usd = 0.0
    for qty, day, price in buys:
        close = next((us[d] for d in sorted(us, reverse=True) if d <= day), None)
        if close is None:
            return None
        move = price / ca[day] if ca.get(day) else 1.0
        cost += qty * price
        usd += qty * close * (move if 0.85 < move < 1.15 else 1.0)
    return usd / cost if cost else None


def weekly_returns(symbol, end):
    closes, _, _ = chart(symbol, start=end - dt.timedelta(days=735))
    weeks = {}
    for d in sorted(closes):
        if d <= end:
            weeks[d.isocalendar()[:2]] = closes[d]
    keys = sorted(weeks)
    return {k: weeks[k] / weeks[p] - 1 for p, k in zip(keys, keys[1:])}


def beta(stock, market, minimum=40):
    """Slope of weekly stock returns on weekly market returns."""
    keys = [k for k in stock if k in market]
    if len(keys) < minimum:
        return None
    x, y = [market[k] for k in keys], [stock[k] for k in keys]
    mx, my = sum(x) / len(x), sum(y) / len(y)
    var = sum((a - mx) ** 2 for a in x)
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / var if var else None
