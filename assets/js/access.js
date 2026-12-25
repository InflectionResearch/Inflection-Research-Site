/* Member accounts (Supabase). Used by every page.
   The key below is meant to be public. What a visitor may read is decided by the database:
   only an active member, on one of their two registered devices, can load members' data. */
(function () {
  "use strict";
  var URL_ = "https://zudjyrrlapsttirjmadr.supabase.co", KEY = "sb_publishable_L-rUpJtHFTzX1brO3HqY-g_ucSFpuE0";
  var PAGES = { home: "home/", research: "research/", portfolio: "portfolio/", about: "about/", contact: "contact/", admin: "admin/" };
  var client = window.supabase.createClient(URL_, KEY, { auth: { storageKey: "ir_session", detectSessionInUrl: false } });

  function get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { if (v == null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  try { window.localStorage.removeItem("ir_access"); } catch (e) { /* old access codes */ }

  function device() {
    var id = get("ir_device");
    if (!id) { id = window.crypto.randomUUID(); set("ir_device", id); }
    return id;
  }
  function deviceLabel() {
    var ua = navigator.userAgent;
    var b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
    var o = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "";
    return b + (o ? " on " + o : "");
  }
  function remember(s) { set("ir_member", s && s.state === "active" ? JSON.stringify({ admin: !!s.is_admin, billing: !!s.billing }) : null); return s; }

  function call(name, body, token) {
    var headers = { "Content-Type": "application/json", apikey: KEY };
    if (token) headers.Authorization = "Bearer " + token;
    return fetch(URL_ + "/functions/v1/" + name, { method: "POST", headers: headers, body: JSON.stringify(body) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok) { var e = new Error(name); e.code = b.error || "server"; throw e; } return b; });
    });
  }

  var IR = window.IRAccess = {
    storageWorks: function () { var ok = set("ir_test", "1"); set("ir_test", null); return ok; },
    page: function (name) { return Object.prototype.hasOwnProperty.call(PAGES, name) ? PAGES[name] : PAGES.home; },
    // What the last check said, so pages open without a flash. Never used to protect data.
    hint: function () { try { return get("ir_session") ? JSON.parse(get("ir_member")) : null; } catch (e) { return null; } },
    // {state: signed_out | pending | ended | paused | device_limit | active, first_name, is_admin, billing; id, plan and password_set while pending or ended}. Rejects if the check couldn't run.
    check: function () {
      return client.auth.getSession().then(function (r) {
        if (!r.data.session) { if (r.error && r.error.name === "AuthRetryableFetchError") throw r.error; return { state: "signed_out" }; }
        return client.rpc("open_session", { device: device(), device_label: deviceLabel() }).then(function (a) {
          if (a.error) { if (a.status === 401) return { state: "signed_out" }; throw a.error; }
          return a.data;
        });
      }).then(remember);
    },
    signIn: function (email, password) { return client.auth.signInWithPassword({ email: email, password: password }).then(function (r) { if (r.error) throw r.error; return IR.check(); }); },
    // Step 1: name and email. The server creates the account and signs this browser in.
    signUp: function (details) {
      return call("signup", details).then(function (t) { return client.auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token }); })
        .then(function (r) { if (r.error) throw r.error; return IR.check(); });
    },
    choosePlan: function (plan) { return client.rpc("choose_plan", { new_plan: plan }).then(function (r) { if (r.error) throw r.error; }); },
    // Last step: works once per account, then signs in again with the new password.
    firstPassword: function (email, password) {
      return client.auth.getSession().then(function (r) { return call("first-password", { password: password }, r.data.session && r.data.session.access_token); })
        .then(function () { return IR.signIn(email, password); });
    },
    signOut: function () { remember(null); return client.auth.signOut({ scope: "local" }).catch(function () {}).then(function () { set("ir_session", null); }); },
    document: function (name) { return client.rpc("get_document", { doc: name }).then(function (r) { if (r.error) throw r.error; return r.data; }); },
    admin: function (action, args) { return client.rpc("admin_" + action, args || {}).then(function (r) { if (r.error) throw r.error; return r.data; }); },
    // Members-only pages start hidden, and open once the member is confirmed.
    require: function (name) {
      var root = document.documentElement, front = "../" + (name === "home" ? "" : "?next=" + name), hint = IR.hint();
      if (hint && (name !== "admin" || hint.admin)) root.classList.remove("locked");
      IR.ready = IR.check().then(function (s) {
        if (s.state !== "active") { window.location.replace(front); return null; }
        if (name === "admin" && !s.is_admin) { window.location.replace("../home/"); return null; }
        root.classList.remove("locked"); return s;
      }, function (e) { if (!hint) window.location.replace(front + (front.indexOf("?") < 0 ? "?" : "&") + "offline=1"); throw e; });
      IR.ready.catch(function () {});
    }
  };
})();
