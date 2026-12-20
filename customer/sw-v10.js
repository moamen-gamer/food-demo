/* ==========================================================================
   Egypt Mart — service worker (النسخة 10)
   المسار الجديد المتعمّد: sw-v10.js
   أي نسخة قديمة من الـ worker بتتحوّل لوحده للنسخة دي (شوف sw.js)
   غيّر رقم النسخة هنا وفي index.html لما تعدّل أي ملف من ملفات الموقع
   ========================================================================== */
const CACHE = "alexfood-shell-v94";

const SHELL = [
  "./",
  "index.html",
  "styles.css",
  "app.js",
  "splash.js",
  "update.js",
  "version.json",
  "customer.js",
  "config.js",
  "data-config.js",
  "restaurants.js",
  "areas.js",
  "data-loader.js",
  "manifest.json",
  "privacy.html",
  "reset.html",
  "favicon.ico",
  "favicon-32.png",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon-180.png",
  "logo-lockup-on-brand.png",
  "logo-lockup-on-light.png",
  "assets/fonts/cairo-arabic.woff2",
  "assets/fonts/cairo-latin.woff2",
  "assets/img/splash-mark.png",
  "assets/img/cover-koshari.svg",
  "assets/img/cover-shawarma.svg",
  "assets/img/cover-grill.svg",
  "assets/img/cover-pizza.svg",
  "assets/img/cover-burger.svg",
  "assets/img/cover-breakfast.svg",
  "assets/img/basbousa.svg",
  "assets/img/burger.svg",
  "assets/img/falafel.svg",
  "assets/img/fries.svg",
  "assets/img/grill.svg",
  "assets/img/juice.svg",
  "assets/img/koshari.svg",
  "assets/img/pizza.svg",
  "assets/img/salad.svg",
  "assets/img/shawarma.svg"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // بنحمّل كل ملف لوحده عشان لو ملف واحد ناقص، الباقي يتحفظ عادي
      return Promise.all(SHELL.map(function (url) {
        // cache: "reload" عشان نتخطى كاش المتصفح ونجيب أحدث نسخة من الملفات
        return cache.add(new Request(url, { cache: "reload" })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // واتساب وأي حاجة برّه الموقع متتخزّنش

  // صفحات: جرّب النت الأول، ولو مفيش نت افتح النسخة المحفوظة
  if (request.mode === "navigate") {
    // نحدّث نسخة الأوفلاين من الصفحة الرئيسية بس — مش أي صفحة تانية (زي /admin/)
    const isAppShell = url.pathname === self.registration.scope ||
      url.pathname === self.registration.scope + "index.html";
    event.respondWith(
      fetch(new Request(request, { cache: "no-cache" })).then(function (response) {
        if (isAppShell && response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put("index.html", copy); });
        }
        return response;
      }).catch(function () {
        if (!isAppShell) return Response.error();
        return caches.match("index.html").then(function (hit) {
          return hit || caches.match("./");
        });
      })
    );
    return;
  }

  // سكربتات وستايل وملفات JSON: جرّب النت الأول عشان أي تحديث يظهر على طول،
  // ولو مفيش نت استخدم النسخة المحفوظة
  const isCode = request.destination === "script" || request.destination === "style" || /\.(json)$/.test(url.pathname);
  if (isCode) {
    event.respondWith(
      fetch(new Request(request, { cache: "no-cache" })).then(function (response) {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () { return caches.match(request); })
    );
    return;
  }

  // صور وخطوط: اعرض المحفوظ فورًا وحدّثه في الخلفية (stale-while-revalidate)
  event.respondWith(
    caches.match(request).then(function (hit) {
      const fresh = fetch(request).then(function (response) {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () { return hit; });
      return hit || fresh;
    })
  );
});
  "assets/img/cover-koshari.svg",
  "assets/img/cover-shawarma.svg",
  "assets/img/cover-grill.svg",
  "assets/img/cover-pizza.svg",
  "assets/img/cover-burger.svg",
  "assets/img/cover-breakfast.svg",
  "assets/img/basbousa.svg",
  "assets/img/burger.svg",
  "assets/img/falafel.svg",
  "assets/img/fries.svg",
  "assets/img/grill.svg",
  "assets/img/juice.svg",
  "assets/img/koshari.svg",
  "assets/img/pizza.svg",
  "assets/img/salad.svg",
  "assets/img/shawarma.svg"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // بنحمّل كل ملف لوحده عشان لو ملف واحد ناقص، الباقي يتحفظ عادي
      return Promise.all(SHELL.map(function (url) {
        // cache: "reload" عشان نتخطى كاش المتصفح ونجيب أحدث نسخة من الملفات
        return cache.add(new Request(url, { cache: "reload" })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // واتساب وأي حاجة برّه الموقع متتخزّنش

  // صفحات: جرّب النت الأول، ولو مفيش نت افتح النسخة المحفوظة
  if (request.mode === "navigate") {
    // نحدّث نسخة الأوفلاين من الصفحة الرئيسية بس — مش أي صفحة تانية (زي /admin/)
    const isAppShell = url.pathname === self.registration.scope ||
      url.pathname === self.registration.scope + "index.html";
    event.respondWith(
      fetch(new Request(request, { cache: "no-cache" })).then(function (response) {
        if (isAppShell && response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put("index.html", copy); });
        }
        return response;
      }).catch(function () {
        if (!isAppShell) return Response.error();
        return caches.match("index.html").then(function (hit) {
          return hit || caches.match("./");
        });
      })
    );
    return;
  }

  // سكربتات وستايل وملفات JSON: جرّب النت الأول عشان أي تحديث يظهر على طول،
  // ولو مفيش نت استخدم النسخة المحفوظة
  const isCode = request.destination === "script" || request.destination === "style" || /\.(json)$/.test(url.pathname);
  if (isCode) {
    event.respondWith(
      fetch(new Request(request, { cache: "no-cache" })).then(function (response) {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () { return caches.match(request); })
    );
    return;
  }

  // صور وخطوط: اعرض المحفوظ فورًا وحدّثه في الخلفية (stale-while-revalidate)
  event.respondWith(
    caches.match(request).then(function (hit) {
      const fresh = fetch(request).then(function (response) {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () { return hit; });
      return hit || fresh;
    })
  );
});
