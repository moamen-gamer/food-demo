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
  var LABELS = { home: "البيت", work: "الشغل", other: "تاني" };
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
    pending: null,
    code: "",
    codeErr: "",
    codeBusy: false,
    pendPhone: null,
    tick: null,
    points: { balance: 0, history: [], rules: {} }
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
    var sel = $("#custAddrArea");
    if (!sel || !window.ALEX_AREAS) return;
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
    sel.innerHTML = html;
  }

  /* ---------------- الجلسة ---------------- */
  function refresh() {
    if (!loadToken()) { S.customer = null; S.addresses = []; S.orders = []; render(); return Promise.resolve(); }
    return rpc("customer_fetch", { p_token: S.token }).then(function (data) {
      S.customer = data.customer;
      S.addresses = data.addresses || [];
      S.orders = data.orders || [];
      render();
      loadPoints();
      if (window.AF && window.AF.syncFavs) window.AF.syncFavs();
    }).catch(function (e) {
      if (String(e.message || "").indexOf("SESSION_INVALID") >= 0) saveToken("");
      S.customer = null; S.addresses = []; S.orders = [];
      render();
    });
  }

  /* ---------------- نقاط الولاء ---------------- */
  function loadPoints() {
    if (!S.token) { S.points = { balance: 0, history: [], rules: {} }; renderPoints(); return Promise.resolve(); }
    return rpc("customer_points", { p_token: S.token }).then(function (d) {
      S.points = {
        balance: Number((d && d.balance) || 0),
        history: (d && d.history) || [],
        rules: (d && d.rules) || {}
      };
      renderPoints();
      if (window.AF && window.AF.refreshCheckoutPoints) window.AF.refreshCheckoutPoints();
    }).catch(function () {});
  }

  function renderPoints() {
    var bal = S.points.balance || 0;
    var balEl = $("#pointsBal");
    if (!balEl) return;
    balEl.textContent = bal;
    var worth = $("#pointsWorth");
    if (worth) {
      worth.textContent = bal >= 5
        ? "تقدر تخصم لحد " + bal + " ج.م من طلبك الجاي (بحد أقصى نص قيمة الطلب)."
        : (bal > 0 ? "محتاج 5 نقاط على الأقل عشان تستخدمهم في طلبك." : "أول طلب يتسلّم هيجيبلك نقاط.");
    }
    var hist = (S.points.history || []).slice(0, 8);
    var list = $("#pointsList");
    if (list) {
      list.innerHTML = hist.map(function (h) {
        var when = "";
        try { when = new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short" }).format(new Date(h.created_at)); } catch (e) { when = ""; }
        var plus = Number(h.delta) > 0;
        return '<li><span>' + esc(h.note || "") + (when ? ' <b>' + esc(when) + "</b>" : "") + "</span>" +
          '<span class="' + (plus ? "pts-plus" : "pts-minus") + '">' + (plus ? "+" : "") + h.delta + " نقطة</span></li>";
      }).join("");
    }
    var empty = $("#pointsEmpty");
    if (empty) empty.hidden = hist.length > 0;
  }

  /* ---------------- الدخول بكود تحقق ---------------- */
  function maskPhone(p) {
    var s = String(p || "");
    return s.length > 6 ? s.slice(0, 4) + "•••" + s.slice(-3) : s;
  }

  function requestErrMsg(m) {
    if (m.indexOf("TOO_MANY_REQUESTS") > -1) return "طلبت أكواد كتير على الرقم ده، استنى شوية وجرب تاني";
    if (m.indexOf("PHONE_INVALID") > -1) return "الرقم مش صح — اكتب 11 رقم يبدأ بـ 01";
    return "مقدرناش نبعت الكود دلوقتي، جرب تاني";
  }

  function startTick() {
    if (S.tick) clearInterval(S.tick);
    S.tick = setInterval(function () {
      if (!S.pending && !S.pendPhone) { clearInterval(S.tick); S.tick = null; return; }
      renderCodeBits();
    }, 1000);
  }

  function renderCodeBits() {
    var el = $("#custCodeResend");
    if (el && S.pending) {
      var left = Math.ceil((S.pending.resendAt - Date.now()) / 1000);
      el.disabled = left > 0;
      el.textContent = left > 0 ? "ابعت تاني بعد " + left + " ث" : "مبعتش؟ ابعت تاني";
    }
    var msg = $("#custCodeErr");
    if (msg && S.pending && !S.codeErr && Date.now() > S.pending.expiresAt) {
      msg.textContent = "الكود انتهى، اطلب كود جديد";
    }
  }

  function requestCode(phone, name) {
    S.busy = true; S.err = ""; S.codeErr = ""; render();
    return rpc("customer_request_code", { p_phone: phone }).then(function (d) {
      S.pending = {
        challenge: d.challenge,
        phone: d.phone,
        name: name,
        expiresAt: Date.now() + (Number(d.expires_in) || 300) * 1000,
        resendAt: Date.now() + 60000
      };
      S.code = "";
      startTick();
      render();
      var inp = $("#custCode");
      if (inp) { inp.value = ""; try { inp.focus(); } catch (e) {} }
    }).catch(function (e) {
      S.err = requestErrMsg(String((e && e.message) || ""));
      throw e;
    }).finally(function () { S.busy = false; render(); });
  }

  function verifyCode() {
    if (!S.pending || S.codeBusy) return Promise.resolve();
    var code = String(S.code || "").replace(/\D/g, "");
    if (code.length !== 6) { S.codeErr = "الكود 6 أرقام"; render(); return Promise.resolve(); }
    S.codeBusy = true; S.codeErr = ""; render();
    return rpc("customer_verify_code", {
      p_challenge: S.pending.challenge, p_code: code, p_name: S.pending.name
    }).then(function (d) {
      saveToken(d.token);
      S.pending = null; S.code = ""; S.codeBusy = false;
      if (S.tick) { clearInterval(S.tick); S.tick = null; }
      render();
      return refresh();
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      S.codeErr = m.indexOf("CODE_WRONG") > -1 ? "الكود مش صح، جرب تاني"
        : m.indexOf("CODE_EXPIRED") > -1 ? "الكود انتهى، اطلب كود جديد"
        : m.indexOf("CODE_LOCKED") > -1 ? "جربت كتير، اطلب كود جديد"
        : m.indexOf("CODE_INVALID") > -1 ? "اطلب كود جديد واكتبه هنا"
        : "مقدرناش نتأكد من الكود دلوقتي";
      render();
    }).finally(function () { S.codeBusy = false; render(); });
  }

  function logout() {
    var t = S.token;
    saveToken("");
    S.customer = null; S.addresses = []; S.orders = [];
    S.points = { balance: 0, history: [], rules: {} };
    renderPoints();
    render();
    if (t) rpc("customer_logout", { p_token: t }).catch(function () {});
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
    rpc("customer_delete_address", { p_token: S.token, p_id: id }).then(refresh).catch(function () {
      window.AF && window.AF.toast("مقدرناش نحذف العنوان");
    });
  }

  function setDefault(id) {
    rpc("customer_set_default", { p_token: S.token, p_id: id }).then(refresh).catch(function () {});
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
        reviewBlock(o) +
      "</li>";
  }

  function renderOrders() {
    var listEl = $("#ordersList");
    var emptyEl = $("#ordersEmpty");
    if (!listEl) return;
    var remote = S.customer ? S.orders : [];
    var local = (window.AF && window.AF.state.orders) || [];
    var codes = {};
    remote.forEach(function (o) { codes[o.code] = 1; });
    var localOnly = local.filter(function (o) { return !codes[o.number]; });
    var html = remote.map(orderCard).join("") + localOnly.map(function (o) {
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
    }).join("");
    listEl.innerHTML = html;
    if (emptyEl) emptyEl.hidden = !!html;
  }

  /* ---------------- حسابي ---------------- */
  function saveProfile() {
    var name = ($("#custPName").value || "").trim();
    var phone = ($("#custPPhone").value || "").replace(/[\s-]/g, "");
    var code = (($("#custPCode") && $("#custPCode").value) || "").replace(/\D/g, "");
    S.perr = "";
    if (name.length < 2) { S.perr = "اكتب اسمك (حرفين على الأقل)"; render(); return; }
    if (!/^01[0125][0-9]{8}$/.test(phone)) { S.perr = "اكتب رقم موبايل صحيح من 11 رقم يبدأ بـ 01"; render(); return; }

    var curLocal = String((S.customer && S.customer.phone) || "").replace(/^\+20/, "0");
    var phoneChanged = !!curLocal && phone !== curLocal;

    if (phoneChanged && !S.pendPhone) {
      rpc("customer_request_code", { p_phone: phone }).then(function (d) {
        S.pendPhone = { challenge: d.challenge, phone: d.phone };
        S.perr = "";
        render();
        window.AF && window.AF.toast("بعتنالك كود على الرقم الجديد");
      }).catch(function (e) {
        var m = String((e && e.message) || "");
        S.perr = m.indexOf("TOO_MANY_REQUESTS") > -1
          ? "طلبت أكواد كتير على الرقم ده، استنى شوية"
          : m.indexOf("PHONE_INVALID") > -1 ? "الرقم مش صح"
          : "مقدرناش نبعت الكود على الرقم ده";
        render();
      });
      return;
    }
    if (phoneChanged && code.length !== 6) {
      S.perr = "اكتب كود التحقق اللي وصلك على الرقم الجديد";
      render();
      return;
    }

    var body = { p_token: S.token, p_name: name, p_phone: phone };
    if (phoneChanged) { body.p_challenge = S.pendPhone.challenge; body.p_code = code; }

    var btn = $("#custPSave");
    if (btn) { btn.disabled = true; btn.textContent = "بنحفظ..."; }
    rpc("customer_update_profile", body).then(function () {
      S.pendPhone = null;
      var pc = $("#custPCode");
      if (pc) pc.value = "";
      return refresh();
    }).then(function () {
      window.AF && window.AF.toast("بياناتك اتحدثت");
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      if (m.indexOf("PHONE_VERIFY_REQUIRED") > -1) {
        S.pendPhone = null;
        S.perr = "الكود مش صح أو انتهى — دوس حفظ تاني وهنبعت كود جديد";
      } else {
        S.perr = m.indexOf("PHONE_TAKEN") > -1 ? "الرقم ده مستخدم بحساب تاني"
          : m.indexOf("PHONE_INVALID") > -1 ? "الرقم مش صح"
          : "مقدرناش نحفظ البيانات دلوقتي";
      }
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
    $("#custLoginForm").hidden = signedIn || !!S.pending;
    var cf = $("#custCodeForm");
    if (cf) {
      cf.hidden = signedIn || !S.pending;
      if (S.pending) {
        var cp = $("#custCodePhone");
        if (cp) cp.textContent = maskPhone(S.pending.phone);
        var ce = $("#custCodeErr");
        if (ce) ce.textContent = S.codeErr || "";
        var cb = $("#custCodeBtn");
        if (cb) { cb.disabled = !!S.codeBusy; cb.textContent = S.codeBusy ? "بنتأكد..." : "تأكيد ودخول"; }
        renderCodeBits();
      }
    }
    $("#custSignedIn").hidden = !signedIn;
    $("#custAddrForm").hidden = signedIn ? $("#custAddrForm").hidden : true;
    $("#accName").textContent = signedIn ? (S.customer.name || "عميل") : "زائر";
    $("#accPhone").textContent = signedIn ? phonePretty(S.customer.phone) : "لسه مسجلتش بياناتك";
    var def = defaultAddress();
    $("#accAddress").textContent = signedIn && def ? (def.area_name + " · " + def.details) : "";
    $("#custLoginErr").textContent = S.err || "";
    var pn = $("#custPName"), pp = $("#custPPhone");
    var pv = $("#custPPhoneVerify");
    if (pv) pv.hidden = !S.pendPhone;
    if (pn && pp && signedIn && !S.pendPhone && document.activeElement !== pn && document.activeElement !== pp) {
      pn.value = S.customer.name || "";
      pp.value = phonePretty(S.customer.phone);
    }
    var pe = $("#custPErr");
    if (pe) pe.textContent = S.perr || "";
    if (window.AF && window.AF.renderGreeting) window.AF.renderGreeting();
    $("#custLoginBtn").disabled = !!S.busy;
    $("#custLoginBtn").textContent = S.busy ? "بندخل..." : "دخول / إنشاء حساب";
    var clearBtn = $("#accClear");
    if (clearBtn) clearBtn.textContent = signedIn ? "خروج من الحساب على الجهاز ده" : "مسح البيانات المحفوظة على الجهاز";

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
  function prefillCheckout() {
    if (!S.customer) return;
    var def = defaultAddress();
    var fName = $("#fName"), fPhone = $("#fPhone"), fAddr = $("#fAddress");
    // الحساب هو المصدر: الاسم والرقم بيتحطوا من الحساب، والعنوان بس لو الخانة فاضية
    if (fName && S.customer.name) fName.value = S.customer.name;
    if (fPhone && S.customer.phone) fPhone.value = phonePretty(S.customer.phone);
    if (fAddr && !fAddr.value && def) fAddr.value = [def.area_name, def.details].filter(Boolean).join("، ");
    renderCheckoutPicks();
  }

  // شريط عناوين محفوظة في صفحة الدفع
  function renderCheckoutPicks() {
    var host = $("#coAddrPicks");
    if (!host) return;
    if (!S.customer || !S.addresses.length) { host.hidden = true; host.innerHTML = ""; return; }
    host.hidden = false;
    host.innerHTML = '<span class="picks-label">عناوينك:</span>' + S.addresses.map(function (a) {
      return '<button type="button" class="pick-chip" data-pick="' + esc(a.id) + '">' +
        esc((LABELS[a.label] || "عنوان") + " · " + (a.area_name || "")) + "</button>";
    }).join("");
  }

  function pickAddress(id) {
    var a = S.addresses.filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    $("#fAddress").value = [a.area_name, a.details].filter(Boolean).join("، ");
    var AF = window.AF;
    if (a.area_id && AF && window.ALEX_AREAS) {
      var sel = $("#areaSelect");
      if (sel) {
        sel.value = a.area_id;
        AF.state.area = { id: a.area_id, name: areaName(a.area_id) };
        try { AF.write(AF.STORE.area, AF.state.area); } catch (e) {}
      }
    }
    AF && AF.toast("استخدمنا العنوان المحفوظ");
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
    var loginForm = $("#custLoginForm");
    if (loginForm) loginForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("#custName").value.trim();
      var phone = $("#custPhone").value.replace(/[\s-]/g, "");
      if (!/^01[0125][0-9]{8}$/.test(phone)) { S.err = "اكتب رقم موبايل صحيح من 11 رقم يبدأ بـ 01"; render(); return; }
      if (name.length < 2) { S.err = "اكتب اسمك (حرفين على الأقل)"; render(); return; }
      requestCode(phone, name).catch(function () {});
    });
    var codeBtn = $("#custCodeBtn");
    if (codeBtn) codeBtn.addEventListener("click", function () { verifyCode().catch(function () {}); });
    var codeInp = $("#custCode");
    if (codeInp) {
      codeInp.addEventListener("input", function () {
        var v = codeInp.value.replace(/\D/g, "").slice(0, 6);
        if (codeInp.value !== v) codeInp.value = v;
        S.code = v;
        if (v.length === 6) verifyCode().catch(function () {});
      });
      codeInp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); verifyCode().catch(function () {}); }
      });
    }
    var resendBtn = $("#custCodeResend");
    if (resendBtn) resendBtn.addEventListener("click", function () {
      if (!S.pending) return;
      if (Date.now() < S.pending.resendAt) return;
      requestCode(S.pending.phone, S.pending.name).catch(function () {});
    });
    var backBtn = $("#custCodeBack");
    if (backBtn) backBtn.addEventListener("click", function () {
      S.pending = null; S.code = ""; S.codeErr = "";
      if (S.tick) { clearInterval(S.tick); S.tick = null; }
      render();
    });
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
    if (ordersList) ordersList.addEventListener("input", function (e) {
      if (e.target.classList && e.target.classList.contains("rev-text")) S.ratingText = e.target.value;
    });
    var picks = $("#coAddrPicks");
    if (picks) picks.addEventListener("click", function (e) {
      var b = e.target.closest("[data-pick]");
      if (b) pickAddress(b.dataset.pick);
    });
  }

  function start() {
    bind();
    render();
    refresh();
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
    customerId: function () { return S.customer ? S.customer.id : null; },
    points: function () { return { balance: S.points.balance || 0, signedIn: !!S.customer }; },
    refreshPoints: loadPoints,
    account: function () { return S.customer ? { name: S.customer.name, phone: S.customer.phone } : null; },
    logout: logout,
    isSignedIn: function () { return !!S.customer; }
  };

  function boot() { showVersion(); start(); }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
