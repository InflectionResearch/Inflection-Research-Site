/* Portfolio page: renders data/portfolio.json (written on weekday mornings by scripts/ibkr_sync.py). */
(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SECTOR_ORDER = ["Technology", "Financials", "Consumer", "Communication", "Energy", "Health Care", "Industrials", "Materials", "Real Estate", "Utilities", "Consumer Staples"];
  var CUR = { USD: "$", CAD: "C$", EUR: "€", GBP: "£" };
  var LINE = [["var(--ix1)", ""], ["var(--ix2)", "7 3"], ["var(--ix3)", "2 3"], ["var(--ix4)", "9 3 2 3"]];
  var NS = "http://www.w3.org/2000/svg";
  var D, ROWS, sortKey = "weight", sortDir = "desc";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function sign(v) { v = r1(v); return v > 0 ? "+" : v < 0 ? "−" : ""; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function pct(v) { return isNum(v) ? sign(v) + Math.abs(v).toFixed(1) + "%" : "–"; }
  function share(v) { return isNum(v) ? v.toFixed(1) + "%" : "–"; }
  function pts(v) { return isNum(v) ? sign(v) + Math.abs(v).toFixed(1) + " pts" : "–"; }
  function fixed(v, d) { return isNum(v) ? v.toFixed(d) : "–"; }
  function cls(v) { v = isNum(v) ? r1(v) : v; return !isNum(v) ? "" : v > 0 ? "up" : v < 0 ? "down" : ""; }
  function money(v, cur) { return isNum(v) ? (CUR[cur] || (cur ? cur + " " : "$")) + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–"; }
  function cap(v, cur) {
    if (!isNum(v)) return "–";
    var u = v >= 1e12 ? [1e12, "T"] : v >= 1e9 ? [1e9, "B"] : [1e6, "M"], n = v / u[0];
    return (CUR[cur] || "$") + n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2) + u[1];
  }
  function parseD(s) { var p = s.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function fmtD(dt, noYear) { return MONTHS[dt.getUTCMonth()] + " " + dt.getUTCDate() + (noYear ? "" : ", " + dt.getUTCFullYear()); }
  function minus(a, b) { return isNum(a) && isNum(b) ? r1(a) - r1(b) : null; }  // so the columns add up as shown
  function el(name, attrs, parent) { var e = document.createElementNS(NS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function niceStep(span, target) { var raw = span / target, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
  function key(s) { return '<svg viewBox="0 0 26 8" aria-hidden="true"><line x1="0" x2="26" y1="4" y2="4" stroke="' + s.color + '" stroke-width="' + (s.me ? 3.5 : 2) + '" stroke-dasharray="' + s.dash + '"/></svg>'; }

  function renderHero() {
    var r = D.returns.portfolio, spx = D.returns.indexes.filter(function (x) { return x.key === "sp500"; })[0], inc = parseD(D.inception);
    function stat(k, v, extra) { return '<div class="stat' + (extra ? " span2" : "") + '"><div class="k">' + k + '</div><div class="v' + (extra ? " lead" : "") + '">' + v + "</div></div>"; }
    $("#heroStats").innerHTML = stat("Since inception · " + MONTHS[inc.getUTCMonth()] + " " + inc.getUTCFullYear(), pct(r.since), true) +
      stat("YTD", pct(r.ytd)) + (spx ? stat("vs S&amp;P 500", pts(minus(r.since, spx.since))) : "") +
      stat("Beta", fixed(D.beta, 2)) + stat("Positions", D.holdings.length);
    $("#asOf").textContent = "Prices as of " + fmtD(parseD(D.asOf)) + " close";
  }

  function renderReturns() {
    var R = D.returns, pf = R.portfolio, year = parseD(D.asOf).getUTCFullYear(), inc = parseD(D.inception);
    var years = Object.keys(pf.years).sort(), pending = !years.length;
    var cols = [{ t: "YTD " + year, get: function (x) { return x.ytd; } }];
    if (pending) cols.push({ t: "1Y (" + year + ")", wait: true });
    years.forEach(function (y) { cols.push({ t: "1Y (" + y + ")", get: function (x) { return x.years[y]; } }); });
    cols.push({ t: "Since " + fmtD(inc), get: function (x) { return x.since; } });
    $("#returns thead").innerHTML = '<tr><th scope="col">&nbsp;</th>' + cols.map(function (c) { return '<th scope="col">' + c.t + '</th><th scope="col" class="diff">Difference</th>'; }).join("") + "</tr>";
    function row(name, x, me) {
      return '<tr class="' + (me ? "me" : "") + '"><td>' + esc(name) + "</td>" + cols.map(function (c) {
        if (c.wait) return '<td class="pending">' + (me ? "After Dec 31" : "–") + '</td><td class="diff pending">–</td>';
        var v = c.get(x), d = me ? null : minus(c.get(pf), v);
        return '<td class="num ' + cls(v) + '">' + pct(v) + '</td><td class="num diff ' + cls(d) + '">' + pts(d) + "</td>";
      }).join("") + "</tr>";
    }
    $("#returns tbody").innerHTML = row("Inflection portfolio", pf, true) + R.indexes.map(function (x) { return row(x.name, x, false); }).join("");
    var part = inc.getUTCMonth() || inc.getUTCDate() > 5 ? "The portfolio started on " + fmtD(inc) + ", so all " + inc.getUTCFullYear() + " figures, for the portfolio and the indexes, begin that day. " : "";
    $("#retFine").textContent = part + "Portfolio returns are time-weighted, in Canadian dollars. Index returns are price only, without dividends, in each index's own currency.";
  }

  function renderChart(id, startDate) {
    var svg = $("#" + id + "Chart"), box = $("#" + id + "Box"), tip = $("#" + id + "Tip"), H0 = D.history;
    var W = box.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    var i0 = 0;
    H0.dates.forEach(function (d, i) { if (d <= startDate) i0 = i; });
    var dates = H0.dates.slice(i0).map(parseD), n = dates.length;
    function rebase(arr) {
      var a = arr.slice(i0), base = a.filter(isNum)[0];
      return a.map(function (v) { return isNum(v) ? (v / base - 1) * 100 : null; });
    }
    var series = D.returns.indexes.map(function (x, k) { return { name: x.name, v: rebase(H0.indexes[x.key]), color: LINE[k % 4][0], dash: LINE[k % 4][1] }; });
    var mine = { name: "Portfolio", v: rebase(H0.portfolio), color: "var(--s-port)", dash: "", me: true };
    var all = [mine].concat(series);
    var flat = [0].concat.apply([0], all.map(function (s) { return s.v.filter(isNum); }));
    var lo = Math.min.apply(null, flat), hi = Math.max.apply(null, flat), step = niceStep(hi - lo || 1, 5);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    var L = 6, R = 62, T = 12, B = 26;
    function x(k) { return L + (W - L - R) * k / Math.max(1, n - 1); }
    function y(v) { return T + (H - T - B) * (hi - v) / (hi - lo); }
    svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.innerHTML = "";
    for (var v = lo; v <= hi + 1e-9; v += step) {
      var z = Math.abs(v) < 1e-9;
      el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), "class": z ? "zero" : "grid" }, svg);
      el("text", { x: W - R + 8, y: y(v) + 4 }, svg).textContent = pct(v);
    }
    var ticks = Math.max(2, Math.min(6, n, Math.floor((W - L - R) / 110)));
    for (var k = 0; k < ticks; k++) {
      var i = Math.round(k * (n - 1) / (ticks - 1));
      el("text", { x: x(i), y: H - 6, "text-anchor": k === 0 ? "start" : k === ticks - 1 ? "end" : "middle" }, svg).textContent =
        n > 400 ? MONTHS[dates[i].getUTCMonth()] + " ’" + String(dates[i].getUTCFullYear()).slice(2) : fmtD(dates[i], true);
    }
    series.concat([mine]).forEach(function (s) {
      var d = "", pen = false;
      s.v.forEach(function (val, j) { if (!isNum(val)) { pen = false; return; } d += (pen ? "L" : "M") + x(j).toFixed(1) + "," + y(val).toFixed(1); pen = true; });
      el("path", { d: d, fill: "none", stroke: s.color, "stroke-width": s.me ? 3 : 1.6, "stroke-dasharray": s.dash, "stroke-linejoin": "round" }, svg);
    });
    el("circle", { cx: x(n - 1), cy: y(mine.v[n - 1]), r: 4.5, fill: mine.color, stroke: "var(--surface)", "stroke-width": 2 }, svg);
    var cross = el("line", { y1: T, y2: H - B, stroke: "var(--line-strong)", "stroke-width": 1, visibility: "hidden" }, svg);
    function show(j) {
      cross.setAttribute("visibility", j == null ? "hidden" : "visible");
      tip.hidden = j == null;
      if (j == null) return;
      cross.setAttribute("x1", x(j)); cross.setAttribute("x2", x(j));
      tip.innerHTML = '<div class="d">' + fmtD(dates[j]) + "</div>" + all.map(function (s) {
        return '<div class="r"><span>' + key(s) + esc(s.name) + '</span><span class="num">' + pct(s.v[j]) + "</span></div>";
      }).join("");
      var w = tip.offsetWidth, left = x(j) + 14 + w > W ? x(j) - 14 - w : x(j) + 14;
      tip.style.left = Math.max(0, left) + "px"; tip.style.top = "8px";
    }
    var hit = el("rect", { x: L, y: 0, width: Math.max(0, W - L - R), height: H, fill: "transparent" }, svg);
    function move(ev) { var p = ev.clientX - svg.getBoundingClientRect().left; show(Math.max(0, Math.min(n - 1, Math.round((p - L) / (W - L - R) * (n - 1))))); }
    hit.addEventListener("pointermove", move); hit.addEventListener("pointerdown", move);
    hit.addEventListener("pointerleave", function () { show(null); });
    $("#" + id + "Legend").innerHTML = all.map(function (s) { return '<span class="' + (s.me ? "me" : "") + '">' + key(s) + esc(s.name) + ' <span class="num">' + pct(s.v[n - 1]) + "</span></span>"; }).join("");
  }
  function renderCharts() {
    var year = parseD(D.asOf).getUTCFullYear(), inc = parseD(D.inception), base = new Date(inc.getTime() - 864e5).toISOString().slice(0, 10);
    var first = inc.getUTCFullYear() === year;
    $("#ytdNote").textContent = (first ? fmtD(inc) : "January 1") + " to " + fmtD(parseD(D.asOf)) + (first ? ", from the day the portfolio started" : "");
    $("#sinceNote").textContent = "Everything measured from " + fmtD(inc) + " to " + fmtD(parseD(D.asOf));
    renderChart("ytd", first ? base : (year - 1) + "-12-31"); renderChart("since", base);
  }

  function renderHoldings() {
    var max = Math.max.apply(null, ROWS.map(function (r) { return r.weight; }).concat([1]));
    var rows = ROWS.slice().sort(function (a, b) {
      var p = a[sortKey], q = b[sortKey];
      if (!isNum(p) || !isNum(q)) return isNum(p) ? -1 : isNum(q) ? 1 : 0;  // blanks always last
      return sortDir === "desc" ? q - p : p - q;
    });
    $("#holdings tbody").innerHTML = rows.map(function (r) {
      return '<tr><td><span class="tk">' + esc(r.t) + "</span>" + (r.isNew ? '<span class="new">New</span>' : "") + '<span class="nm">' + esc(r.name) + '</span></td><td class="left">' + esc(r.sector) + "</td>" +
        '<td><span class="wbar"><i style="width:' + (r.weight / max * 40).toFixed(1) + 'px"></i><span class="num">' + share(r.weight) + "</span></span></td>" +
        '<td class="num">' + money(r.avg, r.cur) + '</td><td class="num">' + money(r.usd, "USD") + '</td><td class="num">' + money(r.px, r.cur) + '</td><td class="num ' + cls(r.ret) + '">' + pct(r.ret) + "</td>" +
        '<td class="num">' + fixed(r.beta, 2) + '</td><td class="num">' + (isNum(r.pe) ? r.pe.toFixed(1) + "x" : "–") + '</td><td class="num">' + fixed(r.peg, 2) + '</td><td class="num">' + cap(r.cap, r.capCur) + '</td><td class="num">' + pct(r.high) + "</td></tr>";
    }).join("");
    function foot(name, w) { return "<tr><td>" + name + '</td><td></td><td class="num">' + share(w) + '</td><td colspan="9"></td></tr>'; }
    $("#holdings tfoot").innerHTML = foot("Cash", D.cashWeight) + (D.otherWeight > 0 ? foot("Other holdings", D.otherWeight) : "");
    document.querySelectorAll("#holdings th button").forEach(function (b) { b.dataset.dir = b.dataset.k === sortKey ? sortDir : ""; });
  }

  function renderAlloc() {
    var by = {};
    ROWS.forEach(function (r) { (by[r.sector] = by[r.sector] || { w: 0, t: [] }); by[r.sector].w += r.weight; by[r.sector].t.push(r.t); });
    var names = SECTOR_ORDER.filter(function (s) { return by[s]; }).concat(Object.keys(by).filter(function (s) { return SECTOR_ORDER.indexOf(s) < 0; }));
    var items = names.map(function (s, i) { return { name: s, w: by[s].w, t: by[s].t, fill: 'style="background:' + (i < 6 ? "var(--c" + (i + 1) + ")" : "var(--s-bench)") + '"' }; });
    if (D.otherWeight > 0) items.push({ name: "Other holdings", w: D.otherWeight, t: [], fill: 'style="background:var(--s-bench)"' });
    $("#stack").innerHTML = items.map(function (it) { return '<div style="flex:' + it.w + '" title="' + esc(it.name) + " " + share(it.w) + '"><div ' + it.fill.replace('style="', 'style="height:100%;') + "></div></div>"; }).join("") +
      '<div class="cash-fill" style="flex:' + D.cashWeight + '" title="Cash ' + share(D.cashWeight) + '"></div>';
    $("#allocList").innerHTML = items.map(function (it) {
      return '<li><span class="sw" ' + it.fill + "></span><span>" + esc(it.name) + '<span class="tks">' + it.t.map(esc).join(" · ") + '</span></span><span class="num">' + share(it.w) + "</span></li>";
    }).join("") + '<li><span class="sw cash-fill"></span><span>Cash</span><span class="num">' + share(D.cashWeight) + "</span></li>";
  }

  function renderTrades() {
    if (!D.trades.length) { $("#trades").innerHTML = '<li class="trade"><div></div><div class="tmeta">No trades in the last 12 months.</div></li>'; return; }
    $("#trades").innerHTML = D.trades.map(function (tr) {
      var d = parseD(tr.date), a = String(tr.action).toLowerCase(), wb = tr.weightBefore, wa = tr.weightAfter;
      var size = a === "sell" ? "Closed position" : a === "buy" ? (isNum(wa) ? "New · " + share(wa) + " weight" : "New position") : isNum(wa) && isNum(wb) ? share(wb) + " → " + share(wa) : "";
      var real = isNum(tr.realizedReturnPct) ? (size ? " · " : "") + '<span class="' + cls(tr.realizedReturnPct) + '">' + pct(tr.realizedReturnPct) + " realized</span>" : "";
      return '<li class="trade"><div class="tdate"><b>' + fmtD(d, true) + "</b>" + d.getUTCFullYear() + "</div><div>" +
        '<div class="tline"><span class="act ' + esc(a) + '">' + esc(tr.action) + '</span><span class="tk">' + esc(tr.ticker) + '</span><span class="tmeta num">@ ' + money(tr.price, tr.currency) + "</span></div>" +
        (size || real ? '<div class="tmeta" style="margin-top:4px">' + size + real + "</div>" : "") + (tr.note ? '<p class="tnote">' + esc(tr.note) + "</p>" : "") + "</div></li>";
    }).join("");
  }

  function boot(data) {
    D = data;
    ROWS = D.holdings.map(function (h) {
      return { t: h.ticker, name: h.name, sector: h.sector || "Other", cur: h.currency, weight: h.weight, avg: h.avgPrice, px: h.price, ret: h.returnPct,
        usd: h.avgPriceUsd, beta: h.beta, pe: h.forwardPE, peg: h.peg, cap: h.marketCap, capCur: h.marketCapCurrency, high: h.fromHighPct, isNew: h.isNew };
    });
    $("#sampleNotice").hidden = !D.sample;
    renderHero(); renderReturns(); renderHoldings(); renderAlloc(); renderTrades(); renderCharts();
    $("#holdings thead").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-k]"); if (!b) return;
      if (sortKey === b.dataset.k) sortDir = sortDir === "desc" ? "asc" : "desc"; else { sortKey = b.dataset.k; sortDir = "desc"; }
      renderHoldings();
    });
    var rz; window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(renderCharts, 80); });
  }

  if (!window.IRAccess || !window.IRAccess.signedIn()) return;
  fetch("../data/portfolio.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(boot)
    .catch(function () {
      $("#asOf").textContent = "Portfolio data is temporarily unavailable";
      document.querySelector(".pf-grid").insertAdjacentHTML("afterbegin", '<p class="load-error">The portfolio couldn\'t load right now. Refresh the page in a minute.</p>');
    });
})();
