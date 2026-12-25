/* Front page: create an account, sign in, and show where an account stands. */
(function () {
  "use strict";
  var IR = window.IRAccess, $ = function (id) { return document.getElementById(id); };
  var query = window.location.search, next = (/[?&]next=([a-z]+)/.exec(query) || [])[1], target = IR.page(next);
  var STATUS = {
    pending: ["Your account is ready", "Your subscription isn't active yet. Online payment is coming soon. We'll email you with pricing and switch on your access, then you can sign in here."],
    paused: ["Your subscription is paused", "To start it again, email admin@inflection-research.com."],
    device_limit: ["This account is already on two devices", "Each subscription works on two devices. To replace one, email admin@inflection-research.com."]
  };
  var ERRORS = {
    exists: "That email already has an account. Use Sign in instead.", invalid: "Check your name and email address.",
    weak_password: "Choose a longer or less common password, with at least 8 characters.", too_many: "Too many tries. Wait an hour, then try again.",
    invalid_credentials: "That email and password don't match. Try again.", over_request_rate_limit: "Too many tries. Wait a few minutes, then try again."
  };

  function say(el, text, kind) { el.textContent = text; el.className = "code-msg" + (kind ? " " + kind : ""); }
  function problem(e) { return ERRORS[e && e.code] || "We couldn't reach the sign-in service. Check your connection and try again."; }

  var tabs = [[$("tabJoin"), $("join")], [$("tabCode"), $("signin")]], bar = document.querySelector(".tabs");
  function show(i, focus) {
    bar.hidden = false; $("status").hidden = true;
    tabs.forEach(function (t, k) { t[0].setAttribute("aria-selected", String(k === i)); t[0].tabIndex = k === i ? 0 : -1; t[1].hidden = k !== i; });
    if (focus) tabs[i][1].querySelector("input").focus();
  }
  tabs.forEach(function (t, i) {
    t[0].addEventListener("click", function () { show(i, true); });
    t[0].addEventListener("keydown", function (e) { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); show(1 - i); tabs[1 - i][0].focus(); } });
  });
  window.addEventListener("hashchange", function () { if (window.location.hash === "#signin") show(1, true); });

  function route(s) {  // open the site, or explain why it can't open yet
    if (s.state === "active") { window.location.replace(target); return; }
    var text = STATUS[s.state];
    if (!text) { show(1); return; }
    bar.hidden = true; $("why").hidden = true; tabs.forEach(function (t) { t[1].hidden = true; });
    $("statusTitle").textContent = text[0] + (s.state === "pending" && s.first_name ? ", " + s.first_name : "");
    $("statusText").textContent = text[1]; $("status").hidden = false; $("status").focus();
  }
  $("statusOut").addEventListener("click", function () { IR.signOut().then(function () { show(1, true); }); });

  function invalid(form, names) {
    var bad = null;
    names.forEach(function (n) { var el = form[n]; if (n !== "password") el.value = el.value.trim(); var ok = el.checkValidity(); el.setAttribute("aria-invalid", String(!ok)); if (!ok && !bad) bad = el; });
    if (bad) bad.focus();
    return bad;
  }
  function busy(form, on, label) { var b = form.querySelector(".btn"); if (on) b.dataset.label = b.textContent; b.disabled = on; b.textContent = on ? label : b.dataset.label; }

  $("join").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, msg = $("joinMsg"), bad = invalid(f, ["first", "last", "email", "password"]);
    if (bad) { say(msg, !bad.value ? "Fill in every box to continue." : bad.name === "password" ? ERRORS.weak_password : "Check your email address.", "err"); return; }
    if (!IR.storageWorks()) { say(msg, "Your browser is blocking site data. Allow it for this site and try again.", "err"); return; }
    say(msg, ""); busy(f, true, "Creating your account…");
    IR.signUp({ first: f.first.value, last: f.last.value, email: f.email.value, password: f.password.value, website: f.website.value })
      .then(function () { return IR.signIn(f.email.value, f.password.value); })
      .then(function (s) { f.reset(); route(s); }, function (err) { say(msg, problem(err), "err"); })
      .then(function () { busy(f, false); });
  });

  $("signin").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, msg = $("signMsg");
    if (invalid(f, ["email", "password"])) { say(msg, "Enter your email and password.", "err"); return; }
    if (!IR.storageWorks()) { say(msg, "Your browser is blocking site data. Allow it for this site and try again.", "err"); return; }
    say(msg, ""); busy(f, true, "Signing in…");
    IR.signIn(f.email.value, f.password.value)
      .then(function (s) { f.password.value = ""; route(s); }, function (err) { say(msg, problem(err), "err"); })
      .then(function () { busy(f, false); });
  });

  show(window.location.hash === "#signin" ? 1 : 0);
  if (next) $("why").hidden = false;
  if (/[?&]offline=1/.test(query)) { show(1); say($("signMsg"), "We couldn't check your sign-in. Check your connection and try again.", "err"); }
  else IR.check().then(function (s) { if (s.state !== "signed_out") route(s); }, function () {});
})();
