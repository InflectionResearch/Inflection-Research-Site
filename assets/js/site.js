/* Shared site behaviour: mobile menu, copy-to-clipboard, footer year. */
(function () {
  "use strict";
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); toggle.focus(); }
    });
  }

  var signin = document.querySelector(".nav-signin"), member = window.IRAccess && window.IRAccess.hint();
  if (signin && window.IRAccess && (member || document.documentElement.classList.contains("locked") || window.IRAccess.ready)) {
    signin.textContent = "Sign out";
    signin.addEventListener("click", function (e) {
      e.preventDefault(); window.IRAccess.signOut().then(function () { window.location.href = signin.getAttribute("href"); });
    });
  }
  var links = document.querySelectorAll(".site-footer ul");
  if (member && member.billing && links.length) {
    var item = document.createElement("li"), bill = document.createElement("a"); bill.textContent = "Manage billing";
    bill.href = "https://billing.stripe.com/p/login/aFa00kfsMgJob6O0Tcf7i00"; item.appendChild(bill); links[links.length - 1].appendChild(item);
  }
  if (signin && member && member.admin) {
    var link = document.createElement("a"); link.href = signin.getAttribute("href") + "admin/"; link.textContent = "Members";
    if (/\/admin\/$/.test(window.location.pathname)) link.setAttribute("aria-current", "page");
    signin.parentNode.insertBefore(link, signin);
  }

  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var text = btn.getAttribute("data-copy"), label = btn.textContent;
      function done(msg) { btn.textContent = msg; setTimeout(function () { btn.textContent = label; }, 1800); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done("Copied"); }, function () { done(text); });
      } else { done(text); }
    });
  });

  document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
})();
