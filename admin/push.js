/* إشعارات الموبايل لصاحب المطعم (Web Push).
   بيسجّل service worker، بيطلب الإذن مرة واحدة، وبيحفظ الاشتراك على مطعمه. */
(function () {
  var VAPID_PUBLIC = "BO6eJtF3FJNR-dLCKUFZaCf-2XRtL3iDkGU1qeUvD0M9WvL-mhSQGyQtL7dPvdd4VGm_8mSc2TIK50V63pRq0wc";
  var cfg = window.ADMIN_CONFIG || {};
  var SB = cfg.supabaseUrl || "";
  var KEY = cfg.supabaseAnonKey || "";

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

  function refresh() {
    diag();
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      say("المتصفح ده مش بيدعم إشعارات الموبايل. افتح التطبيق من كروم على أندرويد.", "warn");
      return;
    }
    if (Notification.permission === "denied") {
      say("الإشعارات مقفولة لموقع اللوحة في كروم. سمّحها من إعدادات كروم بالخطوات اللي تحت، وبعدين اضغط الزر تاني.", "warn");
      showHelp(true);
      return;
    }
    showHelp(false);
    if (!token()) { say("سجّل دخول الأول عشان نربط الإشعارات بمطعمك.", "warn"); return; }
    navigator.serviceWorker.getRegistration("./").then(function (reg) {
      if (!reg) { say("الإشعارات متوقفة. اضغط الزر عشان تشغّلها.", ""); return; }
      /* نجبر المتصفح يتأكد إن الـservice worker آخر نسخة، وإلا ممكن يفضل شغال
         بنسخة قديمة من غير معالج الإشعارات */
      try { reg.update(); } catch (e) {}
      return reg.pushManager.getSubscription().then(function (sub) {
        if (!sub) { say("الإشعارات متوقفة. اضغط الزر عشان تشغّلها.", ""); showTest(false); diag("الاشتراك: مش موجود"); return; }
        /* الحالة الحقيقية من السيرفر، مش من المتصفح بس: اشتراك محلي مش متسجل = مفيش إشعارات */
        return myRestaurant().then(function (rid) {
          if (!rid) { say("الحساب ده مش مربوط بمطعم لسه، فمفيش إشعارات.", "warn"); return; }
          return api("/rest/v1/push_subscriptions?select=id,endpoint,last_ok_at&restaurant_id=eq." + encodeURIComponent(rid)).then(function (rows) {
            var list = Array.isArray(rows) ? rows : [];
            var mine = null;
            for (var i = 0; i < list.length; i++) {
              if (list[i] && list[i].endpoint === sub.endpoint) mine = list[i];
            }
            logDiag("device_state", {
              permission: Notification.permission,
              endpoint: sub.endpoint,
              registered: !!mine,
              restaurant_id: rid,
              rows: list.length,
              standalone: !!(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches),
              controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller)
            });
            if (mine) {
              say("الإشعارات شغالة على الجهاز ده. هتلاقي إشعار على الشاشة مع كل طلب جديد.", "ok");
              showTest(true);
              diag("الاشتراك: محفوظ على السيرفر" + (mine.last_ok_at ? " · آخر إرسال وصل" : " · لسه مجاش إرسال"));
            } else {
              say("الجهاز ده مش متسجل عندنا لسه. اضغط الزر عشان نربطه.", "warn");
              showTest(false);
              diag("الاشتراك: مش متسجل على السيرفر");
            }
          });
        });
      });
    }).catch(function () { say("مش عارفين نقرأ حالة الإشعارات. جرّب الزر تاني.", "warn"); });
  }

  function enable() {
    var btn = $("#pushBtn");
    if (btn) btn.disabled = true;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      say("المتصفح ده مش بيدعم إشعارات الموبايل. افتح التطبيق من كروم على أندرويد.", "warn");
      if (btn) btn.disabled = false;
      return;
    }
    /* الإذن مرفوض قبل كده: مفيش نافذة هتظهر، فبنقول الخطوات على طول */
    if (Notification.permission === "denied") {
      say("الإشعارات مقفولة لموقع اللوحة في كروم. سمّحها من إعدادات كروم بالخطوات اللي تحت، وبعدين اضغط الزر تاني.", "warn");
      showHelp(true);
      if (btn) btn.disabled = false;
      return;
    }
    navigator.serviceWorker.register("sw.js", { scope: "./" }).then(function () {
      /* بنستنى الـworker يبقى شغال فعلًا قبل ما نشترك، وإلا الاشتراك بيرمي */
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      /* الطلب جوه ضغطة الزرار نفسها، عشان كروم ما يرفضهوش تلقائيًا */
      return Notification.requestPermission().then(function (perm) {
        if (perm === "default") {
          /* النافذة مظهرتش خالص: بيحصل جوه التطبيق المثبّت */
          say("كروم مسألش عن الإشعارات. افتح اللوحة في كروم واسمح بالإشعارات من علامة القفل، وبعدين ارجع اضغط الزر تاني.", "warn");
          showHelp(true);
          throw new Error("pending");
        }
        if (perm !== "granted") {
          say("من غير إذن الإشعارات مش هنقدر نوصلك. سمّحها من إعدادات كروم بالخطوات اللي تحت.", "warn");
          showHelp(true);
          throw new Error("denied");
        }
        showHelp(false);
        /* لو الجهاز عنده اشتراك قديم بنعيد استخدامه بدل ما نعمل واحد جديد؛
           كده الضغط التاني بيحدّث الصف بدل ما يتعمل اشتراك مكرر */
        return reg.pushManager.getSubscription().then(function (existing) {
          if (existing) return existing;
          return reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: b64ToU8(VAPID_PUBLIC)
          });
        });
      });
    }).then(function (sub) {
      return myRestaurant().then(function (rid) {
        if (!rid) throw new Error("الحساب ده مش مربوط بمطعم لسه، فمفيش إشعارات.");
        return saveSubscription(sub, rid).then(function () {
          return verifySaved(sub.endpoint);
        });
      });
    }).then(function () {
      say("تم. الإشعارات شغالة على الجهاز ده وهتيجي حتى لو التطبيق مقفول.", "ok");
      showTest(true);
      diag("الاشتراك: محفوظ");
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
    refresh();
    navigator.serviceWorker && navigator.serviceWorker.addEventListener("message", function (ev) {
      if (ev.data && ev.data.type === "af-open-order") location.href = "./";
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
