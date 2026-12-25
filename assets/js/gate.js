/* Front door: subscribe requests, and sign-in with an access code. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var next = (/[?&]next=([a-z]+)/.exec(window.location.search) || [])[1];
  var target = window.IRAccess.page(next);
  if (window.IRAccess.signedIn()) { window.location.replace(target); return; }

  function say(el, text, kind) { el.textContent = text; el.className = "code-msg" + (kind ? " " + kind : ""); }

  // Subscribe / Sign in switch
  var tabs = [[$("tabJoin"), $("join")], [$("tabCode"), $("signin")]];
  function show(i, focus) {
    tabs.forEach(function (t, k) { t[0].setAttribute("aria-selected", String(k === i)); t[0].tabIndex = k === i ? 0 : -1; t[1].hidden = k !== i; });
    if (focus) tabs[i][1].querySelector("input").focus();
  }
  tabs.forEach(function (t, i) {
    t[0].addEventListener("click", function () { show(i, true); });
    t[0].addEventListener("keydown", function (e) { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); show(1 - i); tabs[1 - i][0].focus(); } });
  });
  show(window.location.hash === "#signin" ? 1 : 0);
  window.addEventListener("hashchange", function () { if (window.location.hash === "#signin") show(1, true); });
  if (next) $("why").hidden = false;

  // Subscribe: until online payment is live, this prepares an email. Nothing is stored or sent by the site.
  $("join").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, bad = null;
    [f.first, f.last, f.email].forEach(function (el) {
      el.value = el.value.trim();
      var ok = el.checkValidity(); el.setAttribute("aria-invalid", String(!ok)); if (!ok && !bad) bad = el;
    });
    if (bad) { say($("joinMsg"), bad === f.email && f.email.value ? "Check your email address." : "Fill in your name and email.", "err"); bad.focus(); return; }
    var text = "Hi Inflection Research,\n\nI'd like to subscribe.\n\nFirst name: " + f.first.value + "\nLast name: " + f.last.value + "\nEmail: " + f.email.value + "\n";
    window.location.href = "mailto:admin@inflection-research.com?subject=" + encodeURIComponent("Subscription request") + "&body=" + encodeURIComponent(text);
    say($("joinMsg"), "Your email app should open with your request. Press send to finish. If nothing opened, write to admin@inflection-research.com.", "ok");
  });

  // Sign in with a code
  var input = $("code"), msg = $("codeMsg"), box = $("codeBox");
  input.addEventListener("input", function () { box.classList.remove("bad"); say(msg, ""); });
  $("signin").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!input.value.replace(/[^a-z0-9]/gi, "")) { say(msg, "Enter your access code to continue.", "err"); input.focus(); return; }
    var result = window.IRAccess.signIn(input.value);
    if (result) {
      box.classList.add("ok"); say(msg, "Code accepted. Opening the page…", "ok");
      setTimeout(function () { window.location.replace(target); }, 700);
    } else if (result === null) {
      say(msg, "That code is right, but your browser is blocking site data. Allow it for this site and try again.", "err");
    } else {
      box.classList.remove("bad"); void box.offsetWidth; box.classList.add("bad");
      say(msg, "That code isn't valid. Check it and try again.", "err"); input.select();
    }
  });
})();
