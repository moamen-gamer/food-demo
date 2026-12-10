/* ==========================================================================
   تنبيه "فيه نسخة جديدة من التطبيق"
   - بيشتغل بس لما الصفحة تتفتح من التطبيق بمعامل نسخة (?appv=1.0.0.9 أو ?v=1.0.0.9)
   - بيقارن نسخة التطبيق بالنسخة اللي في version.json
   - الإخفاء بيتخزن لكل نسخة، فمش بيرجع يظهر تاني بعد ما المستخدم يقفله
   - الزيارة العادية من المتصفح من غير المعامل: مش بيظهر خالص
   ========================================================================== */
(function () {
  "use strict";

  var VERSION_FILE = "version.json";
  /* كل تطبيق على نفس الأوريجن، فالإخفاء لازم يبقى منفصل لكل واحد */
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

  /* العقد مع فريق التطبيق: الرابط بييجي ?v=1.0.1.0 (نسخة التطبيق بأربع أرقام) */
  var appVersion = param("v") || param("appv") || "";
  if (!appVersion) return;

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

  function show(info, siteVersion) {
    var bar = document.getElementById("appUpdate");
    if (!bar) return;
    var link = bar.querySelector("[data-update-link]");
    var apk = info.url || info.apkUrl || "";
    if (link && apk) link.href = apk;
    bar.hidden = false;
    var close = bar.querySelector("[data-update-close]");
    if (close) {
      close.addEventListener("click", function () {
        bar.hidden = true;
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
      if (dismissed(siteVersion)) return;
      if (!newer(siteVersion, appVersion)) return;
      show(info, siteVersion);
    })
    .catch(function () {});
})();
