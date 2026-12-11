/* ==========================================================================
   Egypt Mart — شاشة البداية (تظهر مرة واحدة في الجلسة)
   - نفس الحركة جوه تطبيق الأندرويد لأن التطبيق بيعرض نفس الموقع
   - بتحترم تقليل الحركة: لو المستخدم مفعّل reduced-motion مش بتظهر خالص
   - مش بتظهر على اللينكات العميقة (مطعم/طلبات/حساب) — بس على البداية
   ========================================================================== */
(function () {
  "use strict";

  var KEY = "af_splash_v1";
  var HOLD = 2050;      /* مدة الشاشة قبل ما تختفي */
  var OUT = 380;        /* مدة التلاشي */

  var el = document.getElementById("splash");
  if (!el) return;

  function reduced() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
    catch (e) { return false; }
  }
  function seen() {
    try { return sessionStorage.getItem(KEY) === "1"; } catch (e) { return false; }
  }
  function markSeen() {
    try { sessionStorage.setItem(KEY, "1"); } catch (e) {}
  }
  /* أي هاش غير البداية = لينك عميق، منعرضهاش */
  function deepLink() {
    var h = String(location.hash || "").replace(/^#\/?/, "").trim();
    if (!h) return false;
    return !/^home(\/|$)/.test(h);
  }

  function kill() {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  var timer = null;
  function finish() {
    if (!el || el.classList.contains("is-out")) return;
    if (timer) { clearTimeout(timer); timer = null; }
    el.classList.add("is-out");
    markSeen();
    setTimeout(kill, OUT);
  }

  if (reduced() || seen() || deepLink()) { kill(); return; }

  el.addEventListener("click", finish);
  el.addEventListener("touchstart", finish, { passive: true });
  el.addEventListener("keydown", finish);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" || e.key === "Enter" || e.key === " ") finish();
  });

  /* لو التبويب اتخفي (المستخدم ساب الصفحة) نقفلها بدل ما تفضل معلقة */
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) finish();
  });

  timer = setTimeout(finish, HOLD);
})();
