/* ==========================================================================
   حساب العميل — مربوط برقم الموبايل، محفوظ في Supabase
   الجلسة ليها توكن، فإضافة كود تحقق (OTP) بعدين = خطوة قبل إصدار التوكن،
   من غير أي تغيير في باقي الموقع.
   ========================================================================== */
(function () {
  "use strict";

  var KEY = "af_session_v1";
  var API = window.DATA_CONFIG || {};
  var BASE = String(API.supabaseUrl || "").replace(/\/+$/, "");
  var KEY_ANON = API.supabaseAnonKey || "";
  var LABELS = { home: "البيت", work: "الشغل", other: "غيره" };
  var STATUS = { new: "بانتظار التأكيد", accepted: "اتقبل", on_the_way: "في الطريق", rejected: "مرفوض", delivered: "اتسلّم", canceled: "ملغي" };

  var S = {
    token: "",
    customer: null,
    addresses: [],
    orders: [],
    busy: false,
    editing: null,
    ratingFor: null,
    ratingValue: 5,
    ratingText: "",
    err: "",
    perr: "",
    deviceCode: "",
    loadErr: "",
    pickedAddrId: null,
    addrTouched: false,
    hiddenOrders: {},
    support: []
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function money(n) { return window.AF ? window.AF.money(n) : Number(n) + " ج.م"; }
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function loadToken() {
    try { S.token = localStorage.getItem(KEY) || ""; } catch (e) { S.token = ""; }
    return S.token;
  }
  function saveToken(t) {
    S.token = t || "";
    try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch (e) {}
  }
  function rpc(name, body) {
    if (!BASE) return Promise.reject(new Error("NO_DB"));
    return fetch(BASE + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        "apikey": KEY_ANON,
        "Authorization": "Bearer " + KEY_ANON,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body || {})
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
        if (!res.ok) {
          var msg = (data && (data.message || data.hint)) || ("HTTP " + res.status);
          throw new Error(msg);
        }
        return data;
      });
    });
  }

  /* رقم الإصدار من version.json نفسه، عشان ما يتعارضش مع نسخة التطبيق */
  function showVersion() {
    var el = $("#appVersionLabel");
    if (!el) return;
    fetch("version.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && d.version) el.textContent = "الإصدار " + d.version;
      })
      .catch(function () {});
  }

  function phonePretty(p) { return String(p || "").replace(/^\+20/, "0"); }
  function areaName(id) { return (window.areaName && window.areaName(id)) || ""; }

  function fillAreas() {
    ["#custAddrArea", "#coAddrArea"].forEach(function (sel) {
      var host = $(sel);
      if (!host || !window.ALEX_AREAS || host.dataset.filled === "1") return;
      var html = '<option value="">اختار المنطقة</option>';
      window.ALEX_AREAS.forEach(function (g) {
        html += '<optgroup label="' + esc(g.name) + '">';
        g.areas.forEach(function (a) {
          var on = window.isAreaActive ? window.isAreaActive(a.id) : true;
          html += '<option value="' + a.id + '"' + (on ? "" : " disabled") + ">" +
            esc(a.name) + (on ? "" : " — قريبًا") + "</option>";
        });
        html += "</optgroup>";
      });
      host.innerHTML = html;
      host.dataset.filled = "1";
    });
  }

  /* ---------------- الجلسة ---------------- */
  function setLoadErr(msg) {
    S.loadErr = msg || "";
    var el = $("#loadErr");
    if (!el) return;
    el.hidden = !S.loadErr;
    var t = $("#loadErrText");
    if (t) t.textContent = S.loadErr;
  }

  function refresh() {
    if (!loadToken()) { S.customer = null; S.addresses = []; S.orders = []; setLoadErr(""); render(); return Promise.resolve(); }
    return rpc("customer_fetch", { p_token: S.token }).then(function (data) {
      setLoadErr("");
      S.customer = data.customer;
      S.addresses = data.addresses || [];
      S.orders = data.orders || [];
      render();
      loadHidden();
      loadSupport();
      if (window.AF && window.AF.syncFavs) window.AF.syncFavs();
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      if (m.indexOf("SESSION_INVALID") >= 0) {
        saveToken("");
        S.customer = null; S.addresses = []; S.orders = [];
        setLoadErr("");
        render();
        return;
      }
      /* مشكلة نت أو سيرفر: منمسحش حاجة — بنسيب آخر بيانات معروفة ونقول للعميل إنها مش متحدّثة */
      setLoadErr("مش قادرين نحمّل حسابك دلوقتي — النت قطع أو السيرفر مش بيرد. بياناتك زي ما هي، جرّب تاني.");
      render();
    });
  }

  /* ---------------- طلبات اتشالت من قايمة العميل ---------------- */
  function loadHidden() {
    if (!S.token) { S.hiddenOrders = {}; return Promise.resolve(); }
    return rpc("customer_hidden_ids", { p_token: S.token }).then(function (d) {
      var map = {};
      (Array.isArray(d) ? d : []).forEach(function (id) { map[id] = 1; });
      S.hiddenOrders = map;
      renderOrders();
    }).catch(function () {});
  }

  /* ---------------- الدعم الفني (شات) ---------------- */
  function loadSupport() {
    if (!S.token) { S.support = []; renderSupport(); return Promise.resolve(); }
    return rpc("customer_support_list", { p_token: S.token }).then(function (d) {
      S.support = Array.isArray(d) ? d : [];
      renderSupport();
    }).catch(function () {});
  }

  function renderSupport() {
    var host = $("#supThread");
    if (!host) return;
    var list = S.support || [];
    var empty = $("#supEmpty");
    if (empty) empty.hidden = list.length > 0;
    host.innerHTML = list.map(function (m) {
      var mine = m.sender !== "shop";
      var when = "";
      try {
        when = new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(m.created_at));
      } catch (e) { when = ""; }
      return '<div class="sup-msg ' + (mine ? "me" : "shop") + '">' +
        '<div class="sup-bubble">' + esc(m.body) + "</div>" +
        '<div class="sup-time">' + esc(when) + "</div></div>";
    }).join("");
    host.scrollTop = host.scrollHeight;
  }

  function sendSupport() {
    var ta = $("#supInput");
    if (!ta) return;
    var body = String(ta.value || "").trim();
    if (!body) return;
    if (!S.token) { window.AF && window.AF.toast("ادخل بحسابك الأول عشان تكلم الدعم"); return; }
    var btn = $("#supSend");
    if (btn) btn.disabled = true;
    rpc("customer_support_send", { p_token: S.token, p_body: body }).then(function () {
      ta.value = "";
      return loadSupport();
    }).catch(function () {
      window.AF && window.AF.toast("مقدرناش نبعت الرسالة دلوقتي — جرّب تاني");
    }).finally(function () { if (btn) btn.disabled = false; });
  }

  /* ---------------- حساب الجهاز ---------------- */
  var DEV_KEY = "af_device_v1";

  function deviceSecret() {
    var s = "";
    try { s = localStorage.getItem(DEV_KEY) || ""; } catch (e) { s = ""; }
    if (s && s.length >= 32) return s;
    var bytes = new Uint8Array(32);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < 32; i++) bytes[i] = Math.floor(Math.random() * 256);
    s = Array.prototype.map.call(bytes, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    try { localStorage.setItem(DEV_KEY, s); } catch (e) {}
    return s;
  }

  function deviceLogin() {
    S.busy = true; S.err = ""; render();
    return rpc("customer_device_login", { p_secret: deviceSecret() }).then(function (d) {
      saveToken(d.token);
      S.deviceCode = d.device_code || "";
      return refresh();
    }).catch(function () {
      S.err = "مقدرناش نفتح حسابك على الجهاز ده — حدّث الصفحة وجرب تاني";
      render();
    }).finally(function () { S.busy = false; render(); });
  }

  /* ---------------- العناوين ---------------- */
  function openAddrForm(addr) {
    fillAreas();
    S.editing = addr || null;
    $("#custAddrFormTitle").textContent = addr ? "تعديل العنوان" : "عنوان جديد";
    $("#custAddrLabel").value = addr ? addr.label : "home";
    $("#custAddrArea").value = addr && addr.area_id ? addr.area_id : "";
    $("#custAddrDetails").value = addr ? addr.details : "";
    $("#custAddrDefault").checked = addr ? !!addr.is_default : S.addresses.length === 0;
    $("#custAddrForm").hidden = false;
    if ($("#custAddrForm").scrollIntoView) $("#custAddrForm").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function saveAddress(e) {
    if (e) e.preventDefault();
    var areaId = $("#custAddrArea").value;
    var details = $("#custAddrDetails").value.trim();
    if (!areaId) { window.AF && window.AF.toast("اختار المنطقة"); return; }
    if (window.isAreaActive && !window.isAreaActive(areaId)) {
      window.AF && window.AF.toast("المنطقة دي لسه مش متاحة للتوصيل — اختار منطقة متاحة");
      return;
    }
    if (details.length < 4) { window.AF && window.AF.toast("اكتب الشارع ورقم العمارة"); return; }
    S.busy = true; render();
    rpc("customer_save_address", {
      p_token: S.token,
      p_label: $("#custAddrLabel").value,
      p_area_id: areaId,
      p_area_name: areaName(areaId),
      p_details: details,
      p_is_default: $("#custAddrDefault").checked,
      p_id: S.editing ? S.editing.id : null
    }).then(function () {
      $("#custAddrForm").hidden = true;
      S.editing = null;
      return refresh();
    }).then(function () {
      window.AF && window.AF.toast("العنوان اتحفظ");
    }).catch(function () {
      window.AF && window.AF.toast("مقدرناش نحفظ العنوان");
    }).finally(function () { S.busy = false; render(); });
  }

  function delAddress(id) {
    if (!window.confirm("تحذف العنوان ده؟")) return;
    rpc("customer_delete_address", { p_token: S.token, p_id: id }).then(function () {
      if (S.pickedAddrId === id) {
        S.pickedAddrId = null;
        S.addrTouched = false;
        var f = $("#fAddress");
        if (f) f.value = "";
      }
      return refresh();
    }).then(function () {
      var v = document.getElementById("view-checkout");
      if (v && !v.hidden) prefillCheckout();
      window.AF && window.AF.toast("العنوان اتحذف");
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      window.AF && window.AF.toast(m.indexOf("ADDRESS_NOT_FOUND") >= 0 ? "العنوان ده مش موجود خلاص" : "مقدرناش نحذف العنوان");
    });
  }

  function setDefault(id) {
    rpc("customer_set_default", { p_token: S.token, p_id: id }).then(function () {
      return refresh();
    }).then(function () {
      renderCheckoutPicks();
      window.AF && window.AF.toast("بقى العنوان الافتراضي");
    }).catch(function () {
      window.AF && window.AF.toast("مقدرناش نغيّر الافتراضي");
    });
  }

  function defaultAddress() {
    return S.addresses.filter(function (a) { return a.is_default; })[0] || S.addresses[0] || null;
  }

  /* ---------------- الطلبات ---------------- */
  function reorder(order) {
    var AF = window.AF;
    if (!AF) return;
    var resto = AF.restaurantById(order.restaurant_id);
    var items = (order.items || []).filter(function (i) { return i.dish_id; });
    if (!resto || !items.length) { AF.toast("مقدرناش نعيد الطلب ده — الأصناف اتغيرت"); return; }
    var found = items.filter(function (i) { return AF.findDish(i.dish_id); });
    if (!found.length) { AF.toast("الأصناف دي مش موجودة في المنيو دلوقتي"); return; }
    AF.state.cart = { restaurantId: resto.id, items: {}, meta: {} };
    found.forEach(function (i, idx) {
      var dish = AF.findDish(i.dish_id).dish;
      var delta = Number(i.price || 0) - Number(dish.price || 0);
      var key = i.dish_id;
      if (i.options || i.note) {
        key = i.dish_id + "~saved" + idx;
        AF.state.cart.meta[key] = {
          dishId: i.dish_id,
          opts: i.options ? [{ gid: "saved", cid: "saved" + idx, name: i.options, price: delta }] : [],
          note: i.note || ""
        };
      }
      AF.state.cart.items[key] = Number(i.qty) || 1;
    });
    AF.saveCart();
    AF.updateBadges();
    AF.renderCart();
    AF.go("cart");
    AF.toast("رجعنا أصناف الطلب للسلة");
  }

  var TRACK = ["اتعمل الطلب", "المطعم وافق", "في الطريق", "اتسلّم"];

  function timeShort(iso) {
    if (!iso) return "";
    try { return new Intl.DateTimeFormat("ar-EG", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)); }
    catch (e) { return ""; }
  }

  // تتبع الطلب: نفس حالات اللوحة (جديد ← مقبول ← اتسلّم)
  function trackBlock(o) {
    if (o.status === "canceled") {
      return '<div class="track is-rejected"><span class="tk-x">✕</span> الطلب اتلغى' +
        (o.canceled_at ? " · " + timeShort(o.canceled_at) : "") + "</div>";
    }
    if (o.status === "rejected") {
      return '<div class="track is-rejected"><span class="tk-x">✕</span> المطعم رفض الطلب' +
        (o.rejected_at ? " · " + timeShort(o.rejected_at) : "") + "</div>";
    }
    var done = 0;
    if (o.status === "new") done = 1;
    else if (o.status === "accepted") done = 2;
    else if (o.status === "on_the_way") done = 3;
    else if (o.status === "delivered") done = 4;
    var times = [o.created_at, o.accepted_at, o.on_the_way_at, o.delivered_at];
    var html = '<div class="track">';
    TRACK.forEach(function (name, i) {
      var cls = i < done ? "done" : (i === done ? "now" : "");
      html += '<span class="tk-step ' + cls + '"><span class="tk-dot"></span><span class="tk-name">' + name +
        (times[i] ? "<small>" + timeShort(times[i]) + "</small>" : "") + "</span></span>";
    });
    html += "</div>";
    if (o.status !== "delivered") html += '<div class="tk-hint">الحالة بتتحدث لوحدها</div>';
    return html;
  }

  function starsHtml(n) {
    var out = "";
    for (var i = 1; i <= 5; i++) out += '<span class="star' + (i <= n ? " on" : "") + '">★</span>';
    return '<span class="stars">' + out + "</span>";
  }

  // التقييم بيتفتح بس للطلب اللي اتسلّم، ومرة واحدة لكل طلب
  function reviewBlock(o) {
    if (o.status !== "delivered") return "";
    if (o.review && o.review.rating) {
      return '<div class="order-review">تقييمك: ' + starsHtml(o.review.rating) +
        (o.review.comment ? '<span class="rev-comment">' + esc(o.review.comment) + "</span>" : "") + "</div>";
    }
    if (S.ratingFor === o.id) {
      var stars = "";
      for (var i = 1; i <= 5; i++) {
        stars += '<button type="button" class="star-btn' + (i <= S.ratingValue ? " on" : "") + '" data-star="' + i + '" aria-label="' + i + ' نجوم">★</button>';
      }
      return '<div class="review-form">' +
        '<div class="rev-title">قيّم طلبك' + (o.restaurant_name ? " من " + esc(o.restaurant_name) : "") + "</div>" +
        '<div class="rev-stars">' + stars + "</div>" +
        '<textarea class="rev-text" rows="2" placeholder="اكتب رأيك (اختياري)">' + esc(S.ratingText || "") + "</textarea>" +
        '<div class="rev-actions">' +
          '<button type="button" class="btn btn-primary btn-sm" data-rev-submit="' + esc(o.id) + '">ابعت التقييم</button>' +
          '<button type="button" class="link-btn" data-rev-cancel="1">إلغاء</button>' +
        "</div>" +
      "</div>";
    }
    return '<button class="btn btn-outline btn-sm rate-btn" data-rate="' + esc(o.id) + '" type="button">قيّم الطلب</button>';
  }

  function submitReview(orderId) {
    S.busy = true;
    rpc("customer_review_submit", {
      p_token: S.token, p_order_id: orderId, p_rating: S.ratingValue, p_comment: S.ratingText || ""
    }).then(function () {
      S.ratingFor = null; S.ratingText = ""; S.ratingValue = 5;
      return refresh();
    }).then(function () {
      window.AF && window.AF.toast("شكراً! تقييمك اتسجل");
    }).catch(function (e) {
      var m = String(e.message || "");
      window.AF && window.AF.toast(m.indexOf("ORDER_NOT_DELIVERED") >= 0 ? "الطلب لسه متسلمش" : "مقدرناش نسجل التقييم دلوقتي");
    }).finally(function () { S.busy = false; });
  }

  function orderCard(o) {
    var st = STATUS[o.status] || o.status || "";
    var items = (o.items || []).map(function (i) { return i.qty + " × " + i.name; }).join(" · ");
    var when = "";
    try {
      when = new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(o.created_at));
    } catch (e) { when = o.created_at || ""; }
    return '' +
      '<li class="order-card">' +
        '<div class="order-top">' +
          '<span class="order-id">طلب رقم <span dir="ltr">' + esc(o.code || "") + "</span></span>" +
          '<span class="order-status">' + esc(st) + "</span>" +
        "</div>" +
        (o.restaurant_name ? '<div class="order-resto">' + esc(o.restaurant_name) + "</div>" : "") +
        '<div class="order-meta">' + esc(when) + "</div>" +
        '<div class="order-items">' + esc(items) + "</div>" +
        '<div class="order-total">الإجمالي: ' + money(o.total) + "</div>" +
        trackBlock(o) +
        (o.status === "new"
          ? '<button class="btn btn-outline btn-sm cancel-order-btn" data-cancel-order="' + esc(o.id) + '" type="button">إلغاء الطلب</button>'
          : "") +
        '<button class="btn btn-outline btn-sm reorder-btn" data-reorder="' + esc(o.id) + '" type="button">أعد الطلب</button>' +
        (o.status === "canceled" || o.status === "rejected"
          ? '<button class="btn btn-outline btn-sm hide-order-btn" data-hide-order="' + esc(o.id) + '" type="button">مسح</button>'
          : "") +
        reviewBlock(o) +
      "</li>";
  }

  // كارت لطلب على الجهاز لسه مش متأكد إنه في النظام — للعميل اللي مش داخل بحساب بس
  function localCard(o) {
    return '' +
      '<li class="order-card">' +
        '<div class="order-top"><span class="order-id">طلب رقم <span dir="ltr">' + esc(o.number) + "</span></span>" +
        '<span class="order-status">' + esc(o.status) + "</span></div>" +
        (o.restaurantName ? '<div class="order-resto">' + esc(o.restaurantName) + "</div>" : "") +
        '<div class="order-meta">' + esc(o.dateLabel) + "</div>" +
        (o.schedLabel ? '<div class="order-sched">مجدول ' + esc(o.schedLabel) + "</div>" : "") +
        '<div class="order-items">' + esc((o.items || []).map(function (i) { return i.qty + " × " + i.name; }).join(" · ")) + "</div>" +
        '<div class="order-total">الإجمالي: ' + money(o.total) + "</div>" +
      "</li>";
  }

  function renderOrders() {
    var listEl = $("#ordersList");
    var emptyEl = $("#ordersEmpty");
    if (!listEl) return;
    var remote = S.customer ? S.orders.filter(function (o) { return !S.hiddenOrders[o.id]; }) : [];
    var html;
    if (S.customer) {
      // داخل بحساب: اللي بيظهر هو اللي في النظام بس، وأي كارت قديم مش موجود في النظام بيتشال
      html = remote.map(orderCard).join("");
      var local = (window.AF && window.AF.state && window.AF.state.orders) || [];
      var codes = {};
      remote.forEach(function (o) { codes[o.code] = 1; });
      var nowMs = Date.now();
      var kept = local.filter(function (o) {
        if (codes[o.number]) return true;
        var t = Date.parse(o.iso || "");
        if (!t) return false;
        // طلب لسه اتسجل دلوقتي: بنستنى السيرفر يلحقه قبل ما نحكم إنه مش موجود
        return (nowMs - t) < 120000;
      });
      if (kept.length !== local.length && window.AF.setOrders) window.AF.setOrders(kept);
    } else {
      // من غير حساب مفيش قايمة من السيرفر، فبنعرض اللي اتسجل من الجهاز ده
      html = ((window.AF && window.AF.state && window.AF.state.orders) || []).map(localCard).join("");
    }
    listEl.innerHTML = html;
    if (emptyEl) emptyEl.hidden = !!html;
  }

  /* ---------------- شاشة الترحيب (أول فتح) ---------------- */
  var WELCOME_KEY = "af_welcomed_v1";

  function welcomedAlready() {
    try { return localStorage.getItem(WELCOME_KEY) === "1"; } catch (e) { return true; }
  }

  function markWelcomed() {
    try { localStorage.setItem(WELCOME_KEY, "1"); } catch (e) {}
  }

  function welcomeNeeded() {
    if (welcomedAlready()) return false;
    var c = S.customer || {};
    return !(String(c.name || "").trim() || String(c.phone || "").trim());
  }

  function maybeShowWelcome() {
    if (location.hash === "#welcome") return;
    if (welcomeNeeded()) { location.replace("#welcome"); return; }
    markWelcomed();
  }

  function withSession(fn) {
    if (S.token) return Promise.resolve(fn());
    return deviceLogin().then(function () {
      if (!S.token) throw new Error("NO_SESSION");
      return fn();
    });
  }

  function showSheet(which) {
    var start = $("#wlStartSheet"), have = $("#wlHaveSheet"), main = $(".welcome");
    if (main) main.hidden = !!which;
    if (start) start.hidden = which !== "start";
    if (have) have.hidden = which !== "have";
    if (which === "start" && $("#wlName")) $("#wlName").focus();
    if (which === "have" && $("#wlOldPhone")) $("#wlOldPhone").focus();
  }

  function wlErr(sel, msg) {
    var el = $(sel);
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  }

  function welcomeRegister() {
    var n = (($("#wlName") || {}).value || "").trim();
    var p = (($("#wlPhone") || {}).value || "").replace(/[\s-]/g, "");
    wlErr("#wlStartErr", "");
    if (n.length < 2) { wlErr("#wlStartErr", "اكتب اسمك (حرفين على الأقل)"); return; }
    if (!/^01[0125][0-9]{8}$/.test(p)) { wlErr("#wlStartErr", "اكتب رقم موبايل صحيح من 11 رقم يبدأ بـ 01"); return; }
    var btn = $("#wlStartSave");
    if (btn) { btn.disabled = true; btn.textContent = "بنعمل الحساب..."; }
    withSession(function () {
      return rpc("customer_update_profile", { p_token: S.token, p_name: n, p_phone: p });
    }).then(function () {
      return refresh();
    }).then(function () {
      markWelcomed();
      if (window.AF && window.AF.toast) window.AF.toast("أهلا بيك يا " + n.split(/\s+/)[0]);
      location.hash = "#home";
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      wlErr("#wlStartErr", m.indexOf("PHONE_INVALID") > -1
        ? "الرقم ده مش صح، أو مستخدم على حساب تاني"
        : "مقدرناش نعمل الحساب دلوقتي — جرّب تاني");
    }).then(function () {
      var b = $("#wlStartSave");
      if (b) { b.disabled = false; b.textContent = "إنشاء الحساب"; }
    });
  }

  function welcomeClaim() {
    var p = (($("#wlOldPhone") || {}).value || "").replace(/[\s-]/g, "");
    var code = (($("#wlCode") || {}).value || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    wlErr("#wlHaveErr", "");
    if (!/^01[0125][0-9]{8}$/.test(p)) { wlErr("#wlHaveErr", "اكتب رقم الموبايل اللي طلبت بيه قبل كده"); return; }
    if (!/^[A-F0-9]{8}$/.test(code)) { wlErr("#wlHaveErr", "كود الجهاز 8 حروف وأرقام، زي B6643C17"); return; }
    var btn = $("#wlHaveSave");
    if (btn) { btn.disabled = true; btn.textContent = "بننقل حسابك..."; }
    withSession(function () {
      return rpc("customer_claim_device", { p_code: code, p_phone: p, p_secret: deviceSecret() });
    }).then(function (d) {
      return refresh().then(function () { return d; });
    }).then(function (d) {
      markWelcomed();
      if (window.AF && window.AF.toast) {
        window.AF.toast("اتنقلت " + Number((d && d.orders) || 0) + " طلب على الجهاز ده");
      }
      location.hash = "#home";
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      wlErr("#wlHaveErr", m.indexOf("ACCOUNT_NOT_FOUND") > -1
        ? "مفيش حساب بالرقم والكود دول — راجع الكود من «حسابي» على الموبايل القديم"
        : m.indexOf("SAME_DEVICE") > -1
          ? "ده نفس الجهاز — حسابك موجود هنا بالفعل"
          : "مقدرناش ننقل الحساب دلوقتي — جرّب تاني");
    }).then(function () {
      var b = $("#wlHaveSave");
      if (b) { b.disabled = false; b.textContent = "نقل حسابي على الجهاز ده"; }
    });
  }

  function bindWelcome() {
    var s1 = $("#wlStart"), s2 = $("#wlHave"), s3 = $("#wlSkip");
    if (s1) s1.addEventListener("click", function () { showSheet("start"); });
    if (s2) s2.addEventListener("click", function () { showSheet("have"); });
    if (s3) s3.addEventListener("click", function () { markWelcomed(); location.hash = "#home"; });
    var b1 = $("#wlStartBack"), b2 = $("#wlHaveBack");
    if (b1) b1.addEventListener("click", function () { showSheet(null); });
    if (b2) b2.addEventListener("click", function () { showSheet(null); });
    var g1 = $("#wlStartSave"), g2 = $("#wlHaveSave");
    if (g1) g1.addEventListener("click", welcomeRegister);
    if (g2) g2.addEventListener("click", welcomeClaim);
  }

  /* ---------------- حفظ الاسم والموبايل من الشيك أوت ---------------- */
  // نفس مسار «حفظ البيانات» في حسابي، عشان العميل ميكتبهمش كل طلب
  function saveCheckoutProfile(name, phone) {
    if (!S.token) return Promise.resolve();
    var n = String(name || "").trim();
    var p = String(phone || "").replace(/[\s-]/g, "");
    if (n.length < 2 || !/^01[0125][0-9]{8}$/.test(p)) return Promise.resolve();
    if (S.customer && String(S.customer.name || "") === n && String(S.customer.phone || "") === p) return Promise.resolve();
    return rpc("customer_update_profile", { p_token: S.token, p_name: n, p_phone: p })
      .then(function () { return refresh(); })
      .catch(function () { /* الحساب مش هيمنع الطلب لو الحفظ فشل */ });
  }

  /* ---------------- حسابي ---------------- */
  function saveProfile() {
    var name = ($("#custPName").value || "").trim();
    var phone = ($("#custPPhone").value || "").replace(/[\s-]/g, "");
    S.perr = "";
    if (name.length < 2) { S.perr = "اكتب اسمك (حرفين على الأقل)"; render(); return; }
    if (phone && !/^01[0125][0-9]{8}$/.test(phone)) { S.perr = "اكتب رقم موبايل صحيح من 11 رقم يبدأ بـ 01"; render(); return; }
    var btn = $("#custPSave");
    if (btn) { btn.disabled = true; btn.textContent = "بنحفظ..."; }
    rpc("customer_update_profile", { p_token: S.token, p_name: name, p_phone: phone }).then(function () {
      return refresh();
    }).then(function () {
      window.AF && window.AF.toast("بياناتك اتحدثت");
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      S.perr = m.indexOf("PHONE_INVALID") > -1 ? "الرقم مش صح"
        : "مقدرناش نحفظ البيانات دلوقتي";
      render();
    }).then(function () {
      var b = $("#custPSave");
      if (b) { b.disabled = false; b.textContent = "حفظ البيانات"; }
    });
  }

  function render() {
    fillAreas();
    var card = $("#accName");
    if (!card) return;
    var signedIn = !!S.customer;
    var dc = $("#custDeviceCode");
    if (dc) dc.textContent = S.deviceCode || "…";
    $("#custSignedIn").hidden = !signedIn;
    $("#custAddrForm").hidden = signedIn ? $("#custAddrForm").hidden : true;
    $("#accName").textContent = signedIn ? (S.customer.name || "عميل") : (S.loadErr ? "حسابك مش ظاهر" : "زائر");
    $("#accPhone").textContent = signedIn
      ? "حسابك على الجهاز ده"
      : (S.loadErr ? "جرّب تحمّل الصفحة تاني" : "لسه مسجلتش بياناتك");
    var def = defaultAddress();
    $("#accAddress").textContent = signedIn && def ? (def.area_name + " · " + def.details) : "";
    var le = $("#custLoginErr");
    if (le) le.textContent = S.err || "";
    var pn = $("#custPName"), pp = $("#custPPhone");
    if (pn && pp && signedIn && document.activeElement !== pn && document.activeElement !== pp) {
      pn.value = S.customer.name || "";
      pp.value = S.customer.phone ? phonePretty(S.customer.phone) : "";
    }
    var pe = $("#custPErr");
    if (pe) pe.textContent = S.perr || "";
    if (window.AF && window.AF.renderGreeting) window.AF.renderGreeting();
    var lb = $("#custLoginBtn");
    if (lb) { lb.disabled = !!S.busy; lb.textContent = S.busy ? "بندخل..." : "دخول / إنشاء حساب"; }

    var listEl = $("#custAddrList");
    if (listEl) {
      listEl.innerHTML = S.addresses.map(function (a) {
        return '' +
          '<li class="addr-card' + (a.is_default ? " is-default" : "") + '">' +
            '<div class="addr-main">' +
              '<span class="addr-label">' + esc(LABELS[a.label] || "عنوان") + "</span>" +
              (a.is_default ? '<span class="addr-badge">افتراضي</span>' : "") +
              '<div class="addr-area">' + esc(a.area_name || areaName(a.area_id) || "") + "</div>" +
              '<div class="addr-details">' + esc(a.details) + "</div>" +
            "</div>" +
            '<div class="addr-actions">' +
              (a.is_default ? "" : '<button type="button" class="link-btn" data-def="' + esc(a.id) + '">خليه افتراضي</button>') +
              '<button type="button" class="link-btn" data-edit="' + esc(a.id) + '">تعديل</button>' +
              '<button type="button" class="link-btn danger" data-del="' + esc(a.id) + '">حذف</button>' +
            "</div>" +
          "</li>";
      }).join("");
      var empty = $("#custAddrEmpty");
      if (empty) empty.hidden = S.addresses.length > 0;
    }
    renderOrders();
  }

  /* ---------------- التوصيل من الشيك أوت ---------------- */
  function addrText(a) {
    return [a.area_name || areaName(a.area_id), a.details].filter(Boolean).join("، ");
  }

  function applyArea(areaId) {
    var AF = window.AF;
    if (!areaId || !AF || !window.ALEX_AREAS) return;
    var sel = $("#areaSelect");
    if (sel) sel.value = areaId;
    AF.state.area = { id: areaId, name: areaName(areaId) };
    try { AF.write(AF.STORE.area, AF.state.area); } catch (e) {}
  }

  function prefillCheckout() {
    if (!S.customer) return;
    var fName = $("#fName"), fPhone = $("#fPhone"), fAddr = $("#fAddress");
    // الحساب هو المصدر: الاسم والرقم بيتحطوا من الحساب
    if (fName && S.customer.name) fName.value = S.customer.name;
    if (fPhone && S.customer.phone) fPhone.value = phonePretty(S.customer.phone);

    var def = defaultAddress();
    var picked = S.pickedAddrId
      ? S.addresses.filter(function (a) { return a.id === S.pickedAddrId; })[0]
      : null;

    if (!S.addrTouched) {
      S.addrTouched = true;
      var typed = fAddr ? fAddr.value : "";
      var match = typed ? S.addresses.filter(function (a) { return addrText(a) === typed; })[0] : null;
      if (match) S.pickedAddrId = match.id;
      // النص اللي في الخانة هنا جاي من آخر طلب محفوظ على الجهاز، مش كتابة جديدة،
      // فلو مطابقش عنوان محفوظ بنرجّع الافتراضي بدل ما نسيبه عنوان حر
      else if (def) S.pickedAddrId = def.id;
      picked = S.pickedAddrId
        ? S.addresses.filter(function (a) { return a.id === S.pickedAddrId; })[0]
        : null;
    } else if (S.pickedAddrId && !picked) {
      // العنوان اللي كان مختار اتحذف
      S.pickedAddrId = def ? def.id : null;
      picked = def || null;
    }

    if (picked) {
      if (fAddr && fAddr.value !== addrText(picked)) fAddr.value = addrText(picked);
      applyArea(picked.area_id);
    }
    renderCheckoutPicks();
  }

  // قائمة العناوين المحفوظة جوه صفحة الدفع: الافتراضي مختار من الأول
  function renderCheckoutPicks() {
    var host = $("#coAddrList");
    var block = $("#coAddrBlock");
    var hint = $("#coAddrHint");
    if (!host || !block) return;
    if (!S.customer || !S.addresses.length) {
      block.hidden = true;
      if (hint) hint.hidden = true;
      host.innerHTML = "";
      return;
    }
    block.hidden = false;
    if (hint) hint.hidden = false;
    var pickedId = S.pickedAddrId;
    host.innerHTML = S.addresses.map(function (a) {
      var on = a.id === pickedId;
      return '<li class="co-addr-item' + (on ? " is-on" : "") + '">' +
        '<label>' +
          '<input type="radio" name="coPick" value="' + esc(a.id) + '"' + (on ? " checked" : "") + '>' +
          '<span class="co-addr-body">' +
            '<span class="co-addr-lbl">' + esc(LABELS[a.label] || "عنوان") +
              (a.is_default ? '<b class="addr-badge">افتراضي</b>' : "") + "</span>" +
            '<span class="co-addr-txt">' + esc(addrText(a)) + "</span>" +
          "</span>" +
        "</label>" +
      "</li>";
    }).join("") +
      '<li class="co-addr-item is-free' + (pickedId ? "" : " is-on") + '">' +
        '<label>' +
          '<input type="radio" name="coPick" value="__free"' + (pickedId ? "" : " checked") + '>' +
          '<span class="co-addr-body">' +
            '<span class="co-addr-lbl">عنوان تاني</span>' +
            '<span class="co-addr-txt">اكتبه بنفسك تحت</span>' +
          "</span>" +
        "</label>" +
      "</li>";
  }

  function pickAddress(id, silent) {
    var a = S.addresses.filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    S.pickedAddrId = a.id;
    S.addrTouched = true;
    var f = $("#fAddress");
    if (f) f.value = addrText(a);
    applyArea(a.area_id);
    renderCheckoutPicks();
    if (!silent) window.AF && window.AF.toast("استخدمنا العنوان المحفوظ");
  }

  function freeAddress() {
    S.pickedAddrId = null;
    S.addrTouched = true;
    renderCheckoutPicks();
    var f = $("#fAddress");
    if (f) f.focus();
  }

  /* عنوان جديد من غير ما تسيب صفحة الدفع */
  function openCoAddrForm() {
    fillAreas();
    var cur = (window.AF && window.AF.state.area) || null;
    $("#coAddrLabel").value = "home";
    $("#coAddrArea").value = cur ? cur.id : "";
    $("#coAddrDetails").value = "";
    $("#coAddrDefault").checked = S.addresses.length === 0;
    $("#coAddrForm").hidden = false;
    if ($("#coAddrForm").scrollIntoView) $("#coAddrForm").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function saveCoAddress() {
    var areaId = $("#coAddrArea").value;
    var details = $("#coAddrDetails").value.trim();
    if (!areaId) { window.AF && window.AF.toast("اختار المنطقة"); return; }
    if (window.isAreaActive && !window.isAreaActive(areaId)) {
      window.AF && window.AF.toast("المنطقة دي لسه مش متاحة للتوصيل — اختار منطقة متاحة");
      return;
    }
    if (details.length < 4) { window.AF && window.AF.toast("اكتب الشارع ورقم العمارة"); return; }
    var btn = $("#coAddrSave");
    if (btn) { btn.disabled = true; btn.textContent = "بنحفظ..."; }
    rpc("customer_save_address", {
      p_token: S.token,
      p_label: $("#coAddrLabel").value,
      p_area_id: areaId,
      p_area_name: areaName(areaId),
      p_details: details,
      p_is_default: $("#coAddrDefault").checked,
      p_id: null
    }).then(function (d) {
      $("#coAddrForm").hidden = true;
      return refresh().then(function () {
        if (d && d.id) pickAddress(d.id, true);
        else { var last = S.addresses[S.addresses.length - 1]; if (last) pickAddress(last.id, true); }
      });
    }).then(function () {
      window.AF && window.AF.toast("العنوان اتحفظ");
    }).catch(function () {
      window.AF && window.AF.toast("مقدرناش نحفظ العنوان");
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = "حفظ العنوان"; }
    });
  }

  // بعد تسجيل الطلب: نحفظ العنوان لو مش محفوظ، ونربط الطلب بالحساب
  function onOrderPlaced(order) {
    if (!S.customer) return;
    setTimeout(refresh, 3000);
    var full = [window.areaName && window.areaName((window.AF && window.AF.state.area || {}).id), order.address].filter(Boolean).join("، ");
    var exists = S.addresses.some(function (a) { return order.address.indexOf(a.details) >= 0 && a.details.length > 3; });
    if (!exists && order.address && order.address.length >= 8) {
      var area = (window.AF && window.AF.state.area) || null;
      rpc("customer_save_address", {
        p_token: S.token,
        p_label: S.addresses.length ? "other" : "home",
        p_area_id: area ? area.id : null,
        p_area_name: area ? area.name : null,
        p_details: order.address,
        p_is_default: S.addresses.length === 0,
        p_id: null
      }).then(function () { setTimeout(refresh, 1200); }).catch(function () {});
    } else {
      setTimeout(refresh, 1200);
    }
  }

  /* ---------------- الأحداث ---------------- */
  function bind() {
    var pSave = $("#custPSave");
    if (pSave) pSave.addEventListener("click", saveProfile);
    var addBtn = $("#custAddAddr");
    if (addBtn) addBtn.addEventListener("click", function () { openAddrForm(null); });
    var cancelBtn = $("#custAddrCancel");
    if (cancelBtn) cancelBtn.addEventListener("click", function () { S.editing = null; $("#custAddrForm").hidden = true; });
    var addrForm = $("#custAddrForm");
    if (addrForm) addrForm.addEventListener("submit", saveAddress);
    var list = $("#custAddrList");
    if (list) list.addEventListener("click", function (e) {
      var t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.del) delAddress(t.dataset.del);
      else if (t.dataset.def) setDefault(t.dataset.def);
      else if (t.dataset.edit) {
        var a = S.addresses.filter(function (x) { return x.id === t.dataset.edit; })[0];
        if (a) openAddrForm(a);
      }
    });
    var ordersList = $("#ordersList");
    if (ordersList) ordersList.addEventListener("click", function (e) {
      var b = e.target.closest("[data-reorder]");
      if (b) {
        var o = S.orders.filter(function (x) { return x.id === b.dataset.reorder; })[0];
        if (o) reorder(o);
        return;
      }
      var rate = e.target.closest("[data-rate]");
      var cancelBtn = e.target.closest("[data-cancel-order]");
      if (cancelBtn) {
        var oid = cancelBtn.dataset.cancelOrder;
        if (!window.confirm("تلغي الطلب ده؟ لو المطعم قبله مش هينفع يتلغى.")) return;
        cancelBtn.disabled = true;
        rpc("customer_cancel_order", { p_token: S.token, p_order_id: oid }).then(function () {
          window.AF && window.AF.toast("اتلغى الطلب");
          return refresh();
        }).catch(function (err) {
          cancelBtn.disabled = false;
          var m = String((err && err.message) || "");
          var msg = m.indexOf("CANNOT_CANCEL") >= 0
            ? "المطعم بدأ في الطلب خلاص — كلم الدعم لو محتاج تلغيه."
            : (m.indexOf("AUTH_REQUIRED") >= 0
              ? "ادخل بحسابك الأول عشان تقدر تلغي الطلب."
              : "مقدرناش نلغي الطلب دلوقتي");
          window.AF && window.AF.toast(msg);
        });
        return;
      }
      var hideBtn = e.target.closest("[data-hide-order]");
      if (hideBtn) {
        var hid = hideBtn.dataset.hideOrder;
        if (!window.confirm("تمسح الطلب ده من قايمة طلباتك؟ الطلب نفسه بيفضل محفوظ عند المطعم.")) return;
        hideBtn.disabled = true;
        rpc("customer_hide_order", { p_token: S.token, p_order_id: hid }).then(function () {
          S.hiddenOrders[hid] = 1;
          S.orders = S.orders.filter(function (x) { return x.id !== hid; });
          renderOrders();
          window.AF && window.AF.toast("الطلب اتمسح من قايمتك");
        }).catch(function (err) {
          hideBtn.disabled = false;
          var hm = String((err && err.message) || "");
          window.AF && window.AF.toast(hm.indexOf("CANNOT_HIDE") >= 0
            ? "الطلب ده مش ملغي أو مرفوض — مش هينفع يتمسح"
            : (hm.indexOf("SESSION_INVALID") >= 0 ? "ادخل بحسابك الأول عشان تمسح الطلب" : "مقدرناش نمسح الطلب دلوقتي"));
        });
        return;
      }
      if (rate) { S.ratingFor = rate.dataset.rate; S.ratingValue = 5; S.ratingText = ""; renderOrders(); return; }
      var star = e.target.closest("[data-star]");
      if (star) {
        S.ratingValue = Number(star.dataset.star);
        var host = star.closest(".rev-stars");
        if (host) Array.prototype.forEach.call(host.children, function (x, idx) {
          x.classList.toggle("on", idx < S.ratingValue);
        });
        return;
      }
      var cancel = e.target.closest("[data-rev-cancel]");
      if (cancel) { S.ratingFor = null; S.ratingText = ""; renderOrders(); return; }
      var submit = e.target.closest("[data-rev-submit]");
      if (submit) submitReview(submit.dataset.revSubmit);
    });
    var supForm = $("#supForm");
    if (supForm) supForm.addEventListener("submit", function (e) { e.preventDefault(); sendSupport(); });
    if (ordersList) ordersList.addEventListener("input", function (e) {
      if (e.target.classList && e.target.classList.contains("rev-text")) S.ratingText = e.target.value;
    });
    var coList = $("#coAddrList");
    if (coList) coList.addEventListener("change", function (e) {
      var r = e.target.closest("input[name=coPick]");
      if (!r) return;
      if (r.value === "__free") freeAddress();
      else pickAddress(r.value);
    });
    var coAdd = $("#coAddrAdd");
    if (coAdd) coAdd.addEventListener("click", openCoAddrForm);
    var coSave = $("#coAddrSave");
    if (coSave) coSave.addEventListener("click", saveCoAddress);
    var coCancel = $("#coAddrCancel");
    if (coCancel) coCancel.addEventListener("click", function () { $("#coAddrForm").hidden = true; });
    var fAddr = $("#fAddress");
    if (fAddr) fAddr.addEventListener("input", function () {
      // كتب بنفسه = عنوان حر، مش واحد من المحفوظين
      if (S.pickedAddrId !== null) { S.pickedAddrId = null; S.addrTouched = true; renderCheckoutPicks(); }
    });
  }

  function retryLoad() {
    setLoadErr("");
    if (!loadToken()) { render(); return deviceLogin(); }
    return refresh().then(function () { if (!S.token || !S.deviceCode) return deviceLogin(); });
  }

  function start() {
    bind();
    bindWelcome();
    var retryBtn = $("#loadErrRetry");
    if (retryBtn) retryBtn.addEventListener("click", function () { retryLoad(); });
    if (loadToken()) {
      render();
      refresh().then(function () { if (!S.token || !S.deviceCode) return deviceLogin(); })
        .then(function () { maybeShowWelcome(); });
    } else {
      deviceLogin().then(function () { maybeShowWelcome(); });
    }
    // صفحة طلباتي بتتحدث لوحدها كل 30 ثانية وهي مفتوحة
    setInterval(function () {
      if (document.visibilityState !== "visible") return;
      if (!S.customer) return;
      if (String(location.hash).indexOf("orders") === -1) return;
      refresh();
    }, 30000);
  }

  window.AFCustomer = {
    token: function () { return S.token; },
    rpc: rpc,
    // أي تغيير في المفضلة وهو داخل بحساب بيتحفظ في قاعدة البيانات
    favChanged: function (id, on) {
      if (!S.token) return;
      rpc("customer_favorite_set", { p_token: S.token, p_restaurant_id: id, p_on: !!on })
        .then(function (d) {
          if (d && d.favorites && window.AF && window.AF.setFavs) window.AF.setFavs(d.favorites);
        })
        .catch(function () {});
    }
  };

  window.CUSTOMER_UI = {
    renderAccount: render,
    renderOrders: renderOrders,
    prefillCheckout: prefillCheckout,
    onOrderPlaced: onOrderPlaced,
    saveCheckoutProfile: saveCheckoutProfile,
    retryLoad: retryLoad,
    customerId: function () { return S.customer ? S.customer.id : null; },
    pickedAddressId: function () { return S.pickedAddrId || null; },
    account: function () { return S.customer ? { name: S.customer.name, phone: S.customer.phone } : null; },
    isSignedIn: function () { return !!S.customer; }
  };

  function boot() { showVersion(); start(); }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
