/* نفس worker الإشعارات اللي في sw.js، بس بالاسم ده بالظبط عن قصد:
   صفحة العميل القديمة كانت بتلغي كل worker على الدومين اسمه مش sw-v10.js،
   وإلغاء التسجيل بيمسح اشتراك الإشعارات. التسجيل ده بيتسجل على scope
   ./push/ وبيحمل اشتراك الإشعارات، فالاسم ده بيخلي الاشتراك ينجو حتى لو
   الجهاز لسه شايل نسخة قديمة من صفحة العميل. */
/* إشعارات تطبيق المطاعم: service worker
   بيستقبل الإشعار من السيرفر ويظهره على شاشة الموبايل حتى لو التطبيق مقفول.
   وكل خطوة بتتسجل في قاعدة البيانات (push_diagnostics) عشان نعرف بالظبط
   الإشعار وصل للجهاز ولا لأ، ولو وصل هل اتعرض ولا الجهاز رفضه. */

var SB = "https://fpbekhovhyivnwioximc.supabase.co";
var KEY = "sb_publishable_gIoGtSamiHU9qWJb__uWCQ_5BUY6XY1";

function diag(kind, extra) {
  var payload = { kind: kind, ua: navigator.userAgent || "", at: new Date().toISOString() };
  if (extra) { for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) payload[k] = extra[k]; } }
  try {
    return fetch(SB + "/rest/v1/rpc/log_push_event", {
      method: "POST",
      headers: { apikey: KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p: payload }),
      keepalive: true
    }).catch(function () {});
  } catch (e) { return Promise.resolve(); }
}

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  var title = d.title || "طلب جديد";
  var opts = {
    body: d.body || "",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: d.tag || "af-order",
    dir: "rtl",
    lang: "ar",
    silent: false,
    data: { url: d.url || "./" }
  };
  /* سطر أول: الإشعار وصل للجهاز فعلًا (قبل أي محاولة عرض) */
  var arrived = diag("push_received", { tag: opts.tag, title: title, url: opts.data.url, permission: (self.Notification && self.Notification.permission) || "?" });
  var shown = self.registration.showNotification(title, opts)
    .then(function () {
      /* بنسأل كروم بعد العرض: هل الإشعار متخزن فعلًا عند الجهاز ولا اترمي؟ */
      return self.registration.getNotifications({ tag: opts.tag }).then(function (list) {
        return diag("shown", { tag: opts.tag, title: title, held: (list || []).length });
      }).catch(function () {
        return diag("shown", { tag: opts.tag, title: title, held: -1 });
      });
    })
    .catch(function (err) {
      return diag("show_failed", { tag: opts.tag, title: title, error: String((err && err.message) || err) });
    });
  e.waitUntil(Promise.all([arrived, shown]));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var target = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(diag("clicked", { url: target }));
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf("/food-demo/admin/") > -1) {
        return c.focus().then(function (cl) { return cl && cl.navigate ? cl.navigate(target) : null; });
      }
    }
    return self.clients.openWindow(target);
  }));
});

/* The page owns the authenticated restaurant session. Ask open pages to sync;
   if none are open, the next launch syncs with the current browser subscription. */
self.addEventListener("pushsubscriptionchange", function (e) {
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(function (list) {
    list.filter(function (c) { return c.url.startsWith(self.registration.scope); })
      .forEach(function (c) { c.postMessage({type: "af-push-subscription-changed"}); });
    return diag("subscription_changed");
  }));
});
