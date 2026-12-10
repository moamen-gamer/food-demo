/* إشعارات تطبيق المطاعم: service worker
   بيستقبل الإشعار من السيرفر ويظهره على شاشة الموبايل حتى لو التطبيق مقفول. */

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
    renotify: true,
    requireInteraction: true,
    dir: "rtl",
    lang: "ar",
    data: { url: d.url || "./" }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var target = (e.notification.data && e.notification.data.url) || "./";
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
