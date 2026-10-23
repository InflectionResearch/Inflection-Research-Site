/* Portfolio page: renders data/portfolio.json (written by the IBKR sync job). */
(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SECTOR_ORDER = ["Technology", "Financials", "Consumer", "Communication", "Energy", "Health Care", "Industrials", "Materials", "Real Estate", "Utilities", "Consumer Staples"];
  var svgNS = "http://www.w3.org/2000/svg";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmtPct(v, d) { d = d == null ? 1 : d; return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + "%"; }
  function fmtUsd(v) { return "$" + Math.round(v).toLocaleString("en-US"); }
  function fmtPx(v) { return "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function cls(v) { return v > 0 ? "up" : v < 0 ? "down" : ""; }
  function parseD(s) { var p = s.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function fmtD(dt, withYear) { return MONTHS[dt.getUTCMonth()] + " " + dt.getUTCDate() + (withYear === false ? "" : ", " + dt.getUTCFullYear()); }
  function el(name, attrs, parent) { var e = document.createElementNS(svgNS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function niceStep(span, target) { var raw = span / target, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }

  var D, S, N, range = "YTD", sortKey = "weight", sortDir = "desc";

  function rangeStart(r) {
    var last = S.dates[N - 1];
    if (r === "ALL") return 0;
    if (r === "YTD") { for (var i = 0; i < N; i++) if (S.dates[i].getUTCFullYear() === last.getUTCFullYear()) return Math.max(0, i - 1); return 0; }
    var days = r === "3M" ? 91 : 365, cut = last.getTime() - days * 864e5;
    for (var j = 0; j < N; j++) if (S.dates[j].getTime() >= cut) return Math.max(0, j - 1);
    return 0;
  }
  function retOver(arr, i0) { return (arr[N - 1] / arr[i0] - 1) * 100; }

  function holdingsCalc() {
    var rows = D.holdings.map(function (h) {
      return { t: h.ticker, name: h.name, sector: h.sector, shares: h.shares, avg: h.avgCost, px: h.price, day: h.dayChangePct || 0, isNew: !!h.isNew, value: h.shares * h.price, ret: (h.price / h.avgCost - 1) * 100 };
    });
    var invested = rows.reduce(function (a, r) { return a + r.value; }, 0), total = invested + (D.cash || 0);
    rows.forEach(function (r) { r.weight = r.value / total * 100; });
    return { rows: rows, total: total };
  }

  function renderHero() {
    var all = retOver(S.port, 0), allB = retOver(S.bench, 0), ytd = retOver(S.port, rangeStart("YTD"));
    var day = holdingsCalc().rows.reduce(function (a, h) { return a + h.day * h.weight / 100; }, 0);
    var inc = parseD(D.inception), diff = all - allB;
    $("#heroStats").innerHTML =
      '<div class="stat span2"><div class="k">Since inception · ' + MONTHS[inc.getUTCMonth()] + " " + inc.getUTCFullYear() + '</div><div class="v lead">' + fmtPct(all) + "</div></div>" +
      '<div class="stat"><div class="k">YTD</div><div class="v">' + fmtPct(ytd) + "</div></div>" +
      '<div class="stat"><div class="k">vs ' + esc(S.benchName) + '</div><div class="v">' + (diff >= 0 ? "+" : "−") + Math.abs(diff).toFixed(1) + " pts</div></div>" +
      '<div class="stat"><div class="k">Today</div><div class="v">' + fmtPct(day, 2) + "</div></div>" +
      '<div class="stat"><div class="k">Positions</div><div class="v">' + D.holdings.length + "</div></div>";
    var s = new Date(D.syncedAt), opts = { timeZone: "America/Vancouver" };
    $("#synced").textContent = "Synced from Interactive Brokers · " +
      s.toLocaleDateString("en-US", Object.assign({ month: "short", day: "numeric", year: "numeric" }, opts)) + ", " +
      s.toLocaleTimeString("en-US", Object.assign({ hour: "numeric", minute: "2-digit" }, opts)) + " PT";
  }

  function renderChart() {
    var svg = $("#chart"), box = $("#chartBox");
    var W = box.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.innerHTML = "";
    var i0 = rangeStart(range), P = [], B = [];
    for (var i = i0; i < N; i++) { P.push((S.port[i] / S.port[i0] - 1) * 100); B.push((S.bench[i] / S.bench[i0] - 1) * 100); }
    var n = P.length;
    var lo = Math.min.apply(null, [0].concat(P, B)), hi = Math.max.apply(null, [0].concat(P, B));
    var step = niceStep(hi - lo || 1, 4);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    var padL = 8, padR = 54, padT = 12, padB = 26;
    var x = function (k) { return padL + (W - padL - padR) * k / (n - 1); };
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
    el("path", { d: path(B), fill: "none", stroke: "var(--s-bench)", "stroke-width": 2, "stroke-dasharray": "5 4", "stroke-linejoin": "round" }, svg);
    el("path", { d: path(P), fill: "none", stroke: "var(--s-port)", "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    el("circle", { cx: x(n - 1), cy: y(P[n - 1]), r: 4.5, fill: "var(--s-port)", stroke: "var(--surface)", "stroke-width": 2 }, svg);

    var cross = el("line", { y1: padT, y2: H - padB, stroke: "var(--line-strong)", "stroke-width": 1, visibility: "hidden" }, svg);
    var dP = el("circle", { r: 4.5, fill: "var(--s-port)", stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg);
    var dB = el("circle", { r: 4, fill: "var(--s-bench)", stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg);
    var tip = $("#tip");
    function show(j) {
      var vis = j == null ? "hidden" : "visible";
      [cross, dP, dB].forEach(function (e) { e.setAttribute("visibility", vis); });
      if (j == null) { tip.hidden = true; return; }
      cross.setAttribute("x1", x(j)); cross.setAttribute("x2", x(j));
      dP.setAttribute("cx", x(j)); dP.setAttribute("cy", y(P[j]));
      dB.setAttribute("cx", x(j)); dB.setAttribute("cy", y(B[j]));
      tip.innerHTML = '<div class="d">' + fmtD(S.dates[i0 + j]) + "</div>" +
        '<div class="r"><span><span class="swatch-line"></span>Portfolio</span><span class="num">' + fmtPct(P[j]) + "</span></div>" +
        '<div class="r"><span><span class="swatch-line bench"></span>' + esc(S.benchName) + '</span><span class="num">' + fmtPct(B[j]) + "</span></div>";
      tip.hidden = false;
      var tw = tip.offsetWidth, left = x(j) + 14 + tw > W ? x(j) - 14 - tw : x(j) + 14;
      tip.style.left = Math.max(0, left) + "px";
      tip.style.top = Math.max(0, Math.min(y(P[j]), y(B[j])) - 10) + "px";
    }
    var hit = el("rect", { x: padL, y: 0, width: Math.max(0, W - padL - padR), height: H, fill: "transparent" }, svg);
    function move(ev) { var r = svg.getBoundingClientRect(); var px = ev.clientX - r.left; show(Math.max(0, Math.min(n - 1, Math.round((px - padL) / (W - padL - padR) * (n - 1))))); }
    hit.addEventListener("pointermove", move);
    hit.addEventListener("pointerdown", move);
    hit.addEventListener("pointerleave", function () { show(null); });

    $("#legend").innerHTML = '<span><span class="swatch-line"></span>Portfolio <span class="num">' + fmtPct(P[n - 1]) + "</span></span>" +
      '<span><span class="swatch-line bench"></span>' + esc(S.benchName) + ' <span class="num">' + fmtPct(B[n - 1]) + "</span></span>";
  }

  function renderHoldings() {
    var hc = holdingsCalc(), rows = hc.rows, total = hc.total;
    var maxW = Math.max.apply(null, rows.map(function (r) { return r.weight; }));
    rows.sort(function (a, b) { return sortDir === "desc" ? b[sortKey] - a[sortKey] : a[sortKey] - b[sortKey]; });
    var money = D.showDollarAmounts && $("#showMoney").checked, hid = money ? "" : " hidden";
    $("#holdings tbody").innerHTML = rows.map(function (r) {
      return "<tr><td><span class=\"tk\">" + esc(r.t) + "</span>" + (r.isNew ? '<span class="new">New</span>' : "") + '<span class="nm">' + esc(r.name) + "</span></td>" +
        '<td><span class="wbar"><i style="width:' + (r.weight / maxW * 56).toFixed(1) + 'px"></i><span class="num">' + r.weight.toFixed(1) + "%</span></span></td>" +
        '<td class="num ' + cls(r.ret) + '">' + fmtPct(r.ret) + "</td>" +
        '<td class="num ' + cls(r.day) + '">' + fmtPct(r.day) + "</td>" +
        '<td class="num money"' + hid + ">" + r.shares + "</td>" +
        '<td class="num money"' + hid + ">" + fmtPx(r.avg) + "</td>" +
        '<td class="num money"' + hid + ">" + fmtUsd(r.value) + "</td></tr>";
    }).join("");
    var cashW = (D.cash || 0) / total * 100;
    $("#holdings tfoot").innerHTML = '<tr><td>Cash</td><td class="num">' + cashW.toFixed(1) + "%</td><td></td><td></td>" +
      '<td class="money"' + hid + '></td><td class="money"' + hid + '></td><td class="num money"' + hid + ">" + fmtUsd(D.cash || 0) + "</td></tr>";
    document.querySelectorAll("#holdings thead .money").forEach(function (th) { th.hidden = !money; });
    $("#holdNote").textContent = money ? "Account value " + fmtUsd(total) + " · Return is versus average cost" : "Weights and returns only · Return is versus average cost";
    document.querySelectorAll("#holdings th button").forEach(function (b) { b.dataset.dir = b.dataset.k === sortKey ? sortDir : ""; });
  }

  function renderAlloc() {
    var hc = holdingsCalc(), by = {};
    hc.rows.forEach(function (r) { (by[r.sector] = by[r.sector] || { w: 0, t: [] }); by[r.sector].w += r.weight; by[r.sector].t.push(r.t); });
    var names = SECTOR_ORDER.filter(function (s) { return by[s]; }).concat(Object.keys(by).filter(function (s) { return SECTOR_ORDER.indexOf(s) < 0; }));
    var items = names.map(function (s, i) { return { name: s, w: by[s].w, t: by[s].t, color: i < 6 ? "var(--c" + (i + 1) + ")" : "var(--s-bench)" }; });
    var cashW = (D.cash || 0) / hc.total * 100;
    $("#stack").innerHTML = items.map(function (it) { return '<div style="flex:' + it.w + ';background:' + it.color + '" title="' + esc(it.name) + " " + it.w.toFixed(1) + '%"></div>'; }).join("") +
      '<div class="cash-fill" style="flex:' + cashW + '" title="Cash ' + cashW.toFixed(1) + '%"></div>';
    $("#allocList").innerHTML = items.map(function (it) {
      return '<li><span class="sw" style="background:' + it.color + '"></span><span>' + esc(it.name) + '<span class="tks">' + it.t.map(esc).join(" · ") + '</span></span><span class="num">' + it.w.toFixed(1) + "%</span></li>";
    }).join("") + '<li><span class="sw cash-fill"></span><span>Cash</span><span class="num">' + cashW.toFixed(1) + "%</span></li>";
  }

  function renderTrades() {
    var money = D.showDollarAmounts && $("#showMoney").checked;
    $("#trades").innerHTML = D.trades.map(function (tr) {
      var d = parseD(tr.date), a = String(tr.action).toLowerCase();
      var size = tr.weightAfter === 0 ? "Closed position" : tr.weightBefore === 0 ? "New · " + tr.weightAfter.toFixed(1) + "% weight" : tr.weightBefore.toFixed(1) + "% → " + tr.weightAfter.toFixed(1) + "%";
      var qty = money ? " · " + Math.abs(tr.quantity) + " sh" : "";
      var realized = tr.realizedReturnPct != null ? ' · <span class="' + cls(tr.realizedReturnPct) + '">' + fmtPct(tr.realizedReturnPct) + " realized</span>" : "";
      return '<li class="trade"><div class="tdate"><b>' + MONTHS[d.getUTCMonth()] + " " + d.getUTCDate() + "</b>" + d.getUTCFullYear() + "</div><div>" +
        '<div class="tline"><span class="act ' + esc(a) + '">' + esc(tr.action) + '</span><span class="tk">' + esc(tr.ticker) + '</span><span class="tmeta num">@ ' + fmtPx(tr.price) + qty + "</span></div>" +
        '<div class="tmeta" style="margin-top:4px">' + size + realized + "</div>" +
        (tr.note ? '<p class="tnote">' + esc(tr.note) + "</p>" : "") + "</div></li>";
    }).join("");
  }

  function boot(data) {
    D = data;
    S = { dates: data.history.dates.map(parseD), port: data.history.portfolio, bench: data.history.benchmark, benchName: data.history.benchmarkName || "S&P 500" };
    N = S.dates.length;
    $("#sampleNotice").hidden = !data.sample;
    $("#moneySwitch").hidden = !data.showDollarAmounts;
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
