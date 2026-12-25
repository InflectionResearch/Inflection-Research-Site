import json, sys, urllib.parse, urllib.request
sys.path.insert(0, "scripts")
import market
T = ["UBER","HOOD","AMZN","BE","MSFT","NVDA","CLS","FA","MRVL","SEZL","SOFI","PRL.TO","HPS-A.TO"]
c = urllib.parse.quote(market.crumb())
raw = lambda x: x.get("raw") if isinstance(x, dict) else x
for t in T:
    q = urllib.parse.quote(t)
    try:
        r = market._json(f"/v10/finance/quoteSummary/{q}?modules=earningsTrend,defaultKeyStatistics,financialData&crumb={c}")["quoteSummary"]["result"][0]
        tr = {x["period"]: (raw(x.get("growth")), raw(x["earningsEstimate"].get("avg")), raw(x["earningsEstimate"].get("numberOfAnalysts")), x.get("endDate")) for x in r["earningsTrend"]["trend"]}
        print(t, "TREND", tr, "| peg", raw(r["defaultKeyStatistics"].get("pegRatio")), "fwdPE", raw(r["defaultKeyStatistics"].get("forwardPE")), "fwdEPS", raw(r["defaultKeyStatistics"].get("forwardEps")))
    except Exception as e: print(t, "TREND fail", repr(e)[:120])
    try:
        ts = market._json(f"/ws/fundamentals-timeseries/v1/finance/timeseries/{q}?symbol={q}&type=trailingPegRatio,quarterlyPegRatio,trailingForwardPeRatio&period1=1735689600&period2=1798761600&crumb={c}")
        print(t, "TS", [(k, [(p["asOfDate"], raw(p["reportedValue"])) for p in v if p][-2:]) for s in ts["timeseries"]["result"] for k, v in s.items() if isinstance(v, list) and k.lower().endswith("ratio")])
    except Exception as e: print(t, "TS fail", repr(e)[:120])
    if "." not in t:
        try:
            req = urllib.request.Request(f"https://api.nasdaq.com/api/analyst/{t}/peg-ratio", headers={"User-Agent": market.UA, "Accept": "application/json"})
            print(t, "NASDAQ", json.dumps(json.loads(urllib.request.urlopen(req, timeout=15).read())["data"])[:700])
        except Exception as e: print(t, "NASDAQ fail", repr(e)[:120])
