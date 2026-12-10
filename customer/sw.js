/* ==========================================================================
   ملف إنقاذ (self-destruct) — مكانش بيستخدم كـ worker عادي
   النسخ القديمة من الموقع كانت مسجّلة الـ worker على المسار ده، والنسخة
   الأولى كانت بتقدّم index.html من الكاش على طول، فالتحديثات مكانت بتوصل
   للناس اللي عندها التطبيق متثبّت.
   الـ worker ده بياخد مكان أي نسخة قديمة، بيمسح كل الكاش، بيرجّع الصفحة
   الحالية للنت، وبعدين بيلغي تسجيل نفسه. الموقع بعد كده بيسجّل sw-v10.js.
   ========================================================================== */
self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return caches.delete(key).catch(function () { return null; });
      }));
    }).then(function () {
      return self.clients.claim().catch(function () { return null; });
    }).then(function () {
      // نرجّع أي تاب/تطبيق مفتوح على الموقع ده للنت، عشان ياخد النسخة الجديدة
      return self.clients.matchAll({ type: "window" }).then(function (list) {
        list.forEach(function (client) {
          if (client.url && client.url.indexOf(self.registration.scope) === 0) {
            client.navigate(client.url).catch(function () { return null; });
          }
        });
      });
    }).then(function () {
      // بعد ما الكاش اتمسح والصفحات رجعت للنت، الـ worker ده ملوش لازمة
      return self.registration.unregister().catch(function () { return null; });
    })
  );
});

// مفيش اعتراض على أي طلب: كل حاجة بتروح النت على طول
self.addEventListener("fetch", function () {});
