/* إشعارات الموبايل لصاحب المطعم (Web Push).
   بيسجّل service worker، بيطلب الإذن مرة واحدة، وبيحفظ الاشتراك على مطعمه. */
(function () {
  var VAPID_PUBLIC = "BO6eJtF3FJNR-dLCKUFZaCf-2XRtL3iDkGU1qeUvD0M9WvL-mhSQGyQtL7dPvdd4VGm_8mSc2TIK50V63pRq0wc";
  var cfg = window.ADMIN_CONFIG || {};
  var SB = cfg.supabaseUrl || "";
  var KEY = cfg.supabaseAnonKey || "";
  /* اسم worker الإشعارات. الاسم لازم يحتوي «sw-v10.js» بالحرف: صفحة العميل
     القديمة كانت بتلغي كل worker على الدومين اسمه مش sw-v10.js، وإلغاء
     التسجيل بيمسح اشتراك الإشعارات. بالاسم ده الاشتراك بينجو حتى لو الجهاز
     لسه شايل نسخة قديمة من صفحة العميل. */
  var PUSH_SW = "sw-v10.js";
  var PUSH_SCOPE = "./push/";
  var BUILD = "web-subscription-sync-14";

  function $(s) { return document.querySelector(s); }
  function statusEl() { return $("#pushStatus"); }
  function say(txt, cls) {
    var el = statusEl();
    if (!el) return;
    el.textContent = txt;
    el.className = "push-status" + (cls ? " " + cls : "");
  }

  function session() {
    try {
      var raw = localStorage.getItem("af_panel_session_v3_restaurant");
      if (!raw) return null;
      var s = JSON.parse(raw);
      return s && (s.access_token || (s.session && s.session.access_token)) ? s : null;
    } catch (e) { return null; }
  }
  function token() {
    var s = session();
    if (!s) return "";
    return s.access_token || (s.session && s.session.access_token) || "";
  }

  function b64ToU8(b64) {
    var pad = "=".repeat((4 - (b64.length % 4)) % 4);
    var s = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(s);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = { apikey: KEY, "Content-Type": "application/json" };
    /* هيدرات الطلب بتتدمج مش بتتبدّل: قبل كده كانت بتتبدّل، فـ«Prefer: resolution=merge-duplicates»
       كان بيضيع والـupsert بيتحول لإدخال عادي → duplicate key على الـendpoint. */
    if (opts.headers) {
      for (var k in opts.headers) {
        if (Object.prototype.hasOwnProperty.call(opts.headers, k)) headers[k] = opts.headers[k];
      }
    }
    if (token() && !headers.Authorization) headers.Authorization = "Bearer " + token();
    return fetch(SB + path, Object.assign({}, opts, { headers: headers })).then(function (r) {
      return r.text().then(function (t) {
        var b = null;
        try { b = t ? JSON.parse(t) : null; } catch (e) { b = t; }
        if (!r.ok) throw new Error((b && (b.message || b.error || b.hint)) || ("HTTP " + r.status));
        return b;
      });
    });
  }

  function myRestaurant() {
    return api("/rest/v1/rpc/owner_scope", { method: "POST", body: "{}" }).catch(function () { return null; });
  }

  function saveSubscription(sub, restaurantId) {
    var j = sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint, keys: sub.keys };
    var row = {
      restaurant_id: restaurantId,
      endpoint: j.endpoint,
      p256dh: j.keys && j.keys.p256dh,
      auth: j.keys && j.keys.auth,
      user_agent: navigator.userAgent.slice(0, 200)
    };
    /* upsert على الـendpoint: الضغط التاني على الزر بيحدّث نفس الصف بدل ما يفشل
       بـ«duplicate key value violates unique constraint push_subscriptions_endpoint_key».
       ولو المتصفح غيّر مفاتيح الاشتراك (rotation) بنكتب المفاتيح الجديدة على نفس الصف. */
    return api("/rest/v1/push_subscriptions?on_conflict=endpoint", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(row)
    }).catch(function (e) {
      /* احتياطي: لو الـupsert اترفض لأي سبب، بنحدّث صف الـendpoint نفسه مباشرة */
      if (!/duplicate|conflict|409/i.test(String((e && e.message) || ""))) throw e;
      return api("/rest/v1/push_subscriptions?endpoint=eq." + encodeURIComponent(row.endpoint), {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          restaurant_id: restaurantId,
          p256dh: row.p256dh,
          auth: row.auth,
          user_agent: row.user_agent,
          fail_count: 0
        })
      });
    });
  }

  /* نتأكد إن الصف فعلًا موجود على السيرفر، مش بس إن المتصفح عمل اشتراك */
  function verifySaved(endpoint) {
    return api("/rest/v1/push_subscriptions?select=id,restaurant_id,last_ok_at&endpoint=eq." + encodeURIComponent(endpoint)).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) throw new Error("الاشتراك ماتسجلش على السيرفر. اضغط الزر تاني.");
      return rows[0];
    });
  }

  /* بنخزّن رقم المطعم في IndexedDB عشان الـworker نفسه يقدر يصلّح الاشتراك
     لو كروم غيّر اشتراك الدفع واللوحة مقفولة. الكاش بيتمسح من صفحة العميل،
     فمش بنستخدم الكاش هنا. */
  function metaSet(k, v) {
    try {
      return new Promise(function (resolve) {
        var r = indexedDB.open("af-push-meta", 1);
        r.onupgradeneeded = function () { try { r.result.createObjectStore("kv"); } catch (e) {} };
        r.onsuccess = function () {
          try {
            var t = r.result.transaction("kv", "readwrite");
            t.objectStore("kv").put(v, k);
            t.oncomplete = function () { resolve(true); };
            t.onerror = function () { resolve(false); };
          } catch (e) { resolve(false); }
        };
        r.onerror = function () { resolve(false); };
      });
    } catch (e) { return Promise.resolve(false); }
  }

  /* تشخيص البيئة: إيه التسجيلات الموجودة وإيه حالة الإذن — عشان نعرف
     الاشتراك بيتمسح بسبب إلغاء تسجيل ولا كروم نفسه شاله. */
  function logEnv(reason) {
    try {
      if (!navigator.serviceWorker || !navigator.serviceWorker.getRegistrations) return;
      navigator.serviceWorker.getRegistrations().then(function (regs) {
        var list = regs.map(function (r) {
          var w = r.active || r.waiting || r.installing;
          return String(r.scope || "").replace(location.origin + "/food-demo/", "") + "|" + String((w && w.scriptURL) || "none").split("/").pop();
        });
        logDiag("env", { reason: reason, permission: (window.Notification && Notification.permission) || "?", regs: list.join(" , ").slice(0, 220) });
      }).catch(function () {});
    } catch (e) {}
  }

  function metaGet(k) {
    try {
      return new Promise(function (resolve) {
        var r = indexedDB.open("af-push-meta", 1);
        r.onupgradeneeded = function () { try { r.result.createObjectStore("kv"); } catch (e) {} };
        r.onsuccess = function () {
          try {
            var t = r.result.transaction("kv", "readonly");
            var g = t.objectStore("kv").get(k);
            g.onsuccess = function () { resolve(g.result || null); };
            g.onerror = function () { resolve(null); };
          } catch (e) { resolve(null); }
        };
        r.onerror = function () { resolve(null); };
      });
    } catch (e) { return Promise.resolve(null); }
  }

  function showTest(on) {
    var b = $("#pushTest");
    if (b) b.hidden = !on;
  }

  /* ---- لما كروم يكون رافض الإشعارات: خطوات واضحة بدل تحذير ميت ---- */
  function panelUrl() {
    return location.origin + "/food-demo/admin/";
  }

  function showHelp(on) {
    var h = $("#pushHelp");
    if (h) h.hidden = !on;
    var o = $("#pushOrigin");
    if (o) o.textContent = location.host + "/food-demo/admin/";
    var a = $("#pushOpenChrome");
    if (a) {
      var isAndroid = /Android/i.test(navigator.userAgent || "");
      a.href = isAndroid
        ? "intent://" + location.host + "/food-demo/admin/#Intent;scheme=https;package=com.android.chrome;end"
        : panelUrl();
    }
    var c = $("#pushCopy");
    if (c) c.textContent = "انسخ رابط الموقع";
  }

  function copyOrigin() {
    var txt = panelUrl();
    var btn = $("#pushCopy");
    function done() {
      if (!btn) return;
      btn.textContent = "اتنسخ ✓";
      setTimeout(function () { btn.textContent = "انسخ رابط الموقع"; }, 2500);
    }
    function legacy() {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt;
        ta.setAttribute("readonly", "readonly");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        done();
      } catch (e) {
        say("مقدرناش ننسخ، اكتب الرابط بإيدك: " + txt, "warn");
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(legacy);
    } else legacy();
  }

  /* إشعار تجربة: بيتبعت من السيرفر للجهاز ده بالظبط، عشان نتأكد إنه واصل */
  function testNow() {
    var btn = $("#pushTest");
    if (btn) btn.disabled = true;
    say("بنبعت إشعار تجربة…", "");
    myRestaurant().then(function (rid) {
      if (!rid) throw new Error("الحساب ده مش مربوط بمطعم لسه.");
      return fetch(SB + "/functions/v1/push-order", {
        method: "POST",
        headers: { apikey: KEY, Authorization: "Bearer " + (token() || KEY), "Content-Type": "application/json" },
        body: JSON.stringify({ test: true, restaurant_id: rid })
      }).then(function (r) {
        return r.text().then(function (t) {
          var b = null;
          try { b = t ? JSON.parse(t) : null; } catch (e) { b = null; }
          if (!r.ok || !b || !b.ok) throw new Error((b && (b.error || b.body)) || ("HTTP " + r.status));
          return b;
        });
      });
    }).then(function (res) {
      var sent = Number(res.sent || 0);
      var subs = Number(res.subs || 0);
      logDiag("test_sent", { subs: subs, sent: sent, failed: Number(res.failed || 0), gone: Number(res.gone || 0) });
      if (sent > 0) say("اتبعت الإشعار لـ " + sent + " جهاز. لو مش ظاهر على الشاشة، بص على إعدادات الإشعارات في الموبايل.", "ok");
      else if (subs === 0) say("مفيش جهاز مسجل للمطعم ده. اضغط «تشغيل إشعارات الموبايل» من الموبايل الأول.", "warn");
      else say("الإرسال راح لـ " + subs + " جهاز بس جوجل رفضه. شيل الإشعارات وشغّلها تاني من الموبايل.", "warn");
    }).catch(function (e) {
      say("الإرسال فشل: " + (String((e && e.message) || "") || "جرب تاني"), "warn");
    }).then(function () { if (btn) btn.disabled = false; });
  }

  /* سطر الحالة اللي بيوضّح للمستخدم (ولينا) هو واقف فين بالظبط */
  /* ---- تسجيل تشخيص على السيرفر: بيخلّينا نشوف من غير ما نسأل المستخدم ---- */
  function logDiag(kind, extra) {
    var p = { kind: kind, ua: navigator.userAgent || "" };
    if (extra) { for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) p[k] = extra[k]; } }
    try {
      return fetch(SB + "/rest/v1/rpc/log_push_event", {
        method: "POST",
        headers: { apikey: KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ p: p })
      }).catch(function () {});
    } catch (e) { return Promise.resolve(); }
  }

  /* اختبار من الجهاز نفسه: لو الإشعار ده ظهر يبقى الموبايل بيسمح بالعرض،
     والمشكلة في وصول الإشعار من السيرفر (أو العكس). */
  function selfTest() {
    var btn = $("#pushSelfTest");
    if (btn) btn.disabled = true;
    say("بنبعت إشعار من الجهاز نفسه…", "");
    navigator.serviceWorker.ready.then(function (reg) {
      return reg.showNotification("اختبار من الجهاز", {
        body: "لو الإشعار ده ظهر يبقى الموبايل بيسمح بالإشعارات، والمشكلة في وصول الإشعار من السيرفر.",
        icon: "icon-192.png",
        badge: "icon-192.png",
        tag: "af-selftest",
        requireInteraction: true,
        dir: "rtl",
        lang: "ar",
        data: { url: "./" }
      });
    }).then(function () {
      say("طلبنا من الجهاز يعرض إشعار. لو مش ظاهر على الشاشة، الإشعارات مقفولة للموبايل أو لكروم.", "warn");
      return logDiag("selftest_shown");
    }).catch(function (e) {
      var m = String((e && e.message) || e || "");
      say("الجهاز رفض يعرض الإشعار: " + (m || "سبب غير معروف"), "warn");
      return logDiag("selftest_failed", { error: m });
    }).then(function () { if (btn) btn.disabled = false; });
  }

  function diag(extra) {
    var el = $("#pushDiag");
    if (!el) return;
    var perm = (window.Notification && Notification.permission) || "unsupported";
    var permAr = { granted: "مسموحة", denied: "مرفوضة", "default": "لسه متسألتش", unsupported: "مش مدعومة" }[perm] || perm;
    var mode = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ? "جوه التطبيق" : "في المتصفح";
    var sw = ("serviceWorker" in navigator) ? "متسجلة" : "مش موجودة";
    var parts = ["حالة الجهاز: " + permAr, "الخدمة: " + sw, mode];
    if (extra) parts.push(extra);
    el.hidden = false;
    el.textContent = parts.join(" · ");
  }

  var syncInFlight;

  /* بنستنى الـworker الجديد يخلص تفعيل قبل ما نطلب منه اشتراك */
  function activeRegistration(reg) {
    if (reg.active) return Promise.resolve(reg);
    var w = reg.installing || reg.waiting;
    if (!w) return Promise.resolve(reg);
    return new Promise(function (resolve) {
      var done = false;
      function fin() { if (!done) { done = true; resolve(reg); } }
      w.addEventListener("statechange", function () {
        if (w.state === "activated" || w.state === "redundant") fin();
      });
      setTimeout(fin, 5000);
    });
  }

  function browserSubscription(reg) {
    return reg.pushManager.getSubscription().then(function (sub) {
      return sub || reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID_PUBLIC)});
    });
  }

  function syncSubscription(reason) {
    if (syncInFlight) return syncInFlight;
    syncInFlight = myRestaurant().then(function (rid) {
      if (!rid) throw new Error("الحساب ده مش مربوط بمطعم لسه، أو محتاج تسجل دخول تاني.");
      return navigator.serviceWorker.register(PUSH_SW, { scope: PUSH_SCOPE, updateViaCache: "none" }).then(function (reg) {
        return activeRegistration(reg);
      }).then(function (reg) {
        return browserSubscription(reg);
      }).then(function (sub) {
        var ep = String(sub.endpoint || "");
        return saveSubscription(sub, rid)
          .then(function () { return verifySaved(ep); })
          .then(function (saved) {
            /* كل مرة بنشوف الاشتراك الحالي، بنقارنه باللي حفظناه آخر مرة.
               لو اتغيّر، بنسجّل السطر ده عشان نعرف إمتى كروم استبدله. */
            return metaGet("endpoint").then(function (prev) {
              if (prev && String(prev) !== ep) {
                logDiag("endpoint_changed", { reason: reason, old: String(prev).slice(-12), now: ep.slice(-12) });
              }
              return metaSet("endpoint", ep).then(function () { return saved; });
            });
          });
      }).then(function (saved) {
        if (saved.restaurant_id !== rid) throw new Error("الاشتراك مش مربوط بالمطعم الحالي.");
        logDiag("device_state", {permission: Notification.permission, registered: true,
          restaurant_id: rid, rows: 1, reason: reason, build: BUILD});
        metaSet("restaurant_id", rid);
        say("الإشعارات شغالة على الجهاز ده.", "ok");
        showTest(true);
        diag("الاشتراك: محفوظ على السيرفر" + (saved.last_ok_at ? " · آخر إرسال وصل" : ""));
      });
    });
    syncInFlight = syncInFlight.finally(function () { syncInFlight = null; });
    return syncInFlight;
  }

  function refresh(reason) {
    diag();
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    if (!token() || Notification.permission !== "granted") return;
    return syncSubscription(reason).catch(function (e) {
      showTest(false);
      say("مقدرناش نحفظ اشتراك الإشعارات. اضغط الزر عشان تحاول تاني.", "warn");
      logDiag("subscription_sync_failed", {reason: reason, build: BUILD, error: String((e && e.message) || e || "")});
    });
  }

  function enable() {
    var btn = $("#pushBtn");
    if (btn) btn.disabled = true;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      say("المتصفح ده مش بيدعم إشعارات الموبايل. افتح التطبيق من كروم على أندرويد.", "warn");
      if (btn) btn.disabled = false;
      return;
    }
    var before = Notification.permission;
    var request;
    try {
      request = before === "granted" ? Promise.resolve(before) : Notification.requestPermission();
    } catch (e) { request = Promise.reject(e); }
    Promise.resolve(request).then(function (perm) {
      logDiag("permission_result", { before: before, permission: perm, build: "web-direct-tap-10" });
      if (perm !== "granted") {
        say(perm === "denied" ? "الإشعارات مقفولة. لو فاتح تطبيق المطاعم، اسمح بالإشعارات من إعدادات أندرويد للتطبيق وافتحه تاني." : "الإذن لسه مش متاح. افتح تطبيق المطاعم واضغط تشغيل الإشعارات تاني.", "warn");
        showHelp(true);
        throw new Error(perm === "denied" ? "denied" : "pending");
      }
      showHelp(false);
      return syncSubscription("button");
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      if (m === "denied" || m === "pending") return;
      if (/NotAllowedError|Permission/i.test(m)) {
        say("كروم رفض الإشعارات. سمّحها من إعدادات كروم بالخطوات اللي تحت، وبعدين اضغط الزر تاني.", "warn");
        showHelp(true);
        return;
      }
      say("مقدرناش نشغّل الإشعارات: " + (m || "جرب تاني"), "warn");
    }).then(function () { if (btn) btn.disabled = false; });
  }

  function boot() {
    if (!$("#pushBtn")) return;
    $("#pushBtn").addEventListener("click", enable);
    if ($("#pushTest")) $("#pushTest").addEventListener("click", testNow);
    if ($("#pushSelfTest")) $("#pushSelfTest").addEventListener("click", selfTest);
    if ($("#pushCopy")) $("#pushCopy").addEventListener("click", copyOrigin);
    showHelp(false);
    logEnv("launch");
    refresh("launch");
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") refresh("resume");
    });
    /* كل 3 دقايق واللوحة مفتوحة: لو المتصفح فقد الاشتراك بنرجّعه من غير ما
       نستنى المستخدم يدوس أي حاجة. */
    setInterval(function () { refresh("interval"); }, 180000);
    window.addEventListener("online", function () { refresh("online"); });
    window.addEventListener("focus", function () { refresh("focus"); });
    navigator.serviceWorker && navigator.serviceWorker.addEventListener("message", function (ev) {
      if (ev.data && ev.data.type === "af-push-subscription-changed") refresh("subscriptionchange");
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
