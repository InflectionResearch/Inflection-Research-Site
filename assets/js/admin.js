/* Members page: lists accounts and switches access on or off. The database refuses these calls for anyone but an admin. */
(function () {
  "use strict";
  var IR = window.IRAccess, rows = document.getElementById("rows"), count = document.getElementById("count");
  var LABEL = { pending: "Waiting", active: "Active", paused: "Paused" };
  function cell(tr, text) { var td = document.createElement("td"); td.textContent = text; tr.appendChild(td); return td; }
  function day(v) { return new Date(v).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" }); }
  function button(td, text, main, fn) {
    var b = document.createElement("button"); b.type = "button"; b.textContent = text; b.className = "row-btn" + (main ? " main" : ""); td.appendChild(b);
    b.addEventListener("click", function () { b.disabled = true; fn().then(load, function () { b.disabled = false; count.textContent = "That didn't save. Try again."; }); });
  }
  function load() {
    return IR.admin("members").then(function (list) {
      var waiting = list.filter(function (m) { return m.status === "pending" && m.password_set; }).length;
      count.textContent = list.length + (list.length === 1 ? " account" : " accounts") + (waiting ? ", " + waiting + " waiting for access" : "");
      rows.textContent = "";
      list.sort(function (a, b) { return (b.status === "pending") - (a.status === "pending"); }).forEach(function (m) {
        var tr = document.createElement("tr"); rows.appendChild(tr);
        cell(tr, (m.first_name + " " + m.last_name).trim() || "No name"); cell(tr, m.email); cell(tr, (m.plan === "yearly" ? "Yearly" : m.plan === "monthly" ? "Monthly" : "None yet") + ({ active: ", paid", past_due: ", payment late", canceled: ", cancelled" }[m.stripe_status] || "")); cell(tr, day(m.created_at));
        cell(tr, m.devices.length ? m.devices.map(function (d) { return d.label || "Device"; }).join(", ") : "None yet");
        var st = cell(tr, ""), chip = document.createElement("span"); chip.className = "chip " + m.status; chip.textContent = m.is_admin ? "You (owner)" : m.status === "pending" && !m.password_set ? "Unfinished" : LABEL[m.status]; st.appendChild(chip);
        var act = cell(tr, ""); if (m.is_admin) return;
        if (m.status === "active") button(act, "Pause", false, function () { return IR.admin("set_status", { member: m.id, new_status: "paused" }); });
        else button(act, "Give access", true, function () { return IR.admin("set_status", { member: m.id, new_status: "active" }); });
        if (m.devices.length) button(act, "Reset devices", false, function () { return IR.admin("reset_devices", { member: m.id }); });
      });
    });
  }
  IR.ready.then(function (me) { return me && me.is_admin ? load() : null; }).catch(function () { count.textContent = "The member list couldn't load. Refresh the page to try again."; });
})();
