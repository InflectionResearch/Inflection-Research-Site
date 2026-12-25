/* Login page: checks the access code, then opens the page the visitor asked for. */
(function () {
  "use strict";
  var form = document.getElementById("codeForm");
  if (!form) return;
  var input = document.getElementById("code"), msg = document.getElementById("codeMsg"), box = document.getElementById("codeBox");
  var next = (/[?&]next=([a-z]+)/.exec(window.location.search) || [])[1];
  var target = "../" + window.IRAccess.page(next);

  if (window.IRAccess.signedIn()) { window.location.replace(target); return; }
  function say(text, kind) { msg.textContent = text; msg.className = "code-msg" + (kind ? " " + kind : ""); }
  if (next === "portfolio") say("The portfolio is for members. Enter your code to open it.");

  input.addEventListener("input", function () { box.classList.remove("bad"); say(""); });
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!input.value.replace(/[^a-z0-9]/gi, "")) { say("Enter your access code to continue.", "err"); input.focus(); return; }
    var result = window.IRAccess.signIn(input.value);
    if (result) {
      box.classList.add("ok"); say("Code accepted. Opening the page…", "ok");
      setTimeout(function () { window.location.replace(target); }, 700);
    } else if (result === null) {
      say("That code is right, but your browser is blocking site data. Allow it for this site and try again.", "err");
    } else {
      box.classList.remove("bad"); void box.offsetWidth; box.classList.add("bad");
      say("That code isn't valid. Check it and try again.", "err"); input.select();
    }
  });
})();
