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
  var DISMISS_KEY = "af_app_update_dismissed_v1";

  function param(name) {
    try {
      var m = new RegExp("[?&]" + name + "=([^&]+)").exec(location.search || "");
      return m ? decodeURIComponent(m[1]) : "";
    } catch (e) { return ""; }
  }

  /* بنقرا appv الأول، وبعدين v — عشان يشتغل مع أي اسم يتفق عليه فريق التطبيق */
  var appVersion = param("appv") || param("v") || "";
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

  function show(info) {
    var bar = document.getElementById("appUpdate");
    if (!bar) return;
    var link = bar.querySelector("[data-update-link]");
    if (link && info.apkUrl) link.href = info.apkUrl;
    bar.hidden = false;
    var close = bar.querySelector("[data-update-close]");
    if (close) {
      close.addEventListener("click", function () {
        bar.hidden = true;
        remember(info.appVersion || appVersion);
      });
    }
  }

  fetch(VERSION_FILE + "?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (info) {
      if (!info || !info.appVersion) return;
      if (dismissed(info.appVersion)) return;
      if (!newer(info.appVersion, appVersion)) return;
      show(info);
    })
    .catch(function () {});
})();
