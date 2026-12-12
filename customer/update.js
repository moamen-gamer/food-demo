/* ==========================================================================
   تنبيه "فيه نسخة جديدة من التطبيق"
   - بيظهر جوه التطبيق المثبّت بس (standalone) — في المتصفح العادي مش بيظهر خالص
   - بيقارن نسخة التطبيق (?v=) بالنسخة المنشورة في version.json
   - لو النسخة المنشورة مش أحدث: البار بيتشال حتى لو كان ظاهر قبل كده
   - الضغط على «نزّل التحديث» أو الإغلاق بيخفي البار ويفتكر الإخفاء لنفس النسخة
   ========================================================================== */
(function () {
  "use strict";

  var VERSION_FILE = "version.json";
  var APP_PATH = (function () {
    var p = location.pathname || "/";
    return p.replace(/[^\/]*$/, "") || "/";
  })();
  var DISMISS_KEY = "af_app_update_dismissed_v1:" + APP_PATH;

  function param(name) {
    try {
      var m = new RegExp("[?&]" + name + "=([^&]+)").exec(location.search || "");
      return m ? decodeURIComponent(m[1]) : "";
    } catch (e) { return ""; }
  }

  function isInstalled() {
    try {
      if (navigator.standalone === true) return true;
      if (/^android-app:\/\//i.test(document.referrer || "")) return true;
      var mm = window.matchMedia;
      if (!mm) return false;
      return mm("(display-mode: standalone)").matches ||
             mm("(display-mode: fullscreen)").matches ||
             mm("(display-mode: minimal-ui)").matches;
    } catch (e) { return false; }
  }

  function bar() { return document.getElementById("appUpdate"); }
  function hide() { var b = bar(); if (b) b.hidden = true; }

  function parts(v) {
    return String(v || "").split(/[^0-9]+/).filter(function (x) { return x !== ""; }).map(Number);
  }
  function newer(site, app) {
    var a = parts(site), b = parts(app);
    var n = Math.max(a.length, b.length);
    for (var i = 0; i < n; i++) {
      var x = a[i] || 0, y = b[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }
  function dismissed(v) {
    try { return localStorage.getItem(DISMISS_KEY) === v; } catch (e) { return false; }
  }
  function remember(v) {
    try { localStorage.setItem(DISMISS_KEY, v); } catch (e) {}
  }

  var appVersion = param("v") || param("appv") || "";
  if (!isInstalled() || !appVersion) { hide(); return; }

  function show(info, siteVersion) {
    var b = bar();
    if (!b) return;
    var link = b.querySelector("[data-update-link]");
    var apk = info.url || info.apkUrl || "";
    if (link) {
      if (apk) link.href = apk;
      link.addEventListener("click", function () {
        hide();
        remember(siteVersion);
      });
    }
    b.hidden = false;
    var close = b.querySelector("[data-update-close]");
    if (close) {
      close.addEventListener("click", function () {
        hide();
        remember(siteVersion);
      });
    }
  }

  fetch(VERSION_FILE + "?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (info) {
      if (!info) return;
      var siteVersion = info.version || info.appVersion || "";
      if (!siteVersion) return;
      if (!newer(siteVersion, appVersion)) { hide(); return; }
      if (dismissed(siteVersion)) { hide(); return; }
      show(info, siteVersion);
    })
    .catch(function () {});
})();
