/* Subscription page: choose a plan, then a password. Payment will slot in after the plan once Stripe is connected. */
(function () {
  "use strict";
  var IR = window.IRAccess, $ = function (id) { return document.getElementById(id); }, me = null;
  var PLANS = { monthly: ["Monthly plan", "$29.99 USD a month"], yearly: ["Yearly plan", "$269.91 USD a year"] };
  var ERRORS = { weak_password: "Choose a longer or less common password, with at least 8 characters.", signed_out: "Your sign-up timed out. Go back to the first page and enter your email again." };
  var plan = $("plan"), pass = $("pass"), done = $("done");

  function say(el, text) { el.textContent = text; el.className = "code-msg" + (text ? " err" : ""); }
  function show(part, focus) {
    [plan, pass, done].forEach(function (p) { p.hidden = p !== part; });
    $("main").hidden = false; window.scrollTo(0, 0);
    if (focus) (part === pass ? pass.password : part === done ? done : plan.querySelector("input:checked")).focus();
  }
  function busy(form, on, label) { var b = form.querySelector(".btn"); if (on) b.dataset.label = b.textContent; b.disabled = on; b.textContent = on ? label : b.dataset.label; }
  function finish(focus) {
    $("doneTitle").textContent = "You're signed up" + (me.first_name ? ", " + me.first_name : "");
    $("doneName").textContent = PLANS[me.plan][0]; $("donePrice").textContent = PLANS[me.plan][1]; $("doneEmail").textContent = me.email;
    show(done, focus);
  }
  function step(focus) {
    if (me.plan) plan.querySelector("[value=" + me.plan + "]").checked = true;
    if (!me.plan) show(plan, focus);
    else if (!me.password_set) { pass.email.value = me.email; show(pass, focus); }
    else finish(focus);
  }

  plan.addEventListener("submit", function (e) {
    e.preventDefault();
    var choice = plan.plan.value; say($("planMsg"), ""); busy(plan, true, "Saving…");
    IR.choosePlan(choice).then(function () { me.plan = choice; step(true); }, function () { say($("planMsg"), "That didn't save. Check your connection and try again."); })
      .then(function () { busy(plan, false); });
  });
  pass.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!pass.password.checkValidity()) { say($("passMsg"), ERRORS.weak_password); pass.password.focus(); return; }
    say($("passMsg"), ""); busy(pass, true, "Finishing…");
    IR.firstPassword(me.email, pass.password.value).then(function (s) {
      pass.reset(); if (s.state !== "pending") { window.location.replace("../"); return; }
      me = s; step(true);
    }, function (err) {
      if (err.code === "already_set") { window.location.replace("../#signin"); return; }
      say($("passMsg"), ERRORS[err.code] || "That didn't save. Check your connection and try again.");
    }).then(function () { busy(pass, false); });
  });
  document.querySelectorAll("[data-back]").forEach(function (b) { b.addEventListener("click", function () { show(plan, true); }); });
  $("out").addEventListener("click", function () { IR.signOut().then(function () { window.location.href = "../"; }); });

  IR.check().then(function (s) {
    if (s.state !== "pending") { window.location.replace(s.state === "active" ? "../home/" : "../"); return; }
    me = s; step(false);
  }, function () { window.location.replace("../?offline=1"); });
})();
