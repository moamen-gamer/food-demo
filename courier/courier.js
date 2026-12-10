/* ==========================================================================
   Alex Food — تطبيق المناديب (المرحلة الأولى)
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

  // توكن جوجل بيرجع في الهاش بعد الـredirect
  function readHashSession() {
    var h = String(location.hash || "").replace(/^#/, "");
    if (!h) return null;
    var p = {};
    h.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " "));
    });
    if (!p.access_token) return null;
    var s = {
      access_token: p.access_token,
      refresh_token: p.refresh_token || "",
      expires_at: Date.now() + (Number(p.expires_in || 3600) - 60) * 1000
    };
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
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
  }

  function showApp() {
    $("#loginView").hidden = true;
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

  function orderCard(o, mine) {
    var acts = "";
    if (!mine) {
      acts = '<button class="btn btn-primary btn-block" type="button" data-claim="' + esc(o.id) + '">استلم الطلب</button>';
    } else if (o.status === "accepted") {
      acts = '<button class="btn btn-primary" type="button" data-adv="picked_up" data-id="' + esc(o.id) + '">استلمت من المطعم</button>' +
             '<button class="btn btn-outline danger" type="button" data-adv="release" data-id="' + esc(o.id) + '">سيب الطلب</button>';
    } else if (o.status === "on_the_way") {
      acts = '<button class="btn btn-primary" type="button" data-adv="delivered" data-id="' + esc(o.id) + '">سلّمت الطلب</button>';
    } else if (o.status === "delivered") {
      acts = '<span class="c-done">اتسلّم</span>';
    }
    return '' +
      '<li class="c-order' + (mine ? " mine" : "") + '">' +
        '<div class="c-o-head">' +
          '<span class="c-code">#' + esc(o.code || String(o.id).slice(0, 6)) + '</span>' +
          '<span class="c-fee">توصيل ' + money(o.delivery_fee) + '</span>' +
        '</div>' +
        '<div class="c-resto">' + esc(o.restaurant_name) + (o.restaurant_area ? ' · <span class="c-muted">' + esc(o.restaurant_area) + "</span>" : "") + "</div>" +
        (o.restaurant_phone ? '<div class="c-row"><a href="tel:' + esc(o.restaurant_phone) + '">اتصل بالمطعم</a></div>' : "") +
        '<ul class="c-items">' + itemsHtml(o.items) + "</ul>" +
        '<div class="c-row"><strong>' + esc(o.customer_name) + "</strong> · <a href=\"tel:" + esc(o.customer_phone) + '">' + esc(o.customer_phone) + "</a></div>" +
        '<div class="c-addr">' + esc(o.address) + "</div>" +
        (o.notes ? '<div class="c-notes">ملاحظات: ' + esc(o.notes) + "</div>" : "") +
        '<div class="c-total">الإجمالي ' + money(o.total) + "</div>" +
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
  }

  /* ---------------- الدخول بجوجل ---------------- */
  function checkGoogle() {
    return fetch(SUPABASE_URL + "/auth/v1/settings", { headers: { apikey: ANON } })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var on = !!(d && d.external && d.external.google);
        if (!on) {
          $("#googleBtn").disabled = true;
          $("#googleNote").textContent = "الدخول بجوجل لسه مش متفعّل في إعدادات المشروع. لما يتفعّل الزر ده هيشتغل على طول.";
          $("#googleNote").hidden = false;
        }
        return on;
      })
      .catch(function () { return true; });
  }

  function startGoogle() {
    var back = location.origin + location.pathname;
    location.href = SUPABASE_URL + "/auth/v1/authorize?provider=google&redirect_to=" + encodeURIComponent(back);
  }

  /* ---------------- التشغيل ---------------- */
  function boot() {
    var fromHash = readHashSession();
    loadSession();
    if (fromHash) saveSession(fromHash);

    if (!session) {
      showLogin();
      checkGoogle();
      return;
    }

    api("/rest/v1/rpc/courier_me", {}).then(function (d) {
      me = d || { registered: false };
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

  $("#googleBtn").addEventListener("click", startGoogle);
  $("#logoutBtn").addEventListener("click", logout);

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
        me = { registered: true, name: d.name, phone: d.phone, is_available: d.is_available, has_phone: d.has_phone, email: d.email };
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
        toast(err.message === "ORDER_NOT_AVAILABLE" ? "حد تاني سبقك على الطلب" : err.message);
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
