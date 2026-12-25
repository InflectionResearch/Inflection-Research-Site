/* Portfolio page: renders data/portfolio.json (written daily by scripts/ibkr_sync.py).
   The live file holds percentages and prices only; the older sample format with
   share counts and cash is still understood. */
(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SECTOR_ORDER = ["Technology", "Financials", "Consumer", "Communication", "Energy", "Health Care", "Industrials", "Materials", "Real Estate", "Utilities", "Consumer Staples"];
  var CUR = { USD: "$", CAD: "C$", EUR: "€", GBP: "£" };
  var svgNS = "http://www.w3.org/2000/svg";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fmtPct(v, d) { if (!isNum(v)) return "–"; d = d == null ? 1 : d; return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + "%"; }
  function fmtW(v) { return !isNum(v) ? "–" : v > 0 && v < 0.5 ? "<1%" : Math.round(v) + "%"; }
  function fmtUsd(v) { return "$" + Math.round(v).toLocaleString("en-US"); }
  function fmtPx(v, cur) {
    if (!isNum(v)) return "–";
    var sym = CUR[cur] || (cur ? cur + " " : "$");
    return sym + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function cls(v) { return !isNum(v) ? "" : v > 0 ? "up" : v < 0 ? "down" : ""; }
  function parseD(s) { var p = s.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function fmtD(dt, withYear) { return MONTHS[dt.getUTCMonth()] + " " + dt.getUTCDate() + (withYear === false ? "" : ", " + dt.getUTCFullYear()); }
  function el(name, attrs, parent) { var e = document.createElementNS(svgNS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function niceStep(span, target) { var raw = span / target, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }

  var D, S, N, HC, range = "YTD", sortKey = "weight", sortDir = "desc";

  function rangeStart(r) {
    var last = S.dates[N - 1];
    if (r === "ALL") return 0;
    if (r === "YTD") { for (var i = 0; i < N; i++) if (S.dates[i].getUTCFullYear() === last.getUTCFullYear()) return Math.max(0, i - 1); return 0; }
    var days = r === "3M" ? 91 : 365, cut = last.getTime() - days * 864e5;
    for (var j = 0; j < N; j++) if (S.dates[j].getTime() >= cut) return Math.max(0, j - 1);
    return 0;
  }
  function retOver(arr, i0) { return (arr[N - 1] / arr[i0] - 1) * 100; }

  // Normalise either data format into rows with weights in percent.
  function holdingsCalc() {
    var hasShares = D.holdings.some(function (h) { return isNum(h.shares); });
    var rows = D.holdings.map(function (h) {
      var value = hasShares ? h.shares * h.price : null;
      var ret = isNum(h.returnPct) ? h.returnPct : (isNum(h.avgCost) && isNum(h.price) ? (h.price / h.avgCost - 1) * 100 : null);
      return { t: h.ticker, name: h.name, sector: h.sector || "Unclassified", cur: h.currency || "", shares: h.shares, avg: h.avgCost, px: h.price,
        day: isNum(h.dayChangePct) ? h.dayChangePct : null, isNew: !!h.isNew, value: value, ret: ret, weight: h.weight };
    });
    var total = null, cashW = isNum(D.cashWeight) ? D.cashWeight : 0, otherW = isNum(D.otherWeight) ? D.otherWeight : 0;
    if (hasShares) {
      total = rows.reduce(function (a, r) { return a + r.value; }, 0) + (D.cash || 0);
      rows.forEach(function (r) { r.weight = r.value / total * 100; });
      cashW = (D.cash || 0) / total * 100;
    }
    return { rows: rows, total: total, cashW: cashW, otherW: otherW };
  }

  function renderHero() {
    var all = retOver(S.port, 0), ytd = retOver(S.port, rangeStart("YTD"));
    var withDay = HC.rows.filter(function (h) { return isNum(h.day); });
    var day = withDay.length ? withDay.reduce(function (a, h) { return a + h.day * h.weight / 100; }, 0) : null;
    var inc = parseD(D.inception);
    var vs = "";
    if (S.bench) {
      var diff = all - retOver(S.bench, 0);
      vs = '<div class="stat"><div class="k">vs ' + esc(S.benchName) + '</div><div class="v">' + (diff >= 0 ? "+" : "−") + Math.abs(diff).toFixed(1) + " pts</div></div>";
    }
    $("#heroStats").innerHTML =
      '<div class="stat span2"><div class="k">Since inception · ' + MONTHS[inc.getUTCMonth()] + " " + inc.getUTCFullYear() + '</div><div class="v lead">' + fmtPct(all) + "</div></div>" +
      '<div class="stat"><div class="k">YTD</div><div class="v">' + fmtPct(ytd) + "</div></div>" + vs +
      '<div class="stat"><div class="k">Last day</div><div class="v">' + fmtPct(day, 1) + "</div></div>" +
      '<div class="stat"><div class="k">Positions</div><div class="v">' + D.holdings.length + "</div></div>";
    var opts = { timeZone: "America/Vancouver" };
    if (D.asOf) {
      $("#synced").textContent = "Synced from Interactive Brokers · prices as of " + fmtD(parseD(D.asOf)) + " close";
    } else {
      var s = new Date(D.syncedAt);
      $("#synced").textContent = "Synced from Interactive Brokers · " +
        s.toLocaleDateString("en-US", Object.assign({ month: "short", day: "numeric", year: "numeric" }, opts)) + ", " +
        s.toLocaleTimeString("en-US", Object.assign({ hour: "numeric", minute: "2-digit" }, opts)) + " PT";
    }
  }

  function renderChart() {
    var svg = $("#chart"), box = $("#chartBox");
    var W = box.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.innerHTML = "";
    var i0 = rangeStart(range), P = [], B = [];
    for (var i = i0; i < N; i++) {
      P.push((S.port[i] / S.port[i0] - 1) * 100);
      if (S.bench) B.push((S.bench[i] / S.bench[i0] - 1) * 100);
    }
    var n = P.length;
    var lo = Math.min.apply(null, [0].concat(P, B)), hi = Math.max.apply(null, [0].concat(P, B));
    var step = niceStep(hi - lo || 1, 4);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    var padL = 8, padR = 54, padT = 12, padB = 26;
    var x = function (k) { return padL + (W - padL - padR) * k / Math.max(1, n - 1); };
    var y = function (v) { return padT + (H - padT - padB) * (hi - v) / (hi - lo); };

    for (var v = lo; v <= hi + 1e-9; v += step) {
      el("line", { x1: padL, x2: W - padR, y1: y(v), y2: y(v), "class": Math.abs(v) < 1e-9 ? "zero" : "grid" }, svg);
      var t = el("text", { x: W - padR + 8, y: y(v) + 4 }, svg);
      t.textContent = (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(step < 1 ? 1 : 0) + "%";
    }
    var ticks = Math.max(2, Math.min(5, Math.floor((W - padL - padR) / 110)));
    for (var k = 0; k < ticks; k++) {
      var idx = Math.round(k * (n - 1) / (ticks - 1)), d = S.dates[i0 + idx];
      var tx = el("text", { x: x(idx), y: H - 6, "text-anchor": k === 0 ? "start" : k === ticks - 1 ? "end" : "middle" }, svg);
      tx.textContent = range === "ALL" || range === "1Y" ? MONTHS[d.getUTCMonth()] + " ’" + String(d.getUTCFullYear()).slice(2) : fmtD(d, false);
    }
    var defs = el("defs", {}, svg), g = el("linearGradient", { id: "pfill", x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el("stop", { offset: "0%", "stop-color": "var(--s-port)", "stop-opacity": ".2" }, g);
    el("stop", { offset: "100%", "stop-color": "var(--s-port)", "stop-opacity": "0" }, g);
    var path = function (arr) { return arr.map(function (val, j) { return (j ? "L" : "M") + x(j).toFixed(1) + "," + y(val).toFixed(1); }).join(""); };
    el("path", { d: path(P) + "L" + x(n - 1) + "," + y(lo) + "L" + x(0) + "," + y(lo) + "Z", fill: "url(#pfill)" }, svg);
    if (S.bench) el("path", { d: path(B), fill: "none", stroke: "var(--s-bench)", "stroke-width": 2, "stroke-dasharray": "5 4", "stroke-linejoin": "round" }, svg);
    el("path", { d: path(P), fill: "none", stroke: "var(--s-port)", "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    el("circle", { cx: x(n - 1), cy: y(P[n - 1]), r: 4.5, fill: "var(--s-port)", stroke: "var(--surface)", "stroke-width": 2 }, svg);

    var cross = el("line", { y1: padT, y2: H - padB, stroke: "var(--line-strong)", "stroke-width": 1, visibility: "hidden" }, svg);
    var dP = el("circle", { r: 4.5, fill: "var(--s-port)", stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg);
    var dB = S.bench ? el("circle", { r: 4, fill: "var(--s-bench)", stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg) : null;
    var tip = $("#tip");
    function show(j) {
      var vis = j == null ? "hidden" : "visible";
      [cross, dP, dB].forEach(function (e) { if (e) e.setAttribute("visibility", vis); });
      if (j == null) { tip.hidden = true; return; }
      cross.setAttribute("x1", x(j)); cross.setAttribute("x2", x(j));
      dP.setAttribute("cx", x(j)); dP.setAttribute("cy", y(P[j]));
      if (dB) { dB.setAttribute("cx", x(j)); dB.setAttribute("cy", y(B[j])); }
      tip.innerHTML = '<div class="d">' + fmtD(S.dates[i0 + j]) + "</div>" +
        '<div class="r"><span><span class="swatch-line"></span>Portfolio</span><span class="num">' + fmtPct(P[j]) + "</span></div>" +
        (S.bench ? '<div class="r"><span><span class="swatch-line bench"></span>' + esc(S.benchName) + '</span><span class="num">' + fmtPct(B[j]) + "</span></div>" : "");
      tip.hidden = false;
      var tw = tip.offsetWidth, left = x(j) + 14 + tw > W ? x(j) - 14 - tw : x(j) + 14;
      tip.style.left = Math.max(0, left) + "px";
      tip.style.top = Math.max(0, Math.min(y(P[j]), S.bench ? y(B[j]) : y(P[j])) - 10) + "px";
    }
    var hit = el("rect", { x: padL, y: 0, width: Math.max(0, W - padL - padR), height: H, fill: "transparent" }, svg);
    function move(ev) { var r = svg.getBoundingClientRect(); var px = ev.clientX - r.left; show(Math.max(0, Math.min(n - 1, Math.round((px - padL) / (W - padL - padR) * (n - 1))))); }
    hit.addEventListener("pointermove", move);
    hit.addEventListener("pointerdown", move);
    hit.addEventListener("pointerleave", function () { show(null); });

    $("#legend").innerHTML = '<span><span class="swatch-line"></span>Portfolio <span class="num">' + fmtPct(P[n - 1]) + "</span></span>" +
      (S.bench ? '<span><span class="swatch-line bench"></span>' + esc(S.benchName) + ' <span class="num">' + fmtPct(B[n - 1]) + "</span></span>" : "");
  }

  function renderHoldings() {
    var rows = HC.rows.slice();
    var maxW = Math.max.apply(null, rows.map(function (r) { return r.weight; }).concat([1]));
    var key = function (r) { var v = r[sortKey]; return isNum(v) ? v : -Infinity; };
    rows.sort(function (a, b) { return sortDir === "desc" ? key(b) - key(a) : key(a) - key(b); });
    var money = D.showDollarAmounts && HC.total != null && $("#showMoney").checked, hid = money ? "" : " hidden";
    $("#holdings tbody").innerHTML = rows.map(function (r) {
      return "<tr><td><span class=\"tk\">" + esc(r.t) + "</span>" + (r.isNew ? '<span class="new">New</span>' : "") + '<span class="nm">' + esc(r.name) + "</span></td>" +
        '<td><span class="wbar"><i style="width:' + (r.weight / maxW * 56).toFixed(1) + 'px"></i><span class="num">' + fmtW(r.weight) + "</span></span></td>" +
        '<td class="num ' + cls(r.ret) + '">' + fmtPct(r.ret, 0) + "</td>" +
        '<td class="num ' + cls(r.day) + '">' + fmtPct(r.day) + "</td>" +
        '<td class="num money"' + hid + ">" + (isNum(r.shares) ? r.shares : "") + "</td>" +
        '<td class="num money"' + hid + ">" + fmtPx(r.avg, r.cur) + "</td>" +
        '<td class="num money"' + hid + ">" + (isNum(r.value) ? fmtUsd(r.value) : "") + "</td></tr>";
    }).join("");
    var foot = '<tr><td>Cash</td><td class="num">' + fmtW(HC.cashW) + "</td><td></td><td></td>" +
      '<td class="money"' + hid + '></td><td class="money"' + hid + '></td><td class="num money"' + hid + ">" + (money ? fmtUsd(D.cash || 0) : "") + "</td></tr>";
    if (HC.otherW > 0) foot += '<tr><td>Other holdings</td><td class="num">' + fmtW(HC.otherW) + "</td><td></td><td></td>" +
      '<td class="money"' + hid + '></td><td class="money"' + hid + '></td><td class="money"' + hid + "></td></tr>";
    $("#holdings tfoot").innerHTML = foot;
    document.querySelectorAll("#holdings thead .money").forEach(function (th) { th.hidden = !money; });
    $("#holdNote").textContent = money ? "Account value " + fmtUsd(HC.total) + " · Return is versus average cost" : "Weights and returns are rounded · Return is versus average cost";
    document.querySelectorAll("#holdings th button").forEach(function (b) { b.dataset.dir = b.dataset.k === sortKey ? sortDir : ""; });
  }

  function renderAlloc() {
    var by = {};
    HC.rows.forEach(function (r) { (by[r.sector] = by[r.sector] || { w: 0, t: [] }); by[r.sector].w += r.weight; by[r.sector].t.push(r.t); });
    var names = SECTOR_ORDER.filter(function (s) { return by[s]; }).concat(Object.keys(by).filter(function (s) { return SECTOR_ORDER.indexOf(s) < 0; }));
    var items = names.map(function (s, i) { return { name: s, w: by[s].w, t: by[s].t, color: i < 6 ? "var(--c" + (i + 1) + ")" : "var(--s-bench)" }; });
    var extra = HC.otherW > 0 ? '<div style="flex:' + HC.otherW + ';background:var(--s-bench)" title="Other holdings ' + fmtW(HC.otherW) + '"></div>' : "";
    $("#stack").innerHTML = items.map(function (it) { return '<div style="flex:' + it.w + ';background:' + it.color + '" title="' + esc(it.name) + " " + fmtW(it.w) + '"></div>'; }).join("") + extra +
      '<div class="cash-fill" style="flex:' + HC.cashW + '" title="Cash ' + fmtW(HC.cashW) + '"></div>';
    $("#allocList").innerHTML = items.map(function (it) {
      return '<li><span class="sw" style="background:' + it.color + '"></span><span>' + esc(it.name) + '<span class="tks">' + it.t.map(esc).join(" · ") + '</span></span><span class="num">' + fmtW(it.w) + "</span></li>";
    }).join("") +
      (HC.otherW > 0 ? '<li><span class="sw" style="background:var(--s-bench)"></span><span>Other holdings</span><span class="num">' + fmtW(HC.otherW) + "</span></li>" : "") +
      '<li><span class="sw cash-fill"></span><span>Cash</span><span class="num">' + fmtW(HC.cashW) + "</span></li>";
  }

  function renderTrades() {
    var money = D.showDollarAmounts && $("#showMoney").checked;
    if (!D.trades.length) { $("#trades").innerHTML = '<li class="trade"><div></div><div class="tmeta">No trades in the last 12 months.</div></li>'; return; }
    $("#trades").innerHTML = D.trades.map(function (tr) {
      var d = parseD(tr.date), a = String(tr.action).toLowerCase();
      var wb = tr.weightBefore, wa = tr.weightAfter, size = "";
      if (isNum(wa) && isNum(wb)) {
        size = a === "sell" ? "Closed position" : a === "buy" ? "New · " + fmtW(wa) + " weight" : fmtW(wb) + " → " + fmtW(wa);
      } else if (a === "sell") { size = "Closed position"; }
      else if (a === "buy") { size = "New position"; }
      var qty = money && isNum(tr.quantity) ? " · " + Math.abs(tr.quantity) + " sh" : "";
      var realized = isNum(tr.realizedReturnPct) ? (size ? " · " : "") + '<span class="' + cls(tr.realizedReturnPct) + '">' + fmtPct(tr.realizedReturnPct, 0) + " realized</span>" : "";
      var meta = size + realized;
      return '<li class="trade"><div class="tdate"><b>' + MONTHS[d.getUTCMonth()] + " " + d.getUTCDate() + "</b>" + d.getUTCFullYear() + "</div><div>" +
        '<div class="tline"><span class="act ' + esc(a) + '">' + esc(tr.action) + '</span><span class="tk">' + esc(tr.ticker) + '</span><span class="tmeta num">@ ' + fmtPx(tr.price, tr.currency) + qty + "</span></div>" +
        (meta ? '<div class="tmeta" style="margin-top:4px">' + meta + "</div>" : "") +
        (tr.note ? '<p class="tnote">' + esc(tr.note) + "</p>" : "") + "</div></li>";
    }).join("");
  }

  function boot(data) {
    D = data;
    var h = data.history || {};
    var bench = Array.isArray(h.benchmark) && h.benchmark.length === h.dates.length && h.benchmark.every(isNum) ? h.benchmark : null;
    S = { dates: h.dates.map(parseD), port: h.portfolio, bench: bench, benchName: h.benchmarkName || "S&P 500" };
    N = S.dates.length;
    HC = holdingsCalc();
    $("#sampleNotice").hidden = !data.sample;
    $("#moneySwitch").hidden = !(data.showDollarAmounts && HC.total != null);
    renderHero(); renderHoldings(); renderAlloc(); renderTrades(); renderChart();

    $("#ranges").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      range = b.dataset.r;
      document.querySelectorAll("#ranges button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      renderChart();
    });
    document.querySelector("#holdings thead").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-k]"); if (!b) return;
      if (sortKey === b.dataset.k) sortDir = sortDir === "desc" ? "asc" : "desc"; else { sortKey = b.dataset.k; sortDir = "desc"; }
      renderHoldings();
    });
    $("#showMoney").addEventListener("change", function () { renderHoldings(); renderTrades(); });
    var rz; window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(renderChart, 80); });
  }

  fetch("../data/portfolio.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(boot)
    .catch(function () {
      $("#synced").textContent = "Portfolio data is temporarily unavailable";
      document.querySelector(".pf-grid").insertAdjacentHTML("afterbegin", '<p class="load-error">The portfolio couldn\'t load right now. Refresh the page in a minute.</p>');
    });
})();
