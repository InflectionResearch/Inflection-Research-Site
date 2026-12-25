import re, sys, urllib.request, urllib.robotparser, html
UA="InflectionResearchSync/2.0 (+https://inflection-research.com)"
def get(u):
    r=urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":UA,"Accept":"text/html,application/json"}),timeout=15); return r.read().decode("utf-8","replace")
S={"finviz":("https://finviz.com/robots.txt",["https://finviz.com/quote.ashx?t=NVDA","https://finviz.com/quote.ashx?t=SEZL"]),
"stockanalysis":("https://stockanalysis.com/robots.txt",["https://stockanalysis.com/stocks/nvda/statistics/","https://stockanalysis.com/stocks/sezl/statistics/","https://stockanalysis.com/quote/tsx/PRL/statistics/","https://stockanalysis.com/quote/tsx/HPS.A/statistics/"]),
"zacks":("https://www.zacks.com/robots.txt",["https://www.zacks.com/stock/quote/NVDA"])}
for n,(rb,us) in S.items():
    try:
        t=get(rb); rp=urllib.robotparser.RobotFileParser(); rp.parse(t.splitlines()); print("P",n,"robots:",[rp.can_fetch(UA,u) for u in us])
    except Exception as e: print("P",n,"robots fail",repr(e)[:100])
    for u in us:
        try:
            t=html.unescape(re.sub(r"\s+"," ",re.sub(r"<[^>]+>"," ",re.sub(r"<script.*?</script>"," ",get(u),flags=re.S))))
            print("P",u,len(t),[t[max(0,m.start()-10):m.end()+60] for m in re.finditer(r"EPS next 5Y|Growth Forecast \(\dY\)|PEG Ratio|PEG|Exp EPS Growth",t)][:6])
        except Exception as e: print("P",u,"fail",repr(e)[:100])
