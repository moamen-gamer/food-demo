/* ==========================================================================
   Egypt Mart — تطبيق المناديب (المرحلة الأولى)
   الدخول بجوجل عن طريق Supabase Auth، والبيانات كلها من فنكشنز محمية.
   ========================================================================== */
(function () {
  "use strict";

  var SUPABASE_URL = "https://fpbekhovhyivnwioximc.supabase.co";
  var ANON = "sb_publishable_gIoGtSamiHU9qWJb__uWCQ_5BUY6XY1";
  var SESSION_KEY = "af_courier_session_v1";

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  };
  var money = function (n) { return Number(n || 0) + " ج.م"; };

  var session = null;
  var me = null;
  var feed = { available: [], mine: [] };
  var pollTimer = null;
  var pendingTimer = null;
  var toastTimer = null;

  /* ---------------- الجلسة ---------------- */
  function loadSession() {
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { session = null; }
    if (session && !session.access_token) session = null;
    return session;
  }
  function saveSession(s) {
    session = s;
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  // التوكن بيرجع في الهاش بعد الـredirect (جوجل أو لينك الإيميل)
  function hashParams() {
    var h = String(location.hash || "").replace(/^#/, "");
    var p = {};
    if (!h) return p;
    h.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " "));
    });
    return p;
  }

  function clearHash() {
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  }

  function readHashSession() {
    var p = hashParams();
    if (!p.access_token) return null;
    var s = {
      access_token: p.access_token,
      refresh_token: p.refresh_token || "",
      expires_at: Date.now() + (Number(p.expires_in || 3600) - 60) * 1000
    };
    clearHash();
    return s;
  }

  function refreshSession() {
    if (!session || !session.refresh_token) return Promise.reject(new Error("محتاج تدخل تاني"));
    return fetch(SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { "apikey": ANON, "Authorization": "Bearer " + ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) {
        if (!x.ok || !x.d || !x.d.access_token) throw new Error("محتاج تدخل تاني");
        saveSession({
          access_token: x.d.access_token,
          refresh_token: x.d.refresh_token || session.refresh_token,
          expires_at: Date.now() + (Number(x.d.expires_in || 3600) - 60) * 1000
        });
        return session;
      });
  }

  function api(path, body) {
    function call() {
      var headers = {
        "apikey": ANON,
        "Authorization": "Bearer " + (session ? session.access_token : ANON),
        "Content-Type": "application/json"
      };
      return fetch(SUPABASE_URL + path, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(body || {})
      }).then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
          if (!res.ok) {
            var msg = (data && (data.message || data.hint || data.error_description || data.error)) || ("HTTP " + res.status);
            var err = new Error(msg);
            err.status = res.status;
            throw err;
          }
          return data;
        });
      });
    }
    if (session && session.expires_at && session.expires_at < Date.now() + 30000) {
      return refreshSession().then(call).catch(function () { logout(); throw new Error("الجلسة خلصت، ادخل تاني"); });
    }
    return call();
  }

  function logout() {
    saveSession(null);
    me = null;
    stopPolling();
    showLogin();
  }

  /* ---------------- الواجهة ---------------- */
  function toast(msg, ms) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, ms || 2600);
  }

  function showLogin() {
    $("#loginView").hidden = false;
    $("#appView").hidden = true;
    if ($("#pendingView")) $("#pendingView").hidden = true;
  }

  function showPending() {
    $("#loginView").hidden = true;
    $("#appView").hidden = true;
    var p = $("#pendingView");
    if (!p) return;
    p.hidden = false;
    var who = [];
    if (me && me.name) who.push(me.name);
    if (me && me.phone) who.push(me.phone);
    if (me && me.email) who.push(me.email);
    $("#pendingWho").textContent = who.length ? who.join(" · ") : "حسابك جاهز";
  }

  function showApp() {
    $("#loginView").hidden = true;
    if ($("#pendingView")) $("#pendingView").hidden = true;
    $("#appView").hidden = false;
    if (!me || !me.registered || !me.has_phone) {
      $("#setupView").hidden = false;
      $("#feedView").hidden = true;
      $("#setupEmail").textContent = (me && me.email) || (session && session.email) || "";
      return;
    }
    $("#setupView").hidden = true;
    $("#feedView").hidden = false;
    $("#cName2").textContent = me.name || "مندوب";
    renderAvail();
  }

  function renderAvail() {
    var on = !!(me && me.is_available);
    var btn = $("#availBtn");
    btn.textContent = on ? "إيقاف" : "تشغيل";
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.classList.toggle("off", !on);
    $("#cAvailText").textContent = on ? "متاح للطلبات" : "مش متاح دلوقتي";
  }

  function itemsHtml(items) {
    return (items || []).map(function (i) {
      return '<li>' + esc(i.qty) + " × " + esc(i.name) +
        (i.options ? ' <span class="c-opt">' + esc(i.options) + "</span>" : "") + "</li>";
    }).join("");
  }

  function areaName(id) {
    if (!id) return "";
    var groups = window.ALEX_AREAS || [];
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      if (g.id === id) return g.name || "";
      var list = g.areas || [];
      for (var j = 0; j < list.length; j++) if (list[j].id === id) return list[j].name || "";
    }
    return id;
  }

  function timeAgo(iso) {
    if (!iso) return "";
    var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (!isFinite(mins) || mins < 0) return "";
    if (mins < 1) return "لسه طالع دلوقتي";
    if (mins < 60) return "من " + mins + " دقيقة";
    var h = Math.round(mins / 60);
    return "من " + h + " ساعة";
  }

  function fmtTime(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
    } catch (e) { return ""; }
  }

  function fmtWhen(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
    } catch (e) { return ""; }
  }

  var STEPS = [
    { key: "created_at", label: "اتعمل الطلب" },
    { key: "accepted_at", label: "وافق المطعم" },
    { key: "on_the_way_at", label: "في الطريق" },
    { key: "delivered_at", label: "اتسلم" }
  ];

  function statusIndex(o) {
    if (o.status === "delivered") return 3;
    if (o.status === "on_the_way") return 2;
    if (o.status === "accepted") return 1;
    return 0;
  }

  function timeline(o) {
    var cur = statusIndex(o);
    var done = o.status === "delivered" ? 4 : cur;
    return '<div class="c-tl">' + STEPS.map(function (st, i) {
      var cls = i < done ? "is-done" : (i === done && o.status !== "canceled" && o.status !== "rejected" ? "is-now" : "is-wait");
      return '<div class="c-tl-step ' + cls + '">' +
        '<span class="c-tl-dot"></span>' +
        '<span class="c-tl-label">' + st.label + "</span>" +
        '<span class="c-tl-time">' + esc(fmtTime(o[st.key])) + "</span>" +
        "</div>";
    }).join("") + "</div>";
  }

  function statusChip(o) {
    if (o.status === "delivered") return '<span class="c-chip done">اتسلّم</span>';
    if (o.status === "on_the_way") return '<span class="c-chip way">في الطريق</span>';
    if (o.status === "canceled") return '<span class="c-chip">اتلغى</span>';
    if (o.status === "rejected") return '<span class="c-chip">مرفوض</span>';
    if (o.status === "accepted") return '<span class="c-chip ok">اتقبل</span>';
    return '<span class="c-chip">جديد</span>';
  }

  function orderCard(o, mine) {
    var acts = "";
    if (!mine) {
      acts = '<button class="btn btn-primary btn-block" type="button" data-claim="' + esc(o.id) + '">استلام الطلب</button>';
    } else if (o.status === "delivered") {
      acts = '<div class="c-delivered"><span class="c-check">✓</span> اتسلّم' +
             (o.delivered_at ? ' · <b>' + esc(fmtTime(o.delivered_at)) + "</b>" : "") + "</div>";
    } else if (o.status === "on_the_way") {
      acts = '<button class="btn btn-primary btn-block c-deliver" type="button" data-adv="delivered" data-id="' + esc(o.id) + '">تم التسليم</button>';
    } else if (o.status === "accepted") {
      acts = '<button class="btn btn-primary btn-block c-deliver" type="button" disabled>تم التسليم</button>' +
             '<p class="c-hint">يتفعّل لما تدوس «استلمت من المطعم» وتكون في الطريق</p>' +
             '<div class="c-act-row">' +
               '<button class="btn btn-primary" type="button" data-adv="picked_up" data-id="' + esc(o.id) + '">استلمت من المطعم</button>' +
               '<button class="btn btn-outline danger" type="button" data-adv="release" data-id="' + esc(o.id) + '">سيب الطلب</button>' +
             "</div>";
    }

    var contact = mine
      ? '<div class="c-cust">' +
          '<div class="c-row"><strong>' + esc(o.customer_name) + '</strong> · <a href="tel:' + esc(o.customer_phone) + '">' + esc(o.customer_phone) + "</a></div>" +
          '<div class="c-addr">' + esc(o.address) + "</div>" +
          (o.notes ? '<div class="c-notes">ملاحظات: ' + esc(o.notes) + "</div>" : "") +
        "</div>"
      : '<div class="c-pool-meta">' +
          (areaName(o.area_id) ? "<span>منطقة التوصيل: <strong>" + esc(areaName(o.area_id)) + "</strong></span>" : "") +
          "<span>" + esc(timeAgo(o.created_at)) + "</span>" +
        "</div>";

    return '' +
      '<li class="c-order' + (mine ? " mine" : "") + '">' +
        '<div class="c-o-top">' +
          '<div class="c-o-titles">' +
            '<div class="c-o-num">طلب رقم ' + esc(o.code || String(o.id).slice(0, 6)) + "</div>" +
            '<div class="c-resto">' + esc(o.restaurant_name) +
              (o.restaurant_area ? ' <span class="c-muted">· ' + esc(o.restaurant_area) + "</span>" : "") + "</div>" +
          "</div>" +
          statusChip(o) +
        "</div>" +
        '<div class="c-o-when">' + esc(fmtWhen(o.created_at)) + "</div>" +
        '<ul class="c-items">' + itemsHtml(o.items) + "</ul>" +
        '<div class="c-total">الإجمالي: <b>' + money(o.total) + "</b>" +
          (o.delivery_fee ? ' <span class="c-fee">· توصيل ' + money(o.delivery_fee) + "</span>" : "") + "</div>" +
        timeline(o) +
        contact +
        (mine && o.restaurant_phone ? '<div class="c-row"><a href="tel:' + esc(o.restaurant_phone) + '">اتصل بالمطعم</a></div>' : "") +
        '<div class="c-acts">' + acts + "</div>" +
      "</li>";
  }

  function renderFeed() {
    var pool = feed.available || [];
    var mine = feed.mine || [];
    $("#poolCount").textContent = pool.length ? pool.length + " طلب" : "";
    $("#mineCount").textContent = mine.length ? mine.length + " طلب" : "";
    $("#poolEmpty").hidden = pool.length > 0;
    $("#mineEmpty").hidden = mine.length > 0;
    $("#poolList").innerHTML = pool.map(function (o) { return orderCard(o, false); }).join("");
    $("#mineList").innerHTML = mine.map(function (o) { return orderCard(o, true); }).join("");
  }

  function loadFeed(silent) {
    return api("/rest/v1/rpc/courier_feed", {}).then(function (d) {
      feed = { available: (d && d.available) || [], mine: (d && d.mine) || [] };
      if (d && d.courier) {
        me.is_available = !!d.courier.is_available;
        if (d.courier.name) me.name = d.courier.name;
        renderAvail();
      }
      renderFeed();
      $("#feedNote").hidden = true;
    }).catch(function (err) {
      if (/COURIER_NOT_APPROVED/.test(err.message || "")) {
        if (me) me.approved = false;
        showPending();
        startPendingPoll();
        return;
      }
      if (!silent) {
        $("#feedNote").textContent = "مش قادرين نجيب الطلبات: " + err.message;
        $("#feedNote").hidden = false;
      }
    });
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(function () { loadFeed(true); }, 20000);
  }
  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
    if (pendingTimer) clearInterval(pendingTimer);
    pendingTimer = null;
  }

  // مستني موافقة الإدارة: بنسأل السيرفر كل 20 ثانية لحد ما يتفعّل
  function startPendingPoll() {
    if (pendingTimer) clearInterval(pendingTimer);
    pendingTimer = setInterval(checkApproval, 20000);
  }

  function checkApproval() {
    if (!session) return Promise.resolve();
    return api("/rest/v1/rpc/courier_me", {}).then(function (d) {
      me = d || { registered: false };
      if (me.registered && me.approved) {
        stopPolling();
        toast("حسابك اتفعّل، أهلاً بيك");
        showApp();
        loadFeed();
        startPolling();
      } else if (!me.registered) {
        showApp();
      } else {
        showPending();
      }
    }).catch(function () {});
  }

  /* ---------------- الدخول (إيميل / جوجل) ---------------- */
  function showLoginNote(msg) {
    var el = $("#loginNote");
    el.textContent = msg;
    el.hidden = false;
  }

  function checkProviders() {
    return fetch(SUPABASE_URL + "/auth/v1/settings", { headers: { apikey: ANON } })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var ext = (d && d.external) || {};
        var g = !!ext.google, em = !!ext.email;
        $("#googleBtn").hidden = !g;
        $("#orSep").hidden = !g;
        if (!em) {
          $("#emailBtn").disabled = true;
          showLoginNote("الدخول بالإيميل مش متفعّل في إعدادات المشروع دلوقتي.");
        }
        if (!g && !em) showLoginNote("مفيش طريقة دخول متفعّلة دلوقتي، كلّم الإدارة.");
        return { google: g, email: em };
      })
      .catch(function () { return { google: false, email: true }; });
  }

  function sendLink(email) {
    var btn = $("#emailBtn"), err = $("#emailErr");
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = "بنبعت…";
    var back = location.origin + location.pathname;
    return fetch(SUPABASE_URL + "/auth/v1/otp?redirect_to=" + encodeURIComponent(back), {
      method: "POST",
      headers: { "apikey": ANON, "Authorization": "Bearer " + ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, create_user: true })
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = null;
        try { d = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) {
          var msg = (d && (d.msg || d.message || d.error_description || d.error)) || ("HTTP " + r.status);
          var e2 = new Error(msg);
          e2.status = r.status;
          throw e2;
        }
        return d;
      });
    }).then(function () {
      btn.disabled = false;
      btn.textContent = "ابعتلي لينك الدخول";
      $("#sentTo").textContent = email;
      $("#emailForm").hidden = true;
      $("#emailSent").hidden = false;
      $("#loginNote").hidden = true;
      toast("بعتنا اللينك على إيميلك");
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = "ابعتلي لينك الدخول";
      var m = e.message || "";
      if (e.status === 429 || /rate limit|too many/i.test(m)) {
        m = "بعتنا لينكات كتير دلوقتي، استنى شوية وجرب تاني.";
      } else if (/invalid/i.test(m) && /email/i.test(m)) {
        m = "الإيميل ده مش مظبوط، راجع الكتابة.";
      }
      err.textContent = m;
      err.hidden = false;
    });
  }

  function startGoogle() {
    var back = location.origin + location.pathname;
    location.href = SUPABASE_URL + "/auth/v1/authorize?provider=google&redirect_to=" + encodeURIComponent(back);
  }

  /* ---------------- التشغيل ---------------- */
  function showClosed() {
    stopPolling();
    $("#loginView").hidden = true;
    $("#appView").hidden = true;
    if ($("#pendingView")) $("#pendingView").hidden = true;
    if ($("#closedView")) $("#closedView").hidden = false;
  }

  function courierEnabled() {
    return fetch(SUPABASE_URL + "/rest/v1/rpc/flag_enabled", {
      method: "POST",
      headers: { "apikey": ANON, "Authorization": "Bearer " + ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ p_name: "courier_enabled" })
    }).then(function (r) { return r.json(); })
      .then(function (v) { return v === true; })
      .catch(function () { return false; });
  }

  function boot() {
    courierEnabled().then(function (on) {
      if (!on) { showClosed(); return; }
      startApp();
    });
  }

  function startApp() {
    var hp = hashParams();
    var hashErr = hp.error_description || hp.error || "";
    if (hashErr) {
      clearHash();
      showLogin();
      checkProviders();
      showLoginNote("اللينك مش شغّال (" + hashErr + "). اللينك بيبقى صالح مرة واحدة، ابعت واحد جديد من تحت.");
      return;
    }

    var fromHash = readHashSession();
    loadSession();
    if (fromHash) saveSession(fromHash);

    if (!session) {
      showLogin();
      checkProviders();
      return;
    }

    api("/rest/v1/rpc/courier_me", {}).then(function (d) {
      me = d || { registered: false };
      if (me.registered && !me.approved) {
        showPending();
        startPendingPoll();
        return;
      }
      showApp();
      if (me.registered && me.has_phone) {
        loadFeed();
        startPolling();
      }
    }).catch(function (err) {
      if (err.status === 401) { logout(); return; }
      showLogin();
      $("#loginNote").textContent = "حصلت مشكلة في الدخول: " + err.message;
      $("#loginNote").hidden = false;
    });
  }

  if ($("#pendingRefresh")) $("#pendingRefresh").addEventListener("click", function () {
    toast("بنسأل على حالة حسابك…");
    checkApproval();
  });
  if ($("#pendingLogout")) $("#pendingLogout").addEventListener("click", logout);

  $("#googleBtn").addEventListener("click", startGoogle);
  $("#logoutBtn").addEventListener("click", logout);

  $("#emailForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("#cEmail").value.trim();
    var err = $("#emailErr");
    err.hidden = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      err.textContent = "اكتب إيميل صحيح";
      err.hidden = false;
      return;
    }
    sendLink(email);
  });

  $("#resendBtn").addEventListener("click", function () {
    var email = $("#sentTo").textContent.trim();
    if (!email) { $("#emailSent").hidden = true; $("#emailForm").hidden = false; return; }
    sendLink(email);
  });

  $("#setupForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("#cName").value.trim();
    var phone = $("#cPhone").value.trim().replace(/[^\d+]/g, "");
    var err = $("#setupErr");
    err.hidden = true;
    if (name.length < 2) { err.textContent = "اكتب اسمك"; err.hidden = false; return; }
    if (phone.replace(/\D/g, "").length < 9) { err.textContent = "اكتب رقم موبايل صحيح"; err.hidden = false; return; }
    var btn = $("#setupBtn");
    btn.disabled = true;
    api("/rest/v1/rpc/courier_register", { p_name: name, p_phone: phone })
      .then(function (d) {
        btn.disabled = false;
        me = { registered: true, name: d.name, phone: d.phone, is_available: d.is_available, has_phone: d.has_phone, email: d.email, approved: d.approved };
        if (!d.approved) {
          showPending();
          startPendingPoll();
          toast("حسابك اتعمل، مستني موافقة الإدارة");
          return;
        }
        showApp();
        loadFeed();
        startPolling();
        toast("أهلاً " + (d.name || "") + "، دلوقتي تقدر تستلم طلبات");
      })
      .catch(function (e2) {
        btn.disabled = false;
        err.textContent = e2.message;
        err.hidden = false;
      });
  });

  $("#availBtn").addEventListener("click", function () {
    var next = !(me && me.is_available);
    api("/rest/v1/rpc/courier_set_available", { p_available: next }).then(function (d) {
      me.is_available = !!d.is_available;
      renderAvail();
      toast(me.is_available ? "بقيت متاح للطلبات" : "وقفت استلام الطلبات");
      loadFeed(true);
    }).catch(function (e) { toast(e.message); });
  });

  $("#poolList").addEventListener("click", function (e) {
    var b = e.target.closest("[data-claim]");
    if (!b) return;
    b.disabled = true;
    api("/rest/v1/rpc/courier_claim", { p_order: b.getAttribute("data-claim") })
      .then(function () {
        toast("الطلب بقى معاك. روح استلمه من المطعم.");
        return loadFeed();
      })
      .catch(function (err) {
        b.disabled = false;
        if (/COURIER_NOT_APPROVED/.test(err.message || "")) { showPending(); startPendingPoll(); }
        else toast(err.message === "ORDER_NOT_AVAILABLE" ? "حد تاني سبقك على الطلب" : err.message);
        loadFeed(true);
      });
  });

  $("#mineList").addEventListener("click", function (e) {
    var b = e.target.closest("[data-adv]");
    if (!b) return;
    b.disabled = true;
    var action = b.getAttribute("data-adv");
    api("/rest/v1/rpc/courier_advance", { p_order: b.getAttribute("data-id"), p_action: action })
      .then(function (d) {
        if (action === "delivered") toast("تمام، الطلب اتسلم");
        else if (action === "picked_up") toast("الطلب في الطريق للعميل");
        else toast("الطلب رجع للبول");
        return loadFeed();
      })
      .catch(function (err) {
        b.disabled = false;
        toast(err.message);
        loadFeed(true);
      });
  });


  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
