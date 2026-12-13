/* ==========================================================================
   لوحة تحكم Egypt Mart — منطق الواجهة
   ========================================================================== */
(function () {
  "use strict";

  var cfg = window.ADMIN_CONFIG || {};
  var provider = null;
  var providerError = null;
  try { provider = window.AdminData.create(cfg); } catch (e) { providerError = e.message; }

  var state = { restos: [], dishes: [], restoId: null, dishesCache: {}, areaActive: {},
                orders: [], orderFilter: "new", orderRange: "today", orderQuery: "", dishCat: "", role: "admin", me: null,
                knownOrders: {}, pollTimer: null, notifyOn: false, stats: null, customers: null, comm: null, commPeriod: 'month', settings: null, statsPeriod: 'month', dishOptions: [],
                reviews: [], revFilter: "", custQuery: "", restoStats: {}, monthComm: null,
                activity: [], actRestaurant: "", actKind: "", actFrom: "", actTo: "", restoDetail: null, restoDetailId: "",
                courierOn: null, rx: [] };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function money(n) { return Number(n || 0).toLocaleString("en-US") + " ج.م"; }
  function sNum(v, dflt) { var n = Number(v); return isFinite(n) ? n : dflt; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toMin(hhmm) {
    var p = String(hhmm || "").split(":");
    var h = parseInt(p[0], 10), m = parseInt(p[1], 10);
    if (isNaN(h)) return null;
    return h * 60 + (isNaN(m) ? 0 : m);
  }
  function cairoNow() {
    try {
      var parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
      var pick = function (t) { var x = parts.filter(function (y) { return y.type === t; })[0]; return x ? x.value : ""; };
      var wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[pick("weekday")];
      var hh = parseInt(pick("hour"), 10); if (hh === 24) hh = 0;
      return { day: isNaN(wd) ? new Date().getDay() : wd, minutes: hh * 60 + parseInt(pick("minute"), 10) };
    } catch (e) {
      var d = new Date();
      return { day: d.getDay(), minutes: d.getHours() * 60 + d.getMinutes() };
    }
  }
  function isOpenNow(r) {
    if (!r || r.isOpen === false) return false;
    var om = toMin(r.openTime), cm = toMin(r.closeTime);
    if (om == null || cm == null) return true;
    var now = cairoNow();
    var startDay = now.day;
    if (cm <= om && now.minutes < cm) startDay = (now.day + 6) % 7;
    if ((r.closedDays || []).indexOf(startDay) !== -1) return false;
    if (cm > om) return now.minutes >= om && now.minutes < cm;
    return now.minutes >= om || now.minutes < cm;
  }
  function hoursLabel(r) {
    if (!r || !r.openTime || !r.closeTime) return "من غير مواعيد";
    return r.openTime + " — " + r.closeTime;
  }

  function assetUrl(u) {
    var v = String(u == null ? "" : u).trim();
    if (!v) return "../customer/assets/img3d/koshari-tahrir-koshari-med.webp?v=2";
    if (/^(https?:|data:|blob:|\/\/|\.\.?\/|\/)/i.test(v)) return v;
    return "../customer/" + v;
  }
  var toastTimer = null;
  function toast(msg, ms) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, ms || 2200);
  }
  function showError(el, msg) {
    el.textContent = msg;
    el.hidden = !msg;
  }

  /* ---------------- الدخول ---------------- */
  function bootLogin() {
    var note = $("#loginMode");
    if (providerError) {
      note.textContent = providerError;
      $("#loginBtn").disabled = true;
      return;
    }
    note.textContent = provider.mode === "mock"
      ? "الوضع التجريبي: الدخول " + cfg.mock.email + " / " + cfg.mock.password + " — البيانات محلية على المتصفح."
      : "متصل بـ Supabase: الدخول بإيميل وحساب Supabase الحقيقي.";

    // الجلسة المحفوظة: بندخل على طول من غير ما يكتب الباسورد
    var restored = provider.restore ? provider.restore() : Promise.resolve(provider.currentUser());
    restored.then(function (user) {
      if (user) { openApp(); return; }
      $("#loginEmail").focus();
    }).catch(function () {});
  }

  // لو الجلسة انتهت والموقع رجّع 401، بنرجّعه لشاشة الدخول بهدوء
  function backToLogin() {
    try { provider.signOut(); } catch (e) {}
    stopPolling();
    $("#appView").hidden = true;
    $("#loginView").hidden = false;
    showError($("#loginErr"), "انتهت الجلسة، سجّل الدخول تاني.");
  }

  /* بنرفض الجلسة دي محليًا بس (من غير ما نلغي التوكن على السيرفر، عشان التطبيق التاني مايخرجش) */
  function rejectSession(msg) {
    stopPolling();
    if (provider.dropSession) { try { provider.dropSession(); } catch (e) {} }
    else { try { provider.signOut(); } catch (e) {} }
    state.me = null;
    $("#appView").hidden = true;
    $("#loginView").hidden = false;
    $("#loginPass").value = "";
    if ($("#loginCode")) $("#loginCode").value = "";
    showError($("#loginErr"), msg);
    var em = $("#loginEmail");
    if (em && !em.value) em.focus();
  }

  function openApp() {
    var user = provider.currentUser();
    $("#adminUser").textContent = user ? user.email : "";
    $("#modePill").textContent = provider.mode === "mock" ? "وضع تجريبي" : "Supabase";
    $("#mockBanner").hidden = provider.mode !== "mock";
    state.me = (provider.me && provider.me()) || null;
    state.role = (state.me && state.me.id && state.me.id === (cfg.adminUserId || "")) ? "admin" : "restaurant";
    if (provider.mode === "mock") { state.role = "admin"; enterApp(); return; }

    /* تطبيق الإدارة: مايدخلهاش غير صاحب المنصة */
    if (window.AF_ADMIN_APP) {
      if (state.role !== "admin") {
        rejectSession("التطبيق ده لصاحب المنصة بس. حساب المطعم يدخل من تطبيق «Egypt Mart للمطاعم».");
        return;
      }
      enterApp();
      return;
    }

    /* تطبيق المطاعم: حساب المنصة مايدخلوش، ولازم الحساب يكون مربوط بمطعم */
    if (state.role === "admin") {
      rejectSession("ده حساب صاحب المنصة. ادخل بيه من تطبيق «Egypt Mart للإدارة»، أو سجّل بحساب مطعمك.");
      return;
    }
    var me = state.me || {};
    provider.listRestaurants().then(function (rows) {
      var mine = (rows || []).filter(function (r) { return r.ownerId && r.ownerId === me.id; });
      if (!mine.length) {
        rejectSession("الحساب ده مش مربوط بمطعم. اكتب كود المطعم اللي وصلك من الإدارة واعمل حسابك، أو كلّم صاحب المنصة.");
        return;
      }
      enterApp();
    }).catch(function () {
      /* لو الشبكة وقعت مش بنقفل الباب في وش صاحب المطعم */
      enterApp();
    });
  }

  function enterApp() {
    if (provider.logSession) { try { provider.logSession(window.AF_ADMIN_APP ? "admin" : "restaurant"); } catch (e) {} }
    $("#loginView").hidden = true;
    $("#appView").hidden = false;
    focusOrderCode = urlOrderCode();
    if (window.Notification && Notification.permission === "default") $("#notifyBtn").hidden = false;
    if (window.Notification && Notification.permission === "granted") { state.notifyOn = true; $("#notifyBtn").hidden = true; }
    applyRole();
    loadCourierFlag();
    loadAll();
    startPolling();
  }

  function isAdminRole() { return state.role === "admin"; }

  /* ---- سويتش خدمة المناديب ---- */
  function applyCourierFlag() {
    var on = state.courierOn === true;
    var tab = $("#tabCourier");
    if (tab) tab.hidden = !on;
    var badge = $("#courierBadge");
    if (badge && !on) { badge.hidden = true; badge.textContent = ""; }
    var view = $("#courierView");
    if (!on && view && !view.hidden) {
      showSection("orders");
      var ot = $("#tabOrders");
      if (ot) {
        $$("#adminTabs .tab-btn").forEach(function (x) { x.classList.toggle("active", x === ot); });
      }
      loadOrders();
    }
    var cb = $("#courierFlag");
    if (cb) { cb.checked = on; }
    var st = $("#courierFlagState");
    if (st) {
      st.textContent = on ? "شغّال" : "مقفول";
      st.classList.toggle("on", on);
      st.classList.toggle("off", !on);
    }
  }

  function loadCourierFlag() {
    if (!provider.flagEnabled) { state.courierOn = true; applyCourierFlag(); return Promise.resolve(); }
    return provider.flagEnabled("courier_enabled").then(function (on) {
      state.courierOn = on === true;
      applyCourierFlag();
    }).catch(function () { state.courierOn = false; applyCourierFlag(); });
  }
  function myRestaurantId() {
    if (isAdminRole()) return "";
    var me = state.me || {};
    var mine = (state.restos || []).filter(function (r) { return r.ownerId && r.ownerId === me.id; });
    return mine.length ? mine[0].id : "";
  }

  /* بطاقة مطعم صاحب المطعم: فتح/قفل + المواعيد */
  function renderOwnerShop() {
    var box = $("#ownerShop");
    if (!box) return;
    var mid = myRestaurantId();
    var mine = (!isAdminRole() && mid) ? (state.restos.filter(function (r) { return r.id === mid; })[0] || null) : null;
    box.hidden = !mine;
    if (!mine) return;
    $("#osName").textContent = mine.name;
    $("#osOpen").checked = mine.isOpen !== false;
    $("#osFrom").value = mine.openTime || "";
    $("#osTo").value = mine.closeTime || "";
    $("#osState").textContent = mine.isOpen !== false ? "مفتوح" : "مقفول";
    renderOwnerNotify();
    $("#osState").className = "pill" + (mine.isOpen !== false ? "" : " off");
  }

  function saveOwnerShop() {
    var mid = myRestaurantId();
    var mine = state.restos.filter(function (r) { return r.id === mid; })[0];
    if (!mine) return;
    var from = $("#osFrom").value || "";
    var to = $("#osTo").value || "";
    if (from && to && from >= to) { toast("وقت القفل لازم يكون بعد وقت الفتح"); return; }
    var isAdmin = state.role === "admin";
    var patch = {
      id: mine.id, name: mine.name, cuisine: mine.cuisine, cuisineLabel: mine.cuisineLabel,
      area: mine.area, cover: mine.cover, rating: mine.rating, deliveryTime: mine.deliveryTime,
      deliveryFee: mine.deliveryFee, minOrder: mine.minOrder, freeDeliveryOver: mine.freeDeliveryOver,
      whatsappNumber: mine.whatsappNumber, phoneNumber: mine.phoneNumber, tag: mine.tag,
      sortOrder: mine.sortOrder, areas: mine.areas, areaFees: mine.areaFees,
      isOpen: $("#osOpen").checked, openTime: from, closeTime: to, closedDays: mine.closedDays || []
    };
    var shopState = {
      id: mine.id, isOpen: $("#osOpen").checked, openTime: from, closeTime: to, closedDays: mine.closedDays || []
    };
    var btn = $("#osSave");
    btn.disabled = true;
    (isAdmin ? provider.saveRestaurant(patch) : provider.saveRestaurantState(shopState)).then(function (saved) {
      var i = state.restos.findIndex(function (r) { return r.id === mine.id; });
      if (i > -1) state.restos[i] = saved;
      renderOwnerShop();
      toast("حالة المطعم اتحفظت");
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      toast(m.indexOf("OWNER_FIELD_NOT_ALLOWED") > -1 ? "الحقل ده مش من صلاحيتك" : "مقدرناش نحفظ — جرب تاني");
    }).then(function () { btn.disabled = false; });
  }

  function updateRoleNote() {
    if (state.role === "admin") return;
    var mine = state.restos.filter(function (r) { return r.ownerId && state.me && r.ownerId === state.me.id; });
    $("#ordersNote").textContent = mine.length
      ? "بتشوف طلبات: " + mine.map(function (r) { return r.name; }).join("، ")
      : "الحساب ده مش مربوط بمطعم لسه. كلم صاحب المنصة يربطه من صفحة المطعم.";
  }

  function applyRole() {
    var isAdmin = state.role === "admin";
    if ($("#rOwnerWrap")) $("#rOwnerWrap").hidden = !isAdmin;
    var startSec = focusOrderCode ? "orders" : "home";
    $$("#adminTabs .tab-btn").forEach(function (b) {
      b.hidden = false; b.style.display = "";
      b.classList.toggle("active", b.dataset.tab === "orders" && startSec === "orders");
    });
    showSection(startSec);
    applyRxTab();
    if (startSec === "orders") loadOrders();
    loadCourierBoard(true);
    updateRoleNote();
    renderOwnerShop();
    renderDash();
    if (!isAdminRole()) loadOwnerDash();
  }

  /* ---------------- تحميل ---------------- */
  function cairoDay(iso) {
    if (!iso) return "";
    try {
      var parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      return o.year + "-" + o.month + "-" + o.day;
    } catch (e) { return String(iso).slice(0, 10); }
  }

  function loadAll() {
    return Promise.all([provider.listRestaurants(), provider.listAllDishes()])
      .then(function (res) {
        state.restos = res[0] || [];
        state.dishes = res[1] || [];
        applyRxTab();
        relabelStore();
        watchStoreWords();
        renderRestos();
        updateRoleNote();
        renderOwnerShop();
        if (state.restoId) renderDishes();
        if (isAdminRole()) loadRestoStats();
        return loadOrders().then(function () { renderDash(); if (!isAdminRole()) loadOwnerDash(); });
      })
      .catch(function (e) {
        if (provider.mode === "supabase" && !provider.currentUser()) { backToLogin(); return; }
        toast("مشكلة في التحميل: " + e.message);
      });
  }

  /* ---------------- قائمة المطاعم ---------------- */
  function dishesOf(restoId) {
    return state.dishes.filter(function (d) { return d.restaurantId === restoId; });
  }

  /* ---- تنبيه صاحب المنصة لما مطعم يتربط بحساب ---- */
  var LINKED_SEEN_KEY = "af_owner_linked_seen_v1";
  function seenLinked() {
    try { return JSON.parse(localStorage.getItem(LINKED_SEEN_KEY) || "[]") || []; } catch (e) { return []; }
  }
  function markLinkedSeen(ids) {
    var seen = seenLinked();
    (ids || []).forEach(function (id) { if (seen.indexOf(id) === -1) seen.push(id); });
    try { localStorage.setItem(LINKED_SEEN_KEY, JSON.stringify(seen)); } catch (e) {}
  }
  function freshLinked() {
    var seen = seenLinked();
    return (state.restos || []).filter(function (r) { return r.ownerId && seen.indexOf(r.id) === -1; });
  }
  function renderOwnerLinkedAlert() {
    var badge = $("#restosBadge");
    var box = $("#ownerLinkedAlert");
    var fresh = isAdminRole() ? freshLinked() : [];
    if (badge) { badge.hidden = fresh.length === 0; badge.textContent = String(fresh.length); }
    if (!box) return;
    box.hidden = fresh.length === 0;
    if (!fresh.length) return;
    $("#olaTitle").textContent = fresh.length === 1
      ? "مطعم جديد سجل: " + fresh[0].name
      : fresh.length + " مطاعم سجلوا حساب";
    $("#olaSub").textContent = fresh.map(function (r) { return r.ownerEmail || r.name; }).slice(0, 2).join(" · ");
  }

  /* ---- صندوق بيانات حساب المالك (بيظهر مرة واحدة) ---- */
  function showCreds(email, password, title) {
    var back = $("#credBackdrop");
    if (!back) { window.prompt("بيانات حساب المالك:", email + " / " + password); return; }
    $("#credTitle").textContent = title || "بيانات حساب المالك";
    $("#credEmail").textContent = email || "";
    $("#credPass").textContent = password || "";
    back.hidden = false;
  }

  function hideCreds() {
    var back = $("#credBackdrop");
    if (back) back.hidden = true;
    if ($("#credPass")) $("#credPass").textContent = "";
  }

  /* ---- حسابي (حساب صاحب المنصة) ---- */
  function renderAccount() {
    var u = provider.currentUser ? provider.currentUser() : null;
    if ($("#acctEmail")) $("#acctEmail").textContent = (u && u.email) || "—";
  }

  function genPassword() {
    var alpha = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var out = "";
    var buf = new Uint32Array(16);
    (window.crypto || window.msCrypto).getRandomValues(buf);
    for (var i = 0; i < 16; i++) out += alpha.charAt(buf[i] % alpha.length);
    var d = new Uint32Array(2);
    (window.crypto || window.msCrypto).getRandomValues(d);
    return out + "-" + (d[0] % 9000 + 1000) + "-" + (d[1] % 9000 + 1000);
  }

  function bindAccount() {
    if ($("#acctGenPass")) $("#acctGenPass").addEventListener("click", function () {
      if ($("#acctNewPass")) { $("#acctNewPass").value = genPassword(); toast("اتكتب باسورد قوي — انسخه بعد التغيير"); }
    });

    if ($("#acctPassForm")) $("#acctPassForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("#acctPassErr");
      err.hidden = true;
      var np = ($("#acctNewPass").value || "").trim();
      var cur = $("#acctPassCurrent").value || "";
      if (np.length < 10) { err.textContent = "الباسورد الجديد ١٠ حروف على الأقل"; err.hidden = false; return; }
      if (!cur) { err.textContent = "اكتب الباسورد الحالي للتأكيد"; err.hidden = false; return; }
      var btn = $("#acctPassBtn");
      btn.disabled = true;
      provider.callFunction("admin-account", { action: "password", currentPassword: cur, newPassword: np })
        .then(function () {
          btn.disabled = false;
          $("#acctPassCurrent").value = "";
          $("#acctNewPass").value = "";
          showCreds((provider.currentUser() || {}).email, np, "باسوردك الجديد");
          toast("الباسورد اتغيّر — احفظ الجديد");
        })
        .catch(function (er) {
          btn.disabled = false;
          var m = String((er && er.message) || "");
          if (m.indexOf("CURRENT_PASSWORD_WRONG") > -1) m = "الباسورد الحالي غلط";
          else if (m.indexOf("PASSWORD_TOO_SHORT") > -1) m = "الباسورد الجديد قصير";
          err.textContent = m;
          err.hidden = false;
        });
    });

    if ($("#acctEmailForm")) $("#acctEmailForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("#acctEmailErr");
      err.hidden = true;
      var email = ($("#acctNewEmail").value || "").trim();
      var cur = $("#acctEmailPass").value || "";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { err.textContent = "اكتب إيميل صحيح"; err.hidden = false; return; }
      if (!cur) { err.textContent = "اكتب الباسورد الحالي للتأكيد"; err.hidden = false; return; }
      var btn = $("#acctEmailBtn");
      btn.disabled = true;
      provider.callFunction("admin-account", { action: "email", currentPassword: cur, newEmail: email })
        .then(function (res) {
          btn.disabled = false;
          $("#acctEmailPass").value = "";
          $("#acctNewEmail").value = "";
          if ($("#acctEmail")) $("#acctEmail").textContent = (res && res.email) || email;
          toast("الإيميل اتغيّر — ادخل بيه من المرة الجاية");
        })
        .catch(function (er) {
          btn.disabled = false;
          var m = String((er && er.message) || "");
          if (m.indexOf("CURRENT_PASSWORD_WRONG") > -1) m = "الباسورد الحالي غلط";
          else if (m.indexOf("EMAIL_INVALID") > -1) m = "الإيميل مش صح";
          err.textContent = m;
          err.hidden = false;
        });
    });
  }

  function bindCreds() {
    var back = $("#credBackdrop");
    if (!back || back.dataset.bound) return;
    back.dataset.bound = "1";
    if ($("#credClose")) $("#credClose").addEventListener("click", hideCreds);
    if ($("#credDone")) $("#credDone").addEventListener("click", hideCreds);
    back.addEventListener("click", function (e) { if (e.target === back) hideCreds(); });
    $$("[data-copy]", back).forEach(function (b) {
      b.addEventListener("click", function () {
        var el = $("#" + b.getAttribute("data-copy"));
        var txt = el ? el.textContent : "";
        if (!txt) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { toast("اتنسخ"); })
            .catch(function () { toast("مقدرناش ننسخ، انسخه بإيدك"); });
        } else { toast("انسخه بإيدك"); }
      });
    });
  }

  function renderRestos() {
    var list = state.restos.slice().sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.name).localeCompare(String(b.name), "ar");
    });
    var mineId = myRestaurantId();
    if (!isAdminRole()) {
      list = list.filter(function (r) { return r.id === mineId; });
    }
    var newBtn = $("#newRestoBtn");
    if (newBtn) newBtn.hidden = !isAdminRole();
    $("#restoCount").textContent = list.length ? list.length + " مطعم" : "";
    $("#restoListEmpty").hidden = list.length > 0;
    $("#restoList").innerHTML = list.map(function (r) {
      var count = dishesOf(r.id).length;
      var st = (state.restoStats || {})[r.id];
      var figLine = '<span class="ai-sub resto-figures">' + (st && st.orders
        ? (st.orders + " طلب · مبيعات " + money(st.sales) + " · عمولة " + money(st.commission))
        : "مفيش طلبات لسه") + "</span>";
      return '' +
        '<li class="admin-item' + (isOpenNow(r) ? "" : " closed") + '" data-resto="' + esc(r.id) + '">' +
          '<img class="ai-thumb" src="' + esc(assetUrl(r.cover)) + '" alt="">' +
          '<div class="ai-main">' +
            '<span class="ai-title">' + esc(r.name) + "</span>" +
            '<span class="ai-sub">' + esc(r.area || "—") + " · " + esc(r.cuisineLabel || r.cuisine || "") + " · " + count + " صنف</span>" +
            '<span class="ai-sub">توصيل ' + money(r.deliveryFee) + " · أقل طلب " + money(r.minOrder) + "</span>" +
            '<span class="ai-sub">مواعيد: ' + esc(hoursLabel(r)) + ((r.closedDays || []).length ? " · إجازة " + r.closedDays.length + " يوم" : "") + "</span>" +
            figLine +
            '<span class="ai-sub owner-line' + (r.ownerId ? " is-linked" : "") + '">' +
              (r.ownerId ? "الحساب مربوط" + (r.ownerEmail ? " · " + esc(r.ownerEmail) : "") : "مفيش حساب مربوط") +
            "</span>" +
          "</div>" +
          '<span class="pill owner-pill' + (r.ownerId ? " on" : " off") + '">' + (r.ownerId ? "مربوط" : "مش مربوط") + "</span>" +
          '<span class="pill' + (isOpenNow(r) ? "" : " off") + '">' + (isOpenNow(r) ? "مفتوح" : "مقفول") + "</span>" +
          '<div class="ai-actions">' +
            '<button class="link-btn" data-act="dishes">الأصناف</button>' +
            (isAdminRole() ? '<button class="link-btn" data-act="detail">تفاصيل</button>' : "") +
            (isAdminRole() ? '<button class="link-btn" data-act="edit">تعديل</button>' : "") +
            (isAdminRole() && !r.ownerId ? '<button class="link-btn" data-act="newowner">إنشاء حساب المالك</button>' : "") +
            (isAdminRole() && r.ownerId ? '<button class="link-btn" data-act="pass">كلمة سر جديدة</button>' : "") +
            (isAdminRole() ? '<button class="link-btn danger" data-act="delete">حذف</button>' : "") +
          "</div>" +
        "</li>";
    }).join("");
    renderOwnerLinkedAlert();
  }

  /* ---- أرقام كل مطعم في القائمة (من أول يوم) ---- */
  function loadRestoStats() {
    var today = ymd(new Date());
    var monthStart = ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    return Promise.all([
      provider.panelCommissions("2020-01-01", today).catch(function () { return null; }),
      provider.panelCommissions(monthStart, today).catch(function () { return null; })
    ]).then(function (res) {
      var map = {};
      ((res[0] && res[0].restaurants) || []).forEach(function (r) { map[r.id] = r; });
      state.restoStats = map;
      state.monthComm = res[1] && res[1].totals ? res[1].totals : null;
      if (state.role === "admin") { renderRestos(); renderDash(); }
    });
  }

  /* ---------------- محرر المطعم ---------------- */
  function blankResto() {
    return {
      id: "", name: "", cuisine: "egyptian", cuisineLabel: "", area: "", cover: "",
      rating: 4.5, deliveryTime: "٢٥–٣٥ دقيقة",
      deliveryFee: sNum(state.settings && state.settings.default_delivery_fee, 15),
      minOrder: sNum(state.settings && state.settings.default_min_order, 50),
      commissionRate: sNum(state.settings && state.settings.default_commission_rate, 10),
      freeDeliveryOver: 200, whatsappNumber: "", phoneNumber: "", tag: "",
      isOpen: true, sortOrder: state.restos.length
    };
  }

  /* ---------------- مناطق التوصيل ---------------- */
  function renderAreaPicker(picked, fees) {
    var box = $("#areaList");
    if (!box) return;
    picked = picked || [];
    fees = fees || {};
    var html = "";
    (window.ALEX_AREAS || []).forEach(function (g) {
      html += '<p class="area-group-title">' + g.name + "</p>";
      g.areas.forEach(function (a) {
        var on = picked.indexOf(a.id) !== -1;
        var fee = fees[a.id] != null ? fees[a.id] : "";
        html += '<label class="area-item' + (on ? " on" : "") + '" data-name="' + a.name + '">' +
          '<input type="checkbox" value="' + a.id + '"' + (on ? " checked" : "") + ">" +
          "<span>" + a.name + "</span>" +
          '<input class="area-fee" type="number" min="0" step="1" data-fee="' + a.id + '" placeholder="رسوم" value="' + fee + '">' +
          "</label>";
      });
    });
    box.innerHTML = html;
    updateAreaCount();
  }

  function pickedAreaIds() {
    return $$("#areaList input[type=checkbox]:checked").map(function (i) { return i.value; });
  }

  function pickedAreaFees() {
    var out = {};
    $$("#areaList .area-item").forEach(function (row) {
      var cb = row.querySelector("input[type=checkbox]");
      var fee = row.querySelector(".area-fee");
      if (cb && cb.checked && fee && fee.value !== "") out[cb.value] = Number(fee.value);
    });
    return out;
  }

  function updateAreaCount() {
    var n = pickedAreaIds().length;
    var el = $("#areaCount");
    if (el) el.textContent = n
      ? "محدد " + n + " منطقة. سيب الرسوم فاضية لو نفس رسوم المطعم."
      : "مفيش مناطق محددة — المطعم بيوصّل لكل المناطق.";
  }

  function openRestoForm(resto) {
    var r = resto || blankResto();
    $("#restoFormTitle").textContent = resto ? "تعديل: " + r.name : "مطعم جديد";
    $("#rId").value = r.id || "";
    $("#rName").value = r.name || "";
    $("#rCuisine").value = r.cuisine || "egyptian";
    $("#rCuisineLabel").value = r.cuisineLabel || "";
    $("#rArea").value = r.area || "";
    $("#rRating").value = r.rating != null ? r.rating : 4.5;
    $("#rCover").value = r.cover || "";
    $("#rFee").value = r.deliveryFee != null ? r.deliveryFee : 15;
    $("#rMin").value = r.minOrder != null ? r.minOrder : 50;
    $("#rFree").value = r.freeDeliveryOver != null ? r.freeDeliveryOver : 200;
    $("#rTime").value = r.deliveryTime || "";
    $("#rTag").value = r.tag || "";
    $("#rWa").value = r.whatsappNumber || "";
    $("#rPhone").value = r.phoneNumber || "";
    $("#rSort").value = r.sortOrder || 0;
    $("#rOpen").value = r.isOpen === false ? "closed" : "open";
    $("#rOpenTime").value = r.openTime || "";
    $("#rCloseTime").value = r.closeTime || "";
    $$("#rDays input").forEach(function (i) { i.checked = (r.closedDays || []).indexOf(Number(i.value)) !== -1; });
    $("#rOwner").value = r.ownerId || "";
    renderOwnerCard(resto);
    renderAreaPicker(r.areas || [], r.areaFees || {});
    if ($("#areaSearch")) $("#areaSearch").value = "";
    $("#rCoverState").textContent = "";
    showError($("#restoErr"), "");
    $$("#restoForm .field").forEach(function (f) { f.classList.remove("invalid"); });
    $$("#restoForm .err").forEach(function (e) { e.textContent = ""; });
    showSection("restoForm");
  }

  /* ---------------- حساب صاحب المطعم ---------------- */
  function renderOwnerCard(resto) {
    var ownerId = (resto && resto.ownerId) || "";
    var email = (resto && resto.ownerEmail) || "";
    var hasResto = !!(resto && resto.id);
    var box = $("#ownerCreateBox");
    $("#ownerEmail").value = email;
    $("#ownerState").textContent = ownerId
      ? "الحساب مربوط ✅ " + (email || "من غير إيميل") + " — صاحبه بيشوف طلبات المطعم ده بس."
      : email
        ? "الإيميل محفوظ (" + email + ") ومستني أول حساب يتعمل بيه، أو اعمل الحساب بنفسك تحت."
        : "مفيش حساب مربوط بالمطعم لسه.";
    $("#ownerUnlinkBtn").hidden = !hasResto || (!ownerId && !email);
    if (box) box.hidden = !hasResto || !!ownerId;
    $("#ownerHint").textContent = hasResto
      ? "أول حساب يتعمل بالإيميل ده بيتربط بالمطعم لوحده، ولو الحساب موجود بيتنقل عليه فورًا."
      : "احفظ المطعم الأول، وبعدين اكتب إيميل صاحبه.";
  }

  function collectResto() {
    return {
      id: $("#rId").value || "",
      name: $("#rName").value.trim(),
      cuisine: $("#rCuisine").value,
      cuisineLabel: $("#rCuisineLabel").value.trim(),
      area: $("#rArea").value.trim(),
      cover: $("#rCover").value.trim(),
      rating: Number($("#rRating").value || 0),
      deliveryTime: $("#rTime").value.trim(),
      deliveryFee: Number($("#rFee").value || 0),
      minOrder: Number($("#rMin").value || 0),
      freeDeliveryOver: Number($("#rFree").value || 0),
      whatsappNumber: $("#rWa").value.replace(/[^\d]/g, ""),
      phoneNumber: $("#rPhone").value.trim(),
      tag: $("#rTag").value.trim(),
      isOpen: $("#rOpen").value === "open",
      openTime: $("#rOpenTime").value || "",
      closeTime: $("#rCloseTime").value || "",
      closedDays: $$("#rDays input").filter(function (i) { return i.checked; }).map(function (i) { return Number(i.value); }),
      sortOrder: Number($("#rSort").value || 0),
      ownerId: ($("#rOwner").value || "").trim(),
      areas: pickedAreaIds(),
      areaFees: pickedAreaFees()
    };
  }

  function validateResto(r) {
    var ok = true;
    function fail(id, msg) {
      var field = $("#" + id).closest(".field");
      field.classList.add("invalid");
      var err = $('[data-err="' + id + '"]', field);
      if (err) err.textContent = msg;
      ok = false;
    }
    $$("#restoForm .field").forEach(function (f) { f.classList.remove("invalid"); });
    $$("#restoForm .err").forEach(function (e) { e.textContent = ""; });
    if (r.name.length < 2) fail("rName", "اكتب اسم المطعم");
    if (r.whatsappNumber.length < 8) fail("rWa", "رقم واتساب بالصيغة الدولية، مثال 201012345678");
    if (!(r.deliveryFee >= 0) || !(r.minOrder >= 0)) fail("rFee", "الأرقام لازم تكون صفر أو أكتر");
    if ((r.openTime && !r.closeTime) || (!r.openTime && r.closeTime)) fail("rOpenTime", "اكتب وقت الفتح والقفل مع بعض، أو سيبهم فاضيين");
    return ok;
  }

  /* ---------------- أصناف المطعم ---------------- */
  function openDishes(restoId) {
    state.restoId = restoId;
    renderDishes();
    showSection("dishes");
  }

  function renderDishes() {
    var resto = state.restos.filter(function (r) { return r.id === state.restoId; })[0];
    $("#dishesTitle").textContent = resto ? "أصناف " + resto.name : "الأصناف";
    var all = dishesOf(state.restoId).sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.name).localeCompare(String(b.name), "ar");
    });
    var cats = [];
    all.forEach(function (d) {
      var c = (d.cat || "").trim();
      if (c && cats.indexOf(c) === -1) cats.push(c);
    });
    var sel = $("#dishCatFilter");
    if (sel) {
      if (state.dishCat && cats.indexOf(state.dishCat) === -1) state.dishCat = "";
      sel.innerHTML = '<option value="">كل الأقسام</option>' + cats.map(function (c) {
        return '<option value="' + esc(c) + '"' + (c === state.dishCat ? " selected" : "") + ">" + esc(c) + "</option>";
      }).join("");
    }
    var list = state.dishCat ? all.filter(function (d) { return (d.cat || "").trim() === state.dishCat; }) : all;
    var off = list.filter(function (d) { return d.isAvailable === false; }).length;
    $("#dishesCount").textContent = list.length
      ? list.length + " صنف" + (off ? " · " + off + " مش متاح" : "") + (state.dishCat ? " في " + state.dishCat : "")
      : "";
    $("#dishListEmpty").hidden = list.length > 0;
    $("#dishList").innerHTML = list.map(function (d) {
      return '' +
        '<li class="admin-item' + (d.isAvailable === false ? " closed" : "") + '" data-dish="' + esc(d.id) + '">' +
          '<img class="ai-thumb" src="' + esc(assetUrl(d.img)) + '" alt="">' +
          '<div class="ai-main">' +
            '<span class="ai-title">' + esc(d.name) + "</span>" +
            '<span class="ai-sub">' + esc(d.cat || "—") + "</span>" +
            '<span class="ai-price">' + money(d.price) + "</span>" +
          "</div>" +
          '<span class="pill' + (d.isAvailable === false ? " off" : "") + '">' + (d.isAvailable === false ? "مش متاح" : "متاح") + "</span>" +
          '<div class="ai-actions">' +
            '<button class="link-btn" data-act="toggle">' + (d.isAvailable === false ? "رجّعه متاح" : "وقفه مؤقتًا") + "</button>" +
            '<button class="link-btn" data-act="edit">تعديل</button>' +
            '<button class="link-btn danger" data-act="delete">حذف</button>' +
          "</div>" +
        "</li>";
    }).join("");
  }

  /* ---------------- خيارات الصنف ---------------- */
  var optSeq = 0;
  function optId(prefix) { optSeq += 1; return prefix + Date.now().toString(36) + optSeq; }

  function renderDishOptions() {
    var host = $("#dOptGroups");
    if (!host) return;
    var groups = state.dishOptions || [];
    if (!groups.length) {
      host.innerHTML = '<p class="opt-none">مفيش خيارات للصنف ده.</p>';
      return;
    }
    host.innerHTML = groups.map(function (g, gi) {
      var rows = (g.choices || []).map(function (c, ci) {
        return '<div class="opt-c">' +
          '<input type="text" data-cname="' + gi + '.' + ci + '" value="' + esc(c.name) + '" placeholder="اسم الاختيار">' +
          '<input type="number" data-cprice="' + gi + '.' + ci + '" value="' + (Number(c.price) || 0) + '" step="1" min="0" placeholder="0">' +
          '<button type="button" class="opt-del" data-cdel="' + gi + '.' + ci + '" aria-label="حذف الاختيار">×</button>' +
        "</div>";
      }).join("");
      return '<div class="opt-g" data-gi="' + gi + '">' +
        '<div class="opt-g-head">' +
          '<input type="text" data-gname="' + gi + '" value="' + esc(g.name) + '" placeholder="اسم المجموعة (مثال: الحجم)">' +
          '<select data-gtype="' + gi + '">' +
            '<option value="single"' + (g.type === "single" ? " selected" : "") + ">اختيار واحد</option>" +
            '<option value="multi"' + (g.type === "multi" ? " selected" : "") + ">اختيار متعدد</option>" +
          "</select>" +
          '<button type="button" class="opt-del" data-gdel="' + gi + '" aria-label="حذف المجموعة">×</button>' +
        "</div>" +
        '<div class="opt-choices">' + (rows || '<p class="opt-none">مفيش اختيارات لسه.</p>') + "</div>" +
        '<button type="button" class="opt-add-c" data-cadd="' + gi + '">+ اختيار</button>' +
      "</div>";
    }).join("");
  }

  function openDishForm(dish) {
    var d = dish || { id: "", name: "", cat: "", desc: "", price: "", img: "", isAvailable: true, sortOrder: dishesOf(state.restoId).length };
    $("#dishFormTitle").textContent = dish ? "تعديل: " + d.name : "صنف جديد";
    $("#dId").value = d.id || "";
    $("#dName").value = d.name || "";
    $("#dCat").value = d.cat || "";
    var catSeen = [];
    dishesOf(state.restoId).forEach(function (x) {
      var c = (x.cat || "").trim();
      if (c && catSeen.indexOf(c) === -1) catSeen.push(c);
    });
    $("#dCatList").innerHTML = catSeen.map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join("");
    $("#dPrice").value = d.price != null ? d.price : "";
    $("#dDesc").value = d.desc || "";
    $("#dImg").value = d.img || "";
    $("#dSort").value = d.sortOrder || 0;
    $("#dAvail").value = d.isAvailable === false ? "0" : "1";
    $("#dImgState").textContent = "";
    state.dishOptions = JSON.parse(JSON.stringify(d.options || []));
    renderDishOptions();
    showError($("#dishErr"), "");
    $$("#dishForm .err").forEach(function (e) { e.textContent = ""; });
    $$("#dishForm .field").forEach(function (f) { f.classList.remove("invalid"); });
    $("#dishBackdrop").hidden = false;
  }


  /* ---------------- الطلبات ---------------- */
  var STATUS_LABEL = { new: "جديد", accepted: "مقبول", on_the_way: "في الطريق", rejected: "مرفوض", delivered: "تم التسليم", canceled: "ملغي" };

  function timeLabel(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
  }

  var ADDR_LABEL = { home: "البيت", work: "الشغل", other: "تاني" };

  function addrBlock(o) {
    var list = o.customerAddresses || [];
    if (!list.length) return "";
    return '<div class="oc-addrs">' +
      '<span class="oc-addrs-h">عناوين العميل المحفوظة</span>' +
      list.map(function (a) {
        return '<span class="oc-addr-chip' + (a.is_default ? " is-default" : "") + '">' +
          esc(ADDR_LABEL[a.label] || "عنوان") +
          (a.area_name ? " · " + esc(a.area_name) : "") +
          (a.details ? " — " + esc(a.details) : "") +
          (a.is_default ? ' <em>افتراضي</em>' : "") +
          "</span>";
      }).join("") +
    "</div>";
  }

  function openPrintSheet(o) {
    var resto = state.restos.filter(function (r) { return r.id === o.restaurantId; })[0];
    $("#psTitle").textContent = "طلب #" + (o.code || o.id.slice(0, 6));
    $("#psMeta").textContent = (resto ? resto.name + " · " : "") + timeLabel(o.createdAt) + " · " + (STATUS_LABEL[o.status] || o.status) +
      (o.scheduledFor ? " · مجدول " + schedLabel(o.scheduledFor) : "");
    var rows = o.items.map(function (i) {
      var extra = [];
      if (i.options) extra.push(esc(i.options));
      if (i.note) extra.push("ملاحظة: " + esc(i.note));
      return "<tr><td>" + esc(i.qty) + "</td><td>" + esc(i.name) +
        (extra.length ? '<div class="ps-opt">' + extra.join(" · ") + "</div>" : "") +
        "</td><td>" + money(i.price) + "</td><td>" + money(i.price * i.qty) + "</td></tr>";
    }).join("");
    var trail = [];
    if (o.acceptedAt) trail.push("اتقبل " + timeLabel(o.acceptedAt));
    if (o.onTheWayAt) trail.push("في الطريق " + timeLabel(o.onTheWayAt));
    if (o.deliveredAt) trail.push("اتسلم " + timeLabel(o.deliveredAt));
    if (o.rejectedAt) trail.push("اترفض " + timeLabel(o.rejectedAt));
    $("#psBody").innerHTML =
      '<table class="ps-table"><thead><tr><th>كمية</th><th>الصنف</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>' + rows + "</tbody></table>" +
      '<div class="ps-totals">' +
        '<div><span>المجموع</span><strong>' + money(o.subtotal) + "</strong></div>" +
        '<div><span>التوصيل</span><strong>' + money(o.deliveryFee) + "</strong></div>" +
        '<div class="ps-grand"><span>الإجمالي</span><strong>' + money(o.total) + "</strong></div>" +
      "</div>" +
      '<div class="ps-info">' +
        "<div><span>العميل</span><strong>" + esc(o.customerName) + "</strong></div>" +
        "<div><span>الموبايل</span><strong>" + esc(o.customerPhone) + "</strong></div>" +
        "<div><span>العنوان</span><strong>" + esc(o.address) + "</strong></div>" +
        (o.notes ? "<div><span>ملاحظات</span><strong>" + esc(o.notes) + "</strong></div>" : "") +
        (trail.length ? "<div><span>سجل الطلب</span><strong>" + esc(trail.join(" · ")) + "</strong></div>" : "") +
      "</div>";
    $("#printSheet").hidden = false;
    $("#printSheet").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openStatsPrint() {
    var s = state.stats || {};
    var rows = (s.restaurants || []).map(function (x) {
      return "<tr><td>" + esc(x.name || x.id) + "</td><td>" + (x.count || 0) + "</td><td>" + money(x.total) + "</td></tr>";
    }).join("");
    var top = (s.top || []).map(function (x) {
      return "<tr><td>" + esc(x.name) + "</td><td>" + (x.qty || 0) + "</td></tr>";
    }).join("");
    $("#psTitle").textContent = "تقرير الفترة";
    $("#psMeta").textContent = (s.from && s.to ? "من " + s.from + " إلى " + s.to : "") + " · طُبع " + dateShort(new Date().toISOString());
    $("#psBody").innerHTML =
      '<div class="ps-totals">' +
        '<div><span>المبيعات</span><strong>' + money(s.sales || 0) + "</strong></div>" +
        '<div><span>عدد الطلبات</span><strong>' + (s.count || 0) + "</strong></div>" +
        '<div class="ps-grand"><span>متوسط الطلب</span><strong>' + money(s.avg || 0) + "</strong></div>" +
      "</div>" +
      (rows ? '<table class="ps-table"><thead><tr><th>المطعم</th><th>طلبات</th><th>مبيعات</th></tr></thead><tbody>' + rows + "</tbody></table>" : "<p>مفيش طلبات في الفترة دي.</p>") +
      (top ? '<table class="ps-table"><thead><tr><th>الصنف</th><th>الكمية</th></tr></thead><tbody>' + top + "</tbody></table>" : "");
    $("#printSheet").hidden = false;
    $("#printSheet").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function schedLabel(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" }).format(new Date(iso));
    } catch (e) { return String(iso); }
  }

  /* الطلب المجدول ماينبهش غير قبل معاده بنص ساعة */
  function schedDue(o) {
    if (!o.scheduledFor) return true;
    return (Date.parse(o.scheduledFor) - Date.now()) <= 30 * 60000;
  }

  function orderCard(o) {
    var resto = state.restos.filter(function (r) { return r.id === o.restaurantId; })[0];
    var items = o.items.map(function (i) {
      var extra = "";
      if (i.options) extra += '<span class="oi-opts">' + esc(i.options) + "</span>";
      if (i.note) extra += '<span class="oi-note">ملاحظة: ' + esc(i.note) + "</span>";
      return "<li>" + esc(i.qty) + " × " + esc(i.name) + " — " + money(i.price * i.qty) + extra + "</li>";
    }).join("");
    var actions = "";
    if (o.status === "new") {
      actions = '<button class="btn btn-sm btn-primary" data-ostatus="accepted">قبول</button>' +
                '<button class="btn btn-sm btn-outline danger" data-ostatus="rejected">رفض</button>';
    } else if (o.status === "accepted") {
      actions = '<button class="btn btn-sm btn-primary" data-ostatus="on_the_way">في الطريق</button>';
    } else if (o.status === "on_the_way") {
      actions = '<button class="btn btn-sm btn-primary" data-ostatus="delivered">تم التسليم</button>';
    }
    var trail = [];
    if (o.scheduledFor) trail.push("مجدول " + schedLabel(o.scheduledFor));
    trail.push("اتعمل " + timeLabel(o.createdAt));
    if (o.acceptedAt) trail.push("اتقبل " + timeLabel(o.acceptedAt));
    if (o.onTheWayAt) trail.push("في الطريق " + timeLabel(o.onTheWayAt));
    if (o.rejectedAt) trail.push("اترفض " + timeLabel(o.rejectedAt));
    if (o.deliveredAt) trail.push("اتسلم " + timeLabel(o.deliveredAt));
    return '' +
      '<li class="order-card st-' + esc(o.status) + '" data-order="' + esc(o.id) + '">' +
        '<div class="oc-head">' +
          '<span class="oc-code">#' + esc(o.code || o.id.slice(0, 6)) + '</span>' +
          '<span class="oc-status">' + esc(STATUS_LABEL[o.status] || o.status) + '</span>' +
          (o.scheduledFor ? '<span class="oc-sched">مجدول ' + esc(schedLabel(o.scheduledFor)) + '</span>' : '') +
          '<span class="oc-time">' + esc(timeLabel(o.createdAt)) + '</span>' +
        '</div>' +
        (state.role === "admin" && resto ? '<div class="oc-resto">' + esc(resto.name) + '</div>' : '') +
        '<ul class="oc-items">' + items + '</ul>' +
        '<div class="oc-cust">' + esc(o.customerName) + ' · <a href="tel:' + esc(o.customerPhone) + '">' + esc(o.customerPhone) + '</a></div>' +
        '<div class="oc-addr">' + esc(o.address) + '</div>' +
        addrBlock(o) +
        (o.notes ? '<div class="oc-notes">ملاحظات: ' + esc(o.notes) + '</div>' : '') +
        '<div class="oc-total">الإجمالي ' + money(o.total) + ' <span class="muted">(توصيل ' + money(o.deliveryFee) + ')</span>' +
          (o.discount > 0 ? ' <span class="oc-disc">خصم نقاط ' + money(o.discount) + '</span>' : '') + '</div>' +
        '<div class="oc-actions">' + actions +
          '<button class="btn btn-sm btn-outline" data-print="1" type="button">تفاصيل وطباعة</button>' +
        '</div>' +
        '<div class="oc-trail">' + esc(trail.join(" · ")) + '</div>' +
      '</li>';
  }

  function starsLine(n) {
    var out = "";
    for (var i = 1; i <= 5; i++) out += '<span class="rv-star' + (i <= n ? " on" : "") + '">★</span>';
    return '<span class="rv-stars">' + out + "</span>";
  }

  function reviewCard(v) {
    var hidden = v.status === "hidden";
    var when = "";
    try { when = new Date(v.created_at).toLocaleString("ar-EG", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }); } catch (e) { when = v.created_at || ""; }
    return '' +
      '<li class="order-card review-card' + (hidden ? " is-hidden" : "") + '">' +
        '<div class="oc-head">' +
          '<span class="oc-code">#' + esc(v.order_code || "") + '</span>' +
          starsLine(v.rating) +
          (hidden ? '<span class="oc-status">مخفي</span>' : '') +
          '<span class="oc-time">' + esc(when) + '</span>' +
        '</div>' +
        (v.restaurant_name ? '<div class="oc-resto">' + esc(v.restaurant_name) + '</div>' : '') +
        (v.comment ? '<div class="oc-addr">' + esc(v.comment) + '</div>' : '<div class="oc-addr muted">بدون تعليق</div>') +
        '<div class="oc-cust">' + esc(v.customer_name || "عميل") + '</div>' +
        '<div class="oc-actions">' +
          (hidden
            ? '<button class="btn btn-sm btn-outline" data-rid="' + esc(v.id) + '" data-rstatus="published">إرجاع للنشر</button>'
            : '<button class="btn btn-sm btn-outline danger" data-rid="' + esc(v.id) + '" data-rstatus="hidden">إخفاء</button>') +
        '</div>' +
      '</li>';
  }

  function renderReviews() {
    var all = state.reviews || [];
    var list = all.filter(function (v) { return !state.revFilter || v.restaurant_id === state.revFilter; });
    var pub = list.filter(function (v) { return v.status !== "hidden"; });
    var sum = pub.reduce(function (s, v) { return s + Number(v.rating || 0); }, 0);
    var avg = pub.length ? sum / pub.length : 0;
    if ($("#revSummary")) {
      $("#revSummary").textContent = list.length
        ? ("متوسط التقييم " + (avg ? avg.toFixed(1) : "—") + " من ٥ · " + pub.length + " تقييم منشور" +
           (list.length - pub.length ? " · " + (list.length - pub.length) + " مخفي" : ""))
        : "";
    }
    var sel = $("#revRestoFilter");
    if (sel) {
      var names = {};
      all.forEach(function (v) { if (v.restaurant_id) names[v.restaurant_id] = v.restaurant_name || v.restaurant_id; });
      var opts = ['<option value="">كل المطاعم</option>'];
      Object.keys(names).forEach(function (id) {
        opts.push('<option value="' + esc(id) + '"' + (state.revFilter === id ? " selected" : "") + ">" + esc(names[id]) + "</option>");
      });
      sel.innerHTML = opts.join("");
    }
    $("#reviewList").innerHTML = list.map(reviewCard).join("");
    $("#reviewsEmpty").hidden = list.length > 0;
  }

  function loadReviews() {
    var pRev = isAdminRole() ? provider.listReviews() : provider.ownerReviews();
    return pRev.then(function (rows) {
      state.reviews = rows || [];
      renderReviews();
    }).catch(function (e) { toast("مقدرناش نجيب التقييمات: " + e.message); });
  }

  /* ---------------- الأرقام (المرحلة 5) ---------------- */
  function hourLabel(h) {
    var n = Number(h || 0);
    var hh = n % 12;
    if (hh === 0) hh = 12;
    return hh + " " + (n < 12 ? "ص" : "م");
  }

  function statsRange(period) {
    var now = new Date();
    if (period === "today") return { from: ymd(now), to: ymd(now) };
    if (period === "week") return { from: ymd(new Date(now.getTime() - 6 * 86400000)), to: ymd(now) };
    if (period === "last") {
      var first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      var last = new Date(now.getFullYear(), now.getMonth(), 0);
      return { from: ymd(first), to: ymd(last) };
    }
    if (period === "custom") {
      return { from: $("#statsFrom").value || ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: $("#statsTo").value || ymd(now) };
    }
    return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now) };
  }

  function loadStats() {
    var r = statsRange(state.statsPeriod);
    $("#statsFrom").value = r.from;
    $("#statsTo").value = r.to;
    var pStats = isAdminRole() ? provider.panelStats(r.from, r.to) : provider.ownerStats(r.from, r.to);
    return pStats.then(function (s) {
      state.stats = s || {};
      renderStats();
    }).catch(function (e) { toast("مقدرناش نجيب الأرقام: " + e.message); });
  }

  function renderStats() {
    var s = state.stats || {};
    var count = Number(s.count || 0);
    var rs0 = s.restaurants || [];
    $("#statSales").textContent = money(s.sales || 0);
    $("#statSalesSub").textContent = count + " طلب";
    $("#statCount").textContent = count + " طلب";
    $("#statCountSub").textContent = count ? "متوسط " + money(s.avg || 0) + " للطلب" : "في الفترة";
    $("#statAvg").textContent = money(s.avg || 0);
    $("#statTopResto").textContent = rs0.length ? esc(rs0[0].name || rs0[0].id) : "—";
    $("#statTopRestoSub").textContent = rs0.length ? (money(rs0[0].total) + " · " + (rs0[0].count || 0) + " طلب") : "";
    $("#statsPeriodLabel").textContent = s.from && s.to ? ("الفترة من " + s.from + " إلى " + s.to) : "";

    var top = s.top || [];
    $("#statTop").innerHTML = top.map(function (x) {
      return "<li><span>" + esc(x.name) + "</span><strong>" + (x.qty || 0) + "</strong></li>";
    }).join("");
    $("#statTopEmpty").hidden = top.length > 0;

    var hours = s.hours || [];
    $("#statHours").innerHTML = hours.map(function (x) {
      return "<li><span>" + hourLabel(x.hour) + "</span><strong>" + (x.count || 0) + " طلب</strong></li>";
    }).join("");

    var rs = s.restaurants || [];
    $("#statRestos").innerHTML = rs.map(function (x) {
      return "<li><span>" + esc(x.name || x.id) + "</span><strong>" + money(x.total) + "</strong><em>" + (x.count || 0) + " طلب</em></li>";
    }).join("");
    $("#statRestosEmpty").hidden = rs.length > 0;
  }

  function rangeStart(r) {
    var now = new Date();
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (r === "today") return d.getTime();
    if (r === "week") return d.getTime() - 6 * 86400000;
    if (r === "month") return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return 0;
  }

  function orderMatches(o) {
    var f = state.orderFilter;
    if (f === "scheduled") {
      if (!o.scheduledFor) return false;
      if (["new", "accepted", "on_the_way"].indexOf(o.status) === -1) return false;
    } else if (f !== "all" && o.status !== f) return false;
    var t = Date.parse(o.createdAt || "") || 0;
    if (t < rangeStart(state.orderRange)) return false;
    var q = (state.orderQuery || "").trim().toLowerCase();
    if (q) {
      var hay = [o.code, o.customerName, o.customerPhone, o.address].join(" ").toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  }

  /* ---------------- لوحة النهاردة ---------------- */
  function renderDash() {
    var box = $("#dashStrip");
    if (!box) return;
    box.hidden = false;
    var today = cairoDay(new Date().toISOString());
    var todays = (state.orders || []).filter(function (o) { return cairoDay(o.createdAt) === today; });
    var paid = todays.filter(function (o) {
      return o.status === "accepted" || o.status === "on_the_way" || o.status === "delivered";
    });
    var sales = paid.reduce(function (s, o) { return s + Number(o.total || 0); }, 0);
    $("#dashOrders").textContent = todays.length ? todays.length + " طلب" : "٠";
    $("#dashSales").textContent = money(sales);
    $("#dashPending").textContent = String(newCount());
    $("#dashComm").textContent = state.monthComm ? money(state.monthComm.commission || 0) : "—";
    var hb = $("#homeOrdersBadge");
    var hint = $("#homeOrdersHint");
    var fresh = newCount();
    if (hb) { hb.hidden = fresh === 0; hb.textContent = String(fresh); }
    if (hint) hint.textContent = fresh ? "فيه " + fresh + (fresh === 1 ? " طلب مستني موافقتك" : " طلبات مستنية موافقتك") : "كل الطلبات في مكان واحد";
    renderCourierBadge();
  }

  /* ---------------- طلب مندوب ---------------- */
  var courierBoard = { has_own_courier: false, eligible: [], waiting: [], assigned: [] };

  function renderCourierBadge() {
    var b = $("#courierBadge");
    if (!b) return;
    var n = (courierBoard.eligible || []).length + (courierBoard.waiting || []).length;
    b.hidden = n === 0;
    b.textContent = String(n);
  }

  function crOrderLine(o) {
    var items = (o.items || []).map(function (i) { return esc(i.qty) + "×" + esc(i.name); }).join("، ");
    return '<span class="cr-items">' + esc(items || "—") + "</span>";
  }

  function crCard(o, kind) {
    var acts = "";
    if (kind === "eligible") {
      acts = '<button class="btn btn-sm btn-primary" type="button" data-cr="request" data-id="' + esc(o.id) + '">طلب مندوب</button>';
    } else if (kind === "waiting") {
      acts = '<button class="btn btn-sm btn-outline danger" type="button" data-cr="cancel" data-id="' + esc(o.id) + '">إلغاء الطلب</button>';
    }
    var courier = "";
    if (kind === "assigned") {
      var nm = o.courier_name || "مندوب";
      courier = '<div class="cr-courier">' +
        '<span class="cr-courier-name">' + esc(nm) + "</span>" +
        (o.courier_phone ? '<a class="cr-call" href="tel:' + esc(o.courier_phone) + '">' + esc(o.courier_phone) + "</a>" : "") +
        '<span class="cr-state">' + (o.status === "on_the_way" ? "استلم من المطعم وفي الطريق" : "لسه مجاش يستلم") + "</span>" +
        "</div>";
    }
    var pill = kind === "eligible" ? '<span class="cr-pill need">محتاج مندوب</span>'
             : kind === "waiting" ? '<span class="cr-pill wait">مستني قبول</span>'
             : '<span class="cr-pill on">مع مندوب</span>';
    return '' +
      '<li class="cr-card ' + kind + '">' +
        '<div class="cr-head">' +
          '<span class="cr-code">#' + esc(o.code || String(o.id).slice(0, 6)) + "</span>" +
          pill +
          '<span class="cr-total">' + money(o.total) + "</span>" +
        "</div>" +
        '<div class="cr-line"><strong>' + esc(o.customer_name) + "</strong> · " + esc(o.address) + "</div>" +
        '<div class="cr-line muted">' + crOrderLine(o) + "</div>" +
        courier +
        (acts ? '<div class="cr-acts">' + acts + "</div>" : "") +
      "</li>";
  }

  function renderCourierBoard() {
    var b = courierBoard || {};
    var chk = $("#ownCourierChk");
    if (chk) chk.checked = !!b.has_own_courier;
    var groups = [["eligible", "#crEligible", "#crEligibleCount", "#crEligibleEmpty"],
                  ["waiting", "#crWaiting", "#crWaitingCount", "#crWaitingEmpty"],
                  ["assigned", "#crAssigned", "#crAssignedCount", "#crAssignedEmpty"]];
    groups.forEach(function (g) {
      var rows = b[g[0]] || [];
      var list = $(g[1]);
      if (!list) return;
      list.innerHTML = rows.map(function (o) { return crCard(o, g[0]); }).join("");
      $(g[2]).textContent = rows.length ? String(rows.length) : "";
      $(g[3]).hidden = rows.length > 0;
    });
    renderCourierBadge();
  }

  function loadCourierBoard(silent) {
    if (!provider.courierBoard) return Promise.resolve();
    return provider.courierBoard()
      .then(function (d) {
        courierBoard = d || { has_own_courier: false, eligible: [], waiting: [], assigned: [] };
        renderCourierBoard();
        var e = $("#crErr"); if (e) e.hidden = true;
      })
      .catch(function (err) {
        if (!silent) { var e = $("#crErr"); if (e) { e.textContent = "مش قادرين نجيب حالة المناديب: " + err.message; e.hidden = false; } }
      });
  }

  /* ---- المناديب (لوحة المنصة) ---- */
  var panelCouriers = [];

  function courierAdminCard(c) {
    var on = !!c.approved;
    var pill = on ? '<span class="cr-pill on">مفعّل</span>' : '<span class="cr-pill wait">مستني موافقة</span>';
    var acts = on
      ? '<button class="btn btn-sm btn-outline danger" type="button" data-approve="' + esc(c.id) + '" data-flag="0">إيقاف</button>'
      : '<button class="btn btn-sm btn-primary" type="button" data-approve="' + esc(c.id) + '" data-flag="1">موافقة</button>';
    return '' +
      '<li class="cr-card ' + (on ? "assigned" : "wait") + '">' +
        '<div class="cr-head">' +
          '<span class="cr-code">' + esc(c.name || "مندوب من غير اسم") + "</span>" +
          pill +
          '<span class="cr-total">شغال: ' + esc(c.active_orders || 0) + " · سلّم: " + esc(c.delivered_orders || 0) + "</span>" +
        "</div>" +
        '<div class="cr-line">' + esc(c.phone || "من غير رقم") + ' · <span dir="ltr">' + esc(c.email || "") + "</span></div>" +
        '<div class="cr-line muted">سجل ' + esc(c.created_at ? dateShort(c.created_at) : "—") + "</div>" +
        '<div class="cr-acts">' + acts + "</div>" +
      "</li>";
  }

  function renderPanelCouriers() {
    var list = $("#couriersList");
    if (!list) return;
    var rows = panelCouriers || [];
    var pending = rows.filter(function (c) { return !c.approved; }).length;
    var badge = $("#couriersBadge");
    if (badge) { badge.textContent = pending ? String(pending) : ""; badge.hidden = pending === 0; }
    list.innerHTML = rows.map(courierAdminCard).join("");
    if ($("#couriersEmpty")) $("#couriersEmpty").hidden = rows.length > 0;
  }

  function loadPanelCouriers() {
    if (!provider.panelCouriers) return Promise.resolve();
    return provider.panelCouriers().then(function (rows) {
      panelCouriers = rows || [];
      renderPanelCouriers();
      var e = $("#couriersErr"); if (e) e.hidden = true;
    }).catch(function (err) {
      var e = $("#couriersErr");
      if (e) { e.textContent = "مش قادرين نجيب المناديب: " + err.message; e.hidden = false; }
    });
  }

  /* ---- الشاشة الرئيسية والقائمة الجانبية ---- */
  function bindHome() {
    var cta = $("#homeGoOrders");
    if (cta) cta.addEventListener("click", function () {
      $$("#adminTabs .tab-btn").forEach(function (x) { x.classList.toggle("active", x.dataset.tab === "orders"); });
      showSection("orders");
      loadOrders();
    });
    var mb = $("#menuBtn"), sheet = $("#menuSheet");
    if (!mb || !sheet) return;
    function closeMenu() { sheet.hidden = true; mb.setAttribute("aria-expanded", "false"); }
    mb.addEventListener("click", function () {
      sheet.hidden = false;
      mb.setAttribute("aria-expanded", "true");
    });
    if ($("#menuClose")) $("#menuClose").addEventListener("click", closeMenu);
    sheet.addEventListener("click", function (e) { if (e.target === sheet) closeMenu(); });
    $$("#menuSheet [data-menu-tab]").forEach(function (b) {
      b.addEventListener("click", function () {
        closeMenu();
        var t = b.dataset.menuTab;
        if (t === "home") { goHome(); return; }
        var tabBtn = $('#adminTabs .tab-btn[data-tab="' + t + '"]');
        if (tabBtn) tabBtn.click();
      });
    });
    if ($("#homeBtn")) $("#homeBtn").addEventListener("click", goHome);
  }

  function goHome() {
    $$("#adminTabs .tab-btn").forEach(function (x) { x.classList.remove("active"); });
    showSection("home");
    renderDash();
  }

  /* ---- الطلب اللي جاي من الإشعار (?order=CODE): نروح عليه ونضوّيه ---- */
  var focusOrderCode = "";

  function urlOrderCode() {
    var m = /[?&]order=([^&]*)/.exec(location.search || "");
    if (!m) return "";
    var v = m[1];
    try { v = decodeURIComponent(v.replace(/\+/g, " ")); } catch (e) {}
    return String(v || "").trim();
  }

  function setOrderFilterUI(filter, range) {
    state.orderFilter = filter;
    state.orderRange = range;
    state.orderQuery = "";
    var f = $('#orderFilters [data-filter="' + filter + '"]');
    if (f) $$("#orderFilters .chip-btn").forEach(function (x) { x.classList.toggle("active", x === f); });
    var r = $('#orderRange [data-range="' + range + '"]');
    if (r) $$("#orderRange .chip-btn").forEach(function (x) { x.classList.toggle("active", x === r); });
    if ($("#orderSearch")) $("#orderSearch").value = "";
  }

  function focusOrderIfRequested() {
    if (!focusOrderCode) return;
    var code = focusOrderCode;
    var hit = (state.orders || []).filter(function (o) {
      return String(o.code || "") === code || String(o.id || "") === code;
    })[0];
    if (!hit) return;
    focusOrderCode = "";
    if (!orderMatches(hit)) {
      setOrderFilterUI("all", "all");
      renderOrders();
    }
    var card = $('#orderList .order-card[data-order="' + String(hit.id).replace(/"/g, "") + '"]');
    if (!card) return;
    if (!card.querySelector(".oc-focus-tag")) {
      card.insertAdjacentHTML("afterbegin", '<div class="oc-focus-tag">الطلب اللي فتحته من الإشعار</div>');
    }
    card.classList.add("oc-focus");
    try { card.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { card.scrollIntoView(); }
    setTimeout(function () { card.classList.add("oc-focus-soft"); }, 4000);
    try {
      if (window.history && history.replaceState) {
        var q = String(location.search || "").replace(/([?&])order=[^&]*&?/, "$1").replace(/[?&]$/, "");
        history.replaceState(null, "", location.pathname + q + (location.hash || ""));
      }
    } catch (e) {}
  }

  function renderOrders() {
    var list = state.orders.filter(orderMatches);
    $("#orderList").innerHTML = list.map(orderCard).join("");
    $("#orderListEmpty").hidden = list.length > 0;
    var all = state.orders.length;
    $("#ordersCount").textContent = list.length ? list.length + " طلب" + (list.length !== all ? " من " + all : "") : "";
    var fresh = newCount();
    var badge = $("#ordersBadge");
    badge.hidden = fresh === 0;
    badge.textContent = String(fresh);
    updateNewOrderAlert();
    renderDash();
    focusOrderIfRequested();
  }

  function loadOrders(silent) {
    return provider.listOrders().then(function (rows) {
      var before = state.knownOrders;
      var incoming = [];
      (rows || []).forEach(function (o) {
        if (!before[o.id]) incoming.push(o);
        before[o.id] = true;
      });
      state.orders = rows || [];
      if (silent && incoming.length) {
        var due = incoming.filter(schedDue);
        if (due.length) alertNewOrders(due);
      }
      renderOrders();
    }).catch(function (e) {
      if (!silent) toast("مشكلة في تحميل الطلبات: " + e.message);
    });
  }

  /* ---------------- تنبيه الطلب الجديد ---------------- */
  var audioCtx = null;
  var lastBeepAt = 0;
  function audioUnlock() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
    } catch (e) {}
  }
  /* الموبايل بيمنع الصوت لحد أول لمسة من المستخدم */
  ["pointerdown", "touchstart", "keydown"].forEach(function (ev) {
    document.addEventListener(ev, audioUnlock, { once: true, passive: true });
  });

  function beep(times) {
    try {
      audioUnlock();
      if (!audioCtx) return;
      var t0 = audioCtx.currentTime;
      var n = times || 1;
      for (var i = 0; i < n; i++) {
        var osc = audioCtx.createOscillator();
        var gain = audioCtx.createGain();
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.type = "square";
        osc.frequency.setValueAtTime(i % 2 ? 1046 : 784, t0 + i * 0.26);
        gain.gain.setValueAtTime(0.0001, t0 + i * 0.26);
        gain.gain.exponentialRampToValueAtTime(0.35, t0 + i * 0.26 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.26 + 0.22);
        osc.start(t0 + i * 0.26);
        osc.stop(t0 + i * 0.26 + 0.24);
      }
      lastBeepAt = Date.now();
    } catch (e) {}
  }

  function newCount() {
    return state.orders.filter(function (o) { return o.status === "new"; }).length;
  }

  function updateNewOrderAlert() {
    var n = newCount();
    var box = $("#newOrderAlert");
    if (box) {
      box.hidden = n === 0 || state.orderFilter === "new";
      $("#noaTitle").textContent = n === 1
        ? "فيه طلب جديد مستني موافقتك"
        : "فيه " + n + " طلبات جديدة مستنية موافقتك";
    }
    document.title = n
      ? "(" + n + ") طلب جديد - لوحة Egypt Mart"
      : "لوحة تحكم Egypt Mart";
  }

  function alertNewOrders(list) {
    var first = list[0];
    var resto = state.restos.filter(function (r) { return r.id === first.restaurantId; })[0];
    var label = "طلب جديد #" + (first.code || "") + (resto ? " من " + resto.name : "");
    toast(label);
    if (state.notifySound !== false) beep(3);
    try { if (navigator.vibrate) navigator.vibrate([180, 90, 180]); } catch (e) {}
    if (state.notifyOn && window.Notification && Notification.permission === "granted") {
      try {
        var notif = new Notification("طلب جديد على Egypt Mart", {
          body: label + " — " + money(first.total),
          tag: "af-order-" + first.id,
          requireInteraction: true
        });
        notif.onclick = function () { window.focus(); };
      } catch (e) {}
    }
    updateNewOrderAlert();
  }

  function stopPolling() {
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(function () {
      if (document.hidden && !state.notifyOn) return;
      loadOrders(true).then(function () {
        /* لو فيه طلب لسه ماتوافقش عليه، بنفضل ننبه حسب الإعدادات */
        if (newCount() > 0 && Date.now() - lastBeepAt > (state.repeatMs || 60000)) beep(2);
      });
      if ($("#courierView") && !$("#courierView").hidden) loadCourierBoard(true);
      if ($("#rxView") && !$("#rxView").hidden) loadRx(true);
    }, state.pollMs || 15000);
  }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && $("#appView") && !$("#appView").hidden) loadOrders(true);
  });

  function changeOrderStatus(id, status) {
    provider.updateOrderStatus(id, status)
      .then(function () { toast("اتحدث الطلب"); return loadOrders(false); })
      .catch(function (e) { toast("التحديث فشل: " + e.message); });
  }

  /* ---------------- العملاء ---------------- */
  function dateShort(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
    } catch (e) { return ""; }
  }

  function loadCustomers() {
    var pCust = isAdminRole() ? provider.panelCustomers() : provider.ownerCustomers();
    return pCust.then(function (d) {
      state.customers = d || {};
      renderCustomers();
    }).catch(function (e) { toast("مقدرناش نجيب العملاء: " + e.message); });
  }

  function renderCustomers() {
    var d = state.customers || {};
    $("#custTotal").textContent = (d.total || 0) + " عميل";
    $("#custToday").textContent = (d.today || 0) + " عميل";
    $("#custMonth").textContent = (d.month || 0) + " عميل";
    var list = d.list || [];
    var q = (state.custQuery || "").trim().toLowerCase();
    if (q) {
      list = list.filter(function (c) {
        return (String(c.name || "") + " " + String(c.phone || "") + " " + String(c.code || "")).toLowerCase().indexOf(q) !== -1;
      });
    }
    if ($("#custNote")) {
      $("#custNote").textContent = q
        ? ("نتيجة البحث: " + list.length + " عميل")
        : (list.length ? ("إجمالي " + list.length + " عميل مسجل") : "");
    }
    $("#custList").innerHTML = list.map(function (c) {
      return '<li><span>' + esc(c.name || "بدون اسم") + '<em>' + esc(c.phone || "") + " · " + esc(dateShort(c.created_at)) +
        '</em><em class="cust-code">كود الجهاز ' + esc(c.code || "—") + "</em></span><strong>" + (c.orders || 0) + " طلب</strong><em>" + money(c.spent || 0) + "</em>" +
        '<em class="cust-points">' + Number(c.points || 0) + " نقطة</em>" +
        '<button type="button" class="link-btn" data-move="' + esc(c.id) + '">نقل حساب</button></li>';
    }).join("");
    var pNote = $("#custPointsNote");
    if (pNote) {
      pNote.textContent = "النقاط المتاحة عند العملاء: " + Number(d.points_outstanding || 0) +
        " نقطة · اتحسبت " + Number(d.points_given || 0) + " واتستخدم " + Number(d.points_spent || 0);
    }
    $("#custEmpty").hidden = list.length > 0;
  }

  /* ---------------- حساب المطاعم (المرحلة 6) ---------------- */
  function ymd(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" + m : m) + "-" + (day < 10 ? "0" + day : day);
  }

  function commRange(period) {
    var now = new Date();
    if (period === "today") return { from: ymd(now), to: ymd(now) };
    if (period === "week") return { from: ymd(new Date(now.getTime() - 6 * 86400000)), to: ymd(now) };
    if (period === "last") {
      var first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      var last = new Date(now.getFullYear(), now.getMonth(), 0);
      return { from: ymd(first), to: ymd(last) };
    }
    if (period === "custom") {
      return { from: $("#commFrom").value || ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: $("#commTo").value || ymd(now) };
    }
    return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now) };
  }

  function loadComm() {
    var r = commRange(state.commPeriod);
    $("#commFrom").value = r.from;
    $("#commTo").value = r.to;
    var pComm = isAdminRole() ? provider.panelCommissions(r.from, r.to) : provider.ownerCommissions(r.from, r.to);
    return pComm.then(function (d) {
      state.comm = d || {};
      renderComm();
    }).catch(function (e) { toast("مقدرناش نجيب الحساب: " + e.message); });  }

  function renderComm() {
    var d = state.comm || {};
    var t = d.totals || {};
    $("#commTotal").textContent = money(t.commission || 0);
    $("#commTotalSub").textContent = (t.orders || 0) + " طلب · مبيعات " + money(t.sales || 0);
    $("#commPeriodLabel").textContent = d.from && d.to ? ("الفترة من " + d.from + " إلى " + d.to) : "";
    var rows = d.restaurants || [];
    $("#commList").innerHTML = rows.map(function (r) {
      var list = (r.list || []).map(function (o) {
        return '<li class="cm-order"><span>#' + esc(o.code || "") + "</span><span>" + esc(dateShort(o.created_at)) +
          "</span><strong>" + money(o.subtotal || 0) + "</strong><em>" + money(o.commission || 0) + "</em></li>";
      }).join("");
      return '' +
        '<li class="cm-card" data-resto="' + esc(r.id) + '">' +
          '<div class="cm-head">' +
            '<strong class="cm-name">' + esc(r.name) + "</strong>" +
            '<span class="cm-comm">' + money(r.commission || 0) + "</span>" +
          "</div>" +
          '<div class="cm-meta"><span>' + (r.orders || 0) + " طلب</span><span>مبيعات " + money(r.sales || 0) + "</span>" +
            '<span class="cm-rate">' + (r.rate || 0) + "%</span></div>" +
          '<div class="cm-rate-edit">' +
            '<label>نسبة العمولة <input type="number" min="0" max="100" step="0.5" value="' + (r.rate || 0) + '" data-rate-input></label>' +
            '<button class="btn btn-sm btn-outline" type="button" data-save-rate>حفظ</button>' +
          "</div>" +
          (list ? '<button class="link-btn cm-toggle" type="button" data-toggle-orders>اعرض الطلبات</button><ul class="cm-orders" hidden>' + list + "</ul>" : '<p class="muted small">مفيش طلبات في الفترة دي.</p>') +
        "</li>";
    }).join("");
    $("#commEmpty").hidden = rows.length > 0;
  }

  /* ---------------- السجل: كل حركة ومين عملها ---------------- */
  var KIND_LABEL = {
    order_created: "طلب جديد", order_accepted: "قبول طلب", order_rejected: "رفض طلب",
    order_canceled: "إلغاء طلب", order_on_the_way: "الطلب في الطريق", order_delivered: "تسليم طلب",
    order_status: "تغيير حالة طلب",
    dish_added: "إضافة صنف", dish_updated: "تعديل صنف", dish_deleted: "حذف صنف",
    dish_price: "تغيير سعر", dish_paused: "وقف صنف", dish_available: "تشغيل صنف",
    restaurant_added: "إضافة مطعم", restaurant_updated: "تعديل مطعم", restaurant_deleted: "حذف مطعم",
    restaurant_opened: "فتح مطعم", restaurant_closed: "قفل مطعم", restaurant_hours: "مواعيد مطعم",
    owner_linked: "ربط حساب صاحب مطعم", owner_unlinked: "فك ربط حساب", commission_rate: "تغيير عمولة",
    review_added: "تقييم جديد", review_hidden: "إخفاء تقييم", review_published: "نشر تقييم",
    customer_signup: "عميل جديد", area_open: "فتح منطقة", area_close: "قفل منطقة",
    settings_updated: "تعديل الإعدادات", signin: "دخول"
  };
  var ROLE_LABEL = { platform_admin: "صاحب المنصة", owner: "صاحب مطعم", staff: "فريق", customer: "عميل", system: "النظام" };

  function dtLabel(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" }).format(new Date(iso));
    } catch (e) { return String(iso); }
  }

  var actSeq = 0;
  function loadActivity() {
    if (!provider.panelActivity) return;
    var sel = $("#actResto");
    var curResto = sel ? sel.value : "";
    if (sel) {
      var opts = ['<option value="">كل المطاعم</option>'];
      (state.restos || []).forEach(function (r) {
        opts.push('<option value="' + esc(r.id) + '"' + (curResto === r.id ? " selected" : "") + ">" + esc(r.name) + "</option>");
      });
      sel.innerHTML = opts.join("");
      sel.value = curResto;
    }
    var ks = $("#actKind");
    if (ks && !ks.dataset.filled) {
      var ko = ['<option value="">كل الأنواع</option>'];
      Object.keys(KIND_LABEL).forEach(function (k) { ko.push('<option value="' + k + '">' + KIND_LABEL[k] + "</option>"); });
      ks.innerHTML = ko.join("");
      ks.dataset.filled = "1";
    }
    /* الفلاتر بتتقرا من الخانات نفسها في كل مرة */
    state.actRestaurant = sel ? sel.value : "";
    state.actKind = ks ? ks.value : "";
    state.actFrom = $("#actFrom") ? $("#actFrom").value : "";
    state.actTo = $("#actTo") ? $("#actTo").value : "";
    var seq = ++actSeq;
    var list = $("#actList");
    if (list) list.innerHTML = '<li class="act-item muted">بجيب السجل…</li>';
    return provider.panelActivity({
      restaurant: state.actRestaurant || null,
      kind: state.actKind || null,
      from: state.actFrom || null,
      to: state.actTo || null,
      limit: 200
    }).then(function (rows) {
      if (seq !== actSeq) return;
      state.activity = rows || [];
      renderActivity();
    }).catch(function (e) { toast("مقدرناش نجيب السجل: " + e.message); });
  }

  function renderActivity() {
    var rows = state.activity || [];
    if ($("#actCount")) $("#actCount").textContent = rows.length ? rows.length + " حركة" : "";
    if ($("#actEmpty")) $("#actEmpty").hidden = rows.length > 0;
    var list = $("#actList");
    if (!list) return;
    list.innerHTML = rows.map(function (a) {
      var kind = KIND_LABEL[a.kind] || a.kind;
      var who = ROLE_LABEL[a.actor_role] || a.actor_role || "";
      var bits = [kind];
      if (a.restaurant_name) bits.push(a.restaurant_name);
      bits.push(who + (a.actor_email ? " · " + a.actor_email : ""));
      return '<li class="act-item">' +
        '<div class="act-main">' +
          '<span class="act-sum">' + esc(a.summary || kind) + "</span>" +
          '<span class="act-meta">' + esc(bits.join(" · ")) + "</span>" +
        "</div>" +
        '<span class="act-time">' + esc(dtLabel(a.created_at)) + "</span>" +
      "</li>";
    }).join("");
  }

  /* ---------------- تفاصيل مطعم واحد ---------------- */
  function openRestoDetail(id) {
    state.restoDetailId = id;
    showSection("restoDetail");
    var r = (state.restos || []).filter(function (x) { return x.id === id; })[0];
    if ($("#rdName")) $("#rdName").textContent = r ? r.name : id;
    var body = $("#rdBody");
    if (body) body.innerHTML = '<p class="muted">بجيب التفاصيل…</p>';
    provider.panelRestaurantDetail(id).then(function (d) {
      state.restoDetail = d;
      renderRestoDetail(d);
    }).catch(function (e) { toast("مقدرناش نجيب تفاصيل المطعم: " + e.message); });
  }

  function renderRestoDetail(d) {
    var body = $("#rdBody");
    if (!body) return;
    if (!d) { body.innerHTML = '<p class="empty">مفيش بيانات.</p>'; return; }
    var r = d.resto || {}, o = d.orders || {}, c = d.commission || {}, rv = d.reviews || {}, ds = d.dishes || {}, ow = d.owner || {};
    function card(label, value, sub) {
      return '<div class="rd-card"><span class="rd-l">' + label + '</span><strong class="rd-v">' + value + "</strong>" +
        (sub ? '<span class="rd-s">' + sub + "</span>" : "") + "</div>";
    }
    var ordersList = (d.recent_orders || []).map(function (x) {
      return "<li><span>#" + esc(x.code || "") + "</span><span>" + esc(STATUS_LABEL[x.status] || x.status) +
        "</span><strong>" + money(x.total) + "</strong><em>" + esc(dtLabel(x.created_at)) + "</em></li>";
    }).join("");
    var actList = (d.recent_activity || []).map(function (a) {
      return "<li><span>" + esc(a.summary || KIND_LABEL[a.kind] || a.kind) + "</span><em>" + esc(dtLabel(a.created_at)) + "</em></li>";
    }).join("");
    body.innerHTML =
      '<div class="rd-grid">' +
        card("حالة المطعم", r.is_open ? "مفتوح" : "مقفول", esc(r.area || "")) +
        card("حساب صاحبه", ow.linked ? "مربوط" : "مش مربوط", esc(ow.email || "")) +
        card("كل الطلبات", String(o.all || 0), "النهاردة " + (o.today || 0) + " · الشهر " + (o.month || 0)) +
        card("مستنية موافقة", String(o.new || 0), "مسلّم " + (o.delivered || 0) + " · مرفوض " + (o.rejected || 0)) +
        card("المبيعات", money(o.sales_all || 0), "الشهر " + money(o.sales_month || 0)) +
        card("العمولة", money(c.all || 0), (c.rate || 0) + "% · الشهر " + money(c.month || 0)) +
        card("الأصناف", String(ds.total || 0), "متاح " + (ds.available || 0) + " · موقوف " + (ds.paused || 0)) +
        card("التقييمات", (rv.count || 0) + " تقييم", "متوسط " + (rv.avg || 0) + " من ٥" + (rv.hidden ? " · مخفي " + rv.hidden : "")) +
      "</div>" +
      (ordersList ? '<h3 class="stat-h">آخر الطلبات</h3><ul class="stat-list">' + ordersList + "</ul>" : "") +
      (actList ? '<h3 class="stat-h">آخر الحركات</h3><ul class="rd-act">' + actList + "</ul>" : "");
  }

  /* ---------------- الإعدادات ---------------- */
  function waNormalize(v) {
    var d = String(v == null ? "" : v).replace(/\D/g, "");
    if (!d) return "";
    if (d.indexOf("00") === 0) d = d.slice(2);
    if (d.charAt(0) === "0") d = "20" + d.slice(1);
    return d;
  }

  function loadSettings() {
    if (!isAdminRole()) return;
    return provider.panelSettings().then(function (d) {
      var row = Array.isArray(d) ? d[0] : d;
      state.settings = row || null;
      renderSettings();
    }).catch(function (e) { toast("مقدرناش نجيب الإعدادات: " + e.message); });
  }

  function renderSettings() {
    var s = state.settings || {};
    $("#setBrand").value = s.brand_name || "";
    $("#setTagline").value = s.brand_tagline || "";
    $("#setPhone").value = s.support_phone || "";
    $("#setWa").value = s.whatsapp_number || "";
    $("#setEmail").value = s.support_email || "";
    $("#setHours").value = s.working_hours || "";
    $("#setAddress").value = s.address || "";
    $("#setFee").value = s.default_delivery_fee != null ? s.default_delivery_fee : "";
    $("#setMin").value = s.default_min_order != null ? s.default_min_order : "";
    $("#setRate").value = s.default_commission_rate != null ? s.default_commission_rate : "";
    if ($("#setLogo")) $("#setLogo").value = s.brand_logo_url || "";
    if ($("#setColor")) $("#setColor").value = s.brand_color || "#0EA5E9";
    if ($("#setSound")) $("#setSound").checked = s.notify_sound !== false;
    if ($("#setRepeat")) $("#setRepeat").value = s.notify_repeat_seconds != null ? s.notify_repeat_seconds : 60;
    if ($("#setPoll")) $("#setPoll").value = s.poll_seconds != null ? s.poll_seconds : 15;
    applyBrand(s);
    $("#settingsUpdated").textContent = s.updated_at ? ("آخر تحديث: " + dateShort(s.updated_at)) : "";
  }

  /* ألوان ولوجو المنصة من الإعدادات */
  function applyBrand(s) {
    s = s || {};
    var color = s.brand_color || "";
    if (color && /^#[0-9a-fA-F]{6}$/.test(color)) {
      document.documentElement.style.setProperty("--brand", color);
      document.documentElement.style.setProperty("--brand-deep", color);
    }
    var logo = s.brand_logo_url || "";
    if (logo) {
      $$("img.admin-logo, img.login-logo").forEach(function (img) {
        img.src = logo;
        img.removeAttribute("srcset");
      });
    }
    if (s.notify_sound === false) state.notifySound = false;
    if (s.notify_repeat_seconds != null) state.repeatMs = Math.max(0, Number(s.notify_repeat_seconds)) * 1000;
    if (s.poll_seconds != null) state.pollMs = Math.max(5, Number(s.poll_seconds)) * 1000;
    applyOwnerNotifyPrefs();
  }

  /* ---------------- إعدادات تنبيه صاحب المطعم (على الجهاز) ---------------- */
  var OWNER_NOTIFY_KEY = "af_owner_notify_v1";
  function ownerNotifyPrefs() {
    var d = { sound: true, repeat: 30 };
    try {
      var raw = JSON.parse(localStorage.getItem(OWNER_NOTIFY_KEY) || "null");
      if (raw && typeof raw === "object") {
        if (typeof raw.sound === "boolean") d.sound = raw.sound;
        if (raw.repeat != null) d.repeat = Math.max(0, Number(raw.repeat) || 0);
      }
    } catch (e) {}
    return d;
  }
  function applyOwnerNotifyPrefs() {
    /* تطبيق الإدارة بياخد إعدادات المنصة من السيرفر، مش إعدادات الجهاز دي */
    if (window.AF_ADMIN_APP) return;
    var p = ownerNotifyPrefs();
    state.notifySound = p.sound;
    state.repeatMs = p.repeat * 1000;
    renderOwnerNotify();
  }
  function renderOwnerNotify() {
    var p = ownerNotifyPrefs();
    if (!$("#ownerNotify")) return;
    $("#onSound").checked = p.sound;
    $("#onRepeat").value = String(p.repeat);
    $("#onTest").disabled = !p.sound;
  }
  function saveOwnerNotifyPrefs(sound, repeat) {
    try { localStorage.setItem(OWNER_NOTIFY_KEY, JSON.stringify({ sound: !!sound, repeat: Number(repeat) || 0 })); } catch (e) {}
    applyOwnerNotifyPrefs();
    toast("إعدادات التنبيه اتحفظت");
  }

  /* ---------------- مناطق التوصيل المتاحة ---------------- */
  function loadAreaStatus() {
    if (!provider || !provider.panelAreaStatus) return Promise.resolve();
    return provider.panelAreaStatus().then(function (rows) {
      var map = {};
      (rows || []).forEach(function (r) { if (r && r.area_id) map[r.area_id] = !!r.active; });
      state.areaActive = map;
      renderAreaStatus();
    }).catch(function (e) { toast("مقدرناش نجيب حالة المناطق: " + e.message); });
  }

  function renderAreaStatus() {
    var box = $("#areasAvailList");
    if (!box) return;
    var map = state.areaActive || {};
    var active = 0;
    var html = "";
    (window.ALEX_AREAS || []).forEach(function (g) {
      html += '<p class="area-group-title">' + esc(g.name) + "</p>";
      html += '<div class="area-toggle-row">';
      g.areas.forEach(function (a) {
        var on = map[a.id] === true;
        if (on) active += 1;
        html += '<button type="button" class="area-toggle' + (on ? " on" : "") + '" data-area="' + esc(a.id) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
          esc(a.name) + (on ? "" : '<span class="soon">قريبًا</span>') + "</button>";
      });
      html += "</div>";
    });
    box.innerHTML = html;
    var sum = $("#areasAvailSummary");
    if (sum) {
      sum.textContent = active
        ? "متاح للعملاء دلوقتي: " + active + " منطقة."
        : "مفيش ولا منطقة متاحة — العميل مش هيقدر يختار منطقة ولا يطلب.";
    }
  }

  function toggleArea(id, btn) {
    var next = (state.areaActive || {})[id] !== true;
    if (btn) btn.disabled = true;
    provider.setAreaActive(id, next).then(function () {
      state.areaActive = state.areaActive || {};
      state.areaActive[id] = next;
      renderAreaStatus();
      toast(next ? "المنطقة بقت متاحة للعملاء" : "المنطقة اتقفلت");
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      toast("مقدرناش نحفظ: " + e.message);
    });
  }

  function saveSettings() {
    var brand = $("#setBrand").value.trim();
    if (!brand) { toast("اسم المنصة مطلوب"); $("#setBrand").focus(); return; }
    var wa = waNormalize($("#setWa").value);
    if (wa && (wa.length < 10 || wa.length > 15)) { toast("رقم الواتساب مش مظبوط"); $("#setWa").focus(); return; }
    var fee = Number($("#setFee").value || 0);
    var min = Number($("#setMin").value || 0);
    var rate = Number($("#setRate").value || 0);
    if (!(rate >= 0 && rate <= 100)) { toast("نسبة العمولة لازم تكون بين 0 و100"); return; }
    if (!(fee >= 0) || !(min >= 0)) { toast("الأرقام لازم تكون صفر أو أكتر"); return; }

    var patch = {
      brand_name: brand,
      brand_tagline: $("#setTagline").value.trim(),
      support_phone: $("#setPhone").value.trim(),
      whatsapp_number: wa,
      support_email: $("#setEmail").value.trim(),
      working_hours: $("#setHours").value.trim(),
      address: $("#setAddress").value.trim(),
      default_delivery_fee: fee,
      default_min_order: min,
      default_commission_rate: rate,
      brand_logo_url: $("#setLogo") ? $("#setLogo").value.trim() : "",
      brand_color: $("#setColor") ? $("#setColor").value : "#0EA5E9",
      notify_sound: $("#setSound") ? $("#setSound").checked : true,
      notify_repeat_seconds: $("#setRepeat") ? Number($("#setRepeat").value || 0) : 60,
      poll_seconds: $("#setPoll") ? Number($("#setPoll").value || 15) : 15
    };
    var btn = $("#settingsSave");
    btn.disabled = true;
    provider.saveSettings(patch).then(function (d) {
      btn.disabled = false;
      var row = Array.isArray(d) ? d[0] : d;
      if (row && row.brand_name) { state.settings = row; renderSettings(); }
      toast("اتحفظت الإعدادات");
    }).catch(function (e) {
      btn.disabled = false;
      toast("مقدرناش نحفظ: " + e.message);
    });
  }

  /* ---------------- الأقسام ---------------- */
  function showSection(name) {
    if ($("#homeView")) $("#homeView").hidden = name !== "home";
    if ($("#courierView")) $("#courierView").hidden = name !== "courier";
    if ($("#couriersView")) $("#couriersView").hidden = name !== "couriers";
    if ($("#accountView")) $("#accountView").hidden = name !== "account";
    if ($("#activityView")) $("#activityView").hidden = name !== "activity";
    if ($("#restoDetailView")) $("#restoDetailView").hidden = name !== "restoDetail";
    $("#ordersView").hidden = name !== "orders";
    $("#reviewsView").hidden = name !== "reviews";
    $("#statsView").hidden = name !== "stats";
    $("#customersView").hidden = name !== "customers";
    $("#commView").hidden = name !== "comm";
    $("#settingsView").hidden = name !== "settings";
    if ($("#myAccountView")) $("#myAccountView").hidden = name !== "myAccount";
    $("#adminTabs").hidden = false;
    if ($("#dashStrip")) $("#dashStrip").hidden = false;
    var sv = $("#settingsView");
    if (sv) {
      Array.prototype.forEach.call(sv.children, function (c) {
        c.hidden = !isAdminRole() && name === "settings" && c.id !== "ownerShop";
      });
    }
    if (!isAdminRole() && name === "settings" && $("#myAccountView")) $("#myAccountView").hidden = false;
    $("#restoListView").hidden = name !== "restos";
    $("#restoFormView").hidden = name !== "restoForm";
    if ($("#rxView")) $("#rxView").hidden = name !== "rx";
    $("#dishesView").hidden = name !== "dishes";
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function loadOwnerDash() {
    if (isAdminRole() || !provider.ownerCommissions) return;
    var now = new Date();
    var from = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
    var to = ymd(now);
    provider.ownerCommissions(from, to).then(function (d) {
      var t = (d && d.totals) || {};
      state.monthComm = { commission: t.commission || 0 };
      renderDash();
    }).catch(function () {});
  }

  function loadOwnerActivity() {
    var box = $("#ownerActList");
    if (!box || !provider.ownerActivity) return;
    provider.ownerActivity("", 200).then(function (rows) {
      rows = rows || [];
      box.innerHTML = rows.map(function (a) {
        return '<li class="admin-row"><div><strong>' + esc(a.summary || KIND_LABEL[a.kind] || a.kind || "") +
          '</strong><br><small class="muted">' + esc(dateShort(a.created_at)) + " · " +
          esc(KIND_LABEL[a.kind] || a.kind || "") + "</small></div></li>";
      }).join("");
      if ($("#ownerActEmpty")) $("#ownerActEmpty").hidden = rows.length > 0;
    }).catch(function (e) { toast("مقدرناش نجيب السجل: " + e.message); });
  }


  /* ---------------- الروشتات (طلبات قسم صيدليات) ---------------- */
  function rxAllowed() {
    if (isAdminRole()) return true;
    var me = state.me || {};
    if (!me.id) return false;
    return (state.restos || []).some(function (r) {
      return r.ownerId && r.ownerId === me.id && r.cuisine === "pharmacy";
    });
  }

  function applyRxTab() {
    var b = $("#tabRx");
    if (!b) return;
    b.hidden = !rxAllowed();
  }

  function rxAgo(iso) {
    if (!iso) return "";
    var t = new Date(iso).getTime();
    if (!t) return "";
    var m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return "دلوقتي";
    if (m < 60) return "من " + m + " دقيقة";
    var h = Math.round(m / 60);
    if (h < 24) return "من " + h + " ساعة";
    var d = Math.round(h / 24);
    if (d === 1) return "امبارح";
    if (d < 7) return "من " + d + " يوم";
    return dateShort(iso);
  }

  function rxCard(r) {
    var done = r.status === "handled";
    var phone = String(r.customer_phone || "");
    var wa = phone.replace(/[^0-9]/g, "");
    if (wa.charAt(0) === "0") wa = "20" + wa.slice(1);
    var who = r.customer_name || phone || "عميل";
    var img = r.image_data
      ? '<button class="rx-thumb" type="button" data-rx-photo="' + esc(r.id) + '" aria-label="صورة الروشتة"><img src="' + r.image_data + '" alt="الروشتة"></button>'
      : "";
    return '<li class="rx-item' + (done ? " done" : "") + '" data-id="' + esc(r.id) + '">' +
      '<div class="rx-top"><span class="rx-who">' + esc(who) + '</span>' +
        '<span class="rx-chip ' + (done ? "ok" : "new") + '">' + (done ? "تم الرد" : "جديد") + "</span></div>" +
      '<p class="rx-note">' + esc(r.note || "—") + "</p>" + img +
      '<div class="rx-foot"><a class="rx-phone" href="tel:' + esc(phone) + '">' + esc(phone) + "</a>" +
        '<span class="rx-time">' + esc(rxAgo(r.created_at)) + "</span></div>" +
      '<div class="rx-actions">' +
        '<a class="btn btn-sm btn-outline" href="tel:' + esc(phone) + '">اتصال</a>' +
        (wa ? '<a class="btn btn-sm btn-outline" href="https://wa.me/' + wa + '" target="_blank" rel="noopener">واتساب</a>' : "") +
        '<button class="btn btn-sm btn-primary" type="button" data-rx-done="' + esc(r.id) + '"' +
          (done ? " disabled" : "") + ">تم الرد</button>" +
      "</div></li>";
  }

  function renderRx() {
    var list = $("#rxList");
    if (!list) return;
    var rows = state.rx || [];
    list.innerHTML = rows.map(rxCard).join("");
    if ($("#rxEmpty")) $("#rxEmpty").hidden = rows.length > 0;
    if ($("#rxCount")) $("#rxCount").textContent = rows.length ? rows.length + " طلب" : "";
  }

  function loadRx(silent) {
    if (!rxAllowed()) return Promise.resolve();
    return provider.rxFeed(50).then(function (rows) {
      state.rx = rows || [];
      renderRx();
    }).catch(function (e) {
      if (!silent) toast("مشكلة في تحميل الروشتات: " + e.message);
    });
  }

  function rxMarkDone(id, btn) {
    if (btn) btn.disabled = true;
    provider.rxSetStatus(id, "handled").then(function () {
      toast("اتعلّم إنه اترد عليه");
      return loadRx(true);
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      toast("مقدرناش نحدّث الطلب: " + e.message);
    });
  }

  function rxPhotoOpen(id) {
    var r = (state.rx || []).filter(function (x) { return String(x.id) === String(id); })[0];
    var ov = $("#rxPhotoOverlay");
    if (!r || !r.image_data || !ov) return;
    $("#rxPhotoImg").src = r.image_data;
    ov.hidden = false;
  }

  function bindRx() {
    var list = $("#rxList");
    if (list && !list.dataset.bound) {
      list.dataset.bound = "1";
      list.addEventListener("click", function (e) {
        var done = e.target.closest("[data-rx-done]");
        if (done) { rxMarkDone(done.dataset.rxDone, done); return; }
        var ph = e.target.closest("[data-rx-photo]");
        if (ph) rxPhotoOpen(ph.dataset.rxPhoto);
      });
    }
    var rf = $("#rxRefresh");
    if (rf && !rf.dataset.bound) {
      rf.dataset.bound = "1";
      rf.addEventListener("click", function () { loadRx(false); });
    }
    var ov = $("#rxPhotoOverlay");
    if (ov && !ov.dataset.bound) {
      ov.dataset.bound = "1";
      ov.addEventListener("click", function () {
        ov.hidden = true;
        $("#rxPhotoImg").src = "";
      });
    }
  }


  /* ---------------- لغة المتجر: الكلمة على حسب نوع المحل ---------------- */
  var STORE_WORD = {
    restaurant: { app: "سوق مصر للمطاعم", manyDef: "المطاعم", many: "مطاعم", oneDef: "المطعم", oneNew: "مطعم جديد", oneK: "مطعمك", oneB: "بمطعم", one: "مطعم" },
    pharmacy:   { app: "سوق مصر للصيدليات", manyDef: "الصيدليات", many: "صيدليات", oneDef: "الصيدلية", oneNew: "صيدلية جديدة", oneK: "صيدليتك", oneB: "بصيدلية", one: "صيدلية" },
    other:      { app: "سوق مصر للمتاجر", manyDef: "المتاجر", many: "متاجر", oneDef: "المتجر", oneNew: "متجر جديد", oneK: "متجرك", oneB: "بمتجر", one: "متجر" }
  };

  function storeKind() {
    if (isAdminRole()) return "other";
    var me = state.me || {};
    if (!me.id) return "other";
    var mine = (state.restos || []).filter(function (r) { return r.ownerId && r.ownerId === me.id; })[0];
    var c = String((mine && mine.cuisine) || "");
    if (c === "pharmacy") return "pharmacy";
    if (!c || c === "supermarket" || c === "cleaning" || c === "detergents") return "other";
    return "restaurant";
  }

  function storeWordPairs(kind) {
    var w = STORE_WORD[kind] || STORE_WORD.other;
    return [
      ["سوق مصر للمطاعم", w.app],
      ["المطاعم", w.manyDef],
      ["مطاعم", w.many],
      ["المطعم", w.oneDef],
      ["مطعم جديد", w.oneNew],
      ["مطعمك", w.oneK],
      ["بمطعم", w.oneB],
      ["مطعم", w.one]
    ];
  }

  function relabelStore(root, kind) {
    var k = kind || storeKind();
    if (k === "restaurant") return;
    var pairs = storeWordPairs(k);
    var host = root || $("#appView");
    if (!host) return;
    var walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (n) {
      var t = n.nodeValue;
      if (!t || (t.indexOf("مطعم") === -1 && t.indexOf("مطاعم") === -1)) return;
      var out = t;
      pairs.forEach(function (p) { out = out.split(p[0]).join(p[1]); });
      if (out !== t) n.nodeValue = out;
    });
    if (!root && document.title.indexOf("مطعم") > -1) {
      var d = document.title;
      pairs.forEach(function (p) { d = d.split(p[0]).join(p[1]); });
      document.title = d;
    }
  }

  var relabelTimer = null;
  function watchStoreWords() {
    var host = $("#appView");
    if (!host || host.dataset.watchW) return;
    host.dataset.watchW = "1";
    var obs = new MutationObserver(function () {
      if (relabelTimer) return;
      relabelTimer = setTimeout(function () { relabelTimer = null; relabelStore(); }, 120);
    });
    obs.observe(host, { childList: true, subtree: true, characterData: true });
  }

  /* ---------------- الأحداث ---------------- */
  function bindTabs() {
    var nav = $("#adminTabs");
    if (!nav || nav.dataset.bound) return;
    nav.dataset.bound = "1";
    nav.addEventListener("click", function (e) {
      var b = e.target.closest("[data-tab]");
      if (!b) return;
      $$("#adminTabs .tab-btn").forEach(function (x) { x.classList.toggle("active", x === b); });
      var t = b.dataset.tab;
      if (t === "orders") { showSection("orders"); loadOrders(); }
      else if (t === "rx") { showSection("rx"); bindRx(); loadRx(false); }
      else if (t === "courier") {
        if (state.courierOn !== true) { toast("خدمة طلب المندوب متوقفة دلوقتي"); return; }
        showSection("courier"); loadCourierBoard();
      }
      else if (t === "couriers") { showSection("couriers"); loadPanelCouriers(); }
      else if (t === "account") { showSection("account"); renderAccount(); }
      else if (t === "stats") { showSection("stats"); loadStats(); }
      else if (t === "customers") { showSection("customers"); loadCustomers(); }
      else if (t === "menu") {
        var mid = myRestaurantId() || (state.restos[0] && state.restos[0].id) || "";
        if (mid) openDishes(mid); else toast("الحساب ده مش مربوط بمطعم لسه");
      }
      else if (t === "reviews") { showSection("reviews"); loadReviews(); }
      else if (t === "activity") { showSection("activity"); if (isAdminRole()) loadActivity(); else loadOwnerActivity(); }
      else if (t === "comm") { showSection("comm"); loadComm(); }
      else if (t === "settings") { showSection("settings"); renderOwnerShop(); }    });
  }

  function wireRest() {
    if ($("#loginSwitch")) $("#loginSwitch").addEventListener("click", function () {
      state.signupMode = !state.signupMode;
      $("#loginBtn").textContent = state.signupMode ? "اعمل الحساب" : "دخول";
      $("#loginSwitch").textContent = state.signupMode ? "عندي حساب بالفعل" : "أول مرة؟ اعمل حساب جديد";
      $("#loginPass").setAttribute("autocomplete", state.signupMode ? "new-password" : "current-password");
      showError($("#loginErr"), "");
    });

    $("#loginForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("#loginBtn");
      var email = $("#loginEmail").value.trim();
      var pass = $("#loginPass").value;
      btn.disabled = true;
      showError($("#loginErr"), "");
      /* وضع «حساب جديد»: الربط بالمطعم بيحصل بالسيرفر على الإيميل */
      var flow = state.signupMode ? provider.signUp(email, pass) : provider.signIn(email, pass);
      flow
        .then(function () {
          btn.disabled = false;
          openApp();
        })
        .catch(function (err) {
          btn.disabled = false;
          var msg = String((err && err.message) || "الدخول فشل");
          if (/Invalid login|invalid_grant|credentials|Invalid email or password/i.test(msg)) msg = "الإيميل أو الباسورد غلط.";
          else if (/already|registered/i.test(msg)) msg = "الإيميل ده معمول بيه حساب قبل كده. سجّل دخول عادي.";
          showError($("#loginErr"), msg);
        });
    });

    $("#logoutBtn").addEventListener("click", function () {
      provider.signOut().then(function () {
        $("#appView").hidden = true;
        $("#loginView").hidden = false;
        $("#loginPass").value = "";
        state.restos = []; state.dishes = []; state.restoId = null;
      });
    });

    $("#tabOrders").addEventListener("click", function () {
      $("#tabOrders").classList.add("active");
      $("#tabSettings").classList.remove("active");
      $("#tabComm").classList.remove("active");
      $("#tabCustomers").classList.remove("active");
      $("#tabRestos").classList.remove("active");
      $("#tabReviews").classList.remove("active");
      $("#tabStats").classList.remove("active");
      showSection("orders");
      loadOrders(false);
    });
    if ($("#tabMenu")) $("#tabMenu").addEventListener("click", function () {
      var mid = myRestaurantId();
      if (!mid) { toast("الحساب ده مش مربوط بمطعم لسه — كلم صاحب المنصة يربطه."); return; }
      $$(".admin-tabs .tab-btn").forEach(function (b) { b.classList.toggle("active", b.id === "tabMenu"); });
      openDishes(mid);
    });
    if ($("#tabAccount")) $("#tabAccount").addEventListener("click", function () {
      $$(".admin-tabs .tab-btn").forEach(function (b) { b.classList.toggle("active", b.id === "tabAccount"); });
      var em = $("#myAccEmail");
      if (em) em.textContent = (state.me && state.me.email) || "—";
      var err = $("#passErr"); if (err) err.textContent = "";
      var ok = $("#passOk"); if (ok) ok.hidden = true;
      showSection("myAccount");
    });
    if ($("#passForm")) $("#passForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var errEl = $("#passErr"), okEl = $("#passOk");
      if (errEl) errEl.textContent = "";
      if (okEl) okEl.hidden = true;
      var oldPass = $("#passOld").value, np = $("#passNew").value, np2 = $("#passNew2").value;
      function fail(msg) { if (errEl) errEl.textContent = msg; }
      if (!oldPass) return fail("اكتب كلمة السر الحالية");
      if (np.length < 6) return fail("كلمة السر الجديدة لازم 6 حروف أو أرقام على الأقل");
      if (np !== np2) return fail("كلمة السر الجديدة مش زي التأكيد");
      if (np === oldPass) return fail("اختار كلمة سر جديدة مختلفة عن القديمة");
      if (!provider.changePassword) return fail("تغيير كلمة السر مش متاح في الوضع ده");
      var btn = $("#passSave");
      btn.disabled = true;
      provider.changePassword(oldPass, np).then(function () {
        $("#passForm").reset();
        if (okEl) okEl.hidden = false;
        toast("اتغيرت كلمة السر");
      }).catch(function (er) {
        var m = String((er && er.message) || "");
        if (/invalid|credentials|grant/i.test(m)) fail("كلمة السر الحالية غلط");
        else if (/weak|least|length|password/i.test(m)) fail("كلمة السر الجديدة ضعيفة — 6 حروف أو أرقام على الأقل");
        else fail("مقدرناش نغيّر كلمة السر — جرب تاني");
      }).then(function () { btn.disabled = false; });
    });
    $("#tabRestos").addEventListener("click", function () {
      $("#tabRestos").classList.add("active");
      $("#tabSettings").classList.remove("active");
      $("#tabComm").classList.remove("active");
      $("#tabCustomers").classList.remove("active");
      $("#tabOrders").classList.remove("active");
      $("#tabReviews").classList.remove("active");
      $("#tabStats").classList.remove("active");
      showSection("restos");
    });
    $("#tabReviews").addEventListener("click", function () {
      $("#tabReviews").classList.add("active");
      $("#tabSettings").classList.remove("active");
      $("#tabComm").classList.remove("active");
      $("#tabCustomers").classList.remove("active");
      $("#tabOrders").classList.remove("active");
      $("#tabRestos").classList.remove("active");
      $("#tabStats").classList.remove("active");
      showSection("reviews");
      loadReviews();
    });
    $("#tabStats").addEventListener("click", function () {
      $("#tabStats").classList.add("active");
      $("#tabSettings").classList.remove("active");
      $("#tabComm").classList.remove("active");
      $("#tabCustomers").classList.remove("active");
      $("#tabOrders").classList.remove("active");
      $("#tabRestos").classList.remove("active");
      $("#tabReviews").classList.remove("active");
      showSection("stats");
      loadStats();
    });
    $("#statsRefresh").addEventListener("click", function () { loadStats(); toast("اتحدثت"); });
    $("#statsPeriods").addEventListener("click", function (e) {
      var b = e.target.closest("[data-period]");
      if (!b) return;
      state.statsPeriod = b.dataset.period;
      $$("#statsPeriods .chip-btn").forEach(function (x) { x.classList.toggle("active", x === b); });
      $("#statsRange").hidden = state.statsPeriod !== "custom";
      loadStats();
    });
    $("#statsApply").addEventListener("click", function () { loadStats(); });
    if ($("#statsPrint")) $("#statsPrint").addEventListener("click", function () { openStatsPrint(); });
    if ($("#revRestoFilter")) $("#revRestoFilter").addEventListener("change", function () {
      state.revFilter = this.value;
      renderReviews();
    });
    if ($("#custSearch")) $("#custSearch").addEventListener("input", function () {
      state.custQuery = this.value;
      renderCustomers();
    });
    $("#tabCustomers").addEventListener("click", function () {
      $("#tabCustomers").classList.add("active");
      $("#tabSettings").classList.remove("active");
      $("#tabComm").classList.remove("active");
      $("#tabOrders").classList.remove("active");
      $("#tabRestos").classList.remove("active");
      $("#tabReviews").classList.remove("active");
      $("#tabStats").classList.remove("active");
      showSection("customers");
      loadCustomers();
    });
    $("#customersRefresh").addEventListener("click", function () { loadCustomers(); toast("اتحدثت"); });
    var custSearch = $("#custSearch");
    if (custSearch) custSearch.addEventListener("input", function () {
      state.custQuery = custSearch.value || "";
      renderCustomers();
    });
    var custList = $("#custList");
    if (custList) custList.addEventListener("click", function (e) {
      var b = e.target.closest("[data-move]");
      if (!b) return;
      var code = (($("#moveCode") || {}).value || "").trim().toUpperCase();
      if (!code) { toast("اكتب كود الجهاز الجديد الأول"); return; }
      if (!window.confirm("أنقل طلبات ونقاط العميل ده على الجهاز " + code + "؟")) return;
      var mv = isAdminRole() ? provider.panelCustomerMove : provider.ownerCustomerMove;
      mv(b.getAttribute("data-move"), code).then(function (r) {
        toast("اتنقلت " + (r.orders || 0) + " طلب و" + (r.points_rows || 0) + " حركة نقاط على الجهاز " + (r.to_code || code));
        loadCustomers();
      }).catch(function (err) {
        var m = String((err && err.message) || "");
        toast(m.indexOf("DEVICE_NOT_FOUND") > -1 ? "مفيش جهاز بالكود ده"
          : m.indexOf("SAME_DEVICE") > -1 ? "ده نفس الجهاز"
          : m.indexOf("CUSTOMER_NOT_FOUND") > -1 ? "العميل ده مش من عملاء المطعم"
          : "مقدرناش ننقل الحساب: " + m);
      });
    });
    $("#tabComm").addEventListener("click", function () {
      $("#tabComm").classList.add("active");
      $("#tabSettings").classList.remove("active");
      $("#tabOrders").classList.remove("active");
      $("#tabRestos").classList.remove("active");
      $("#tabReviews").classList.remove("active");
      $("#tabStats").classList.remove("active");
      $("#tabCustomers").classList.remove("active");
      showSection("comm");
      loadComm();
    });
    $("#tabSettings").addEventListener("click", function () {
      $("#tabSettings").classList.add("active");
      $("#tabOrders").classList.remove("active");
      $("#tabRestos").classList.remove("active");
      $("#tabReviews").classList.remove("active");
      $("#tabStats").classList.remove("active");
      $("#tabCustomers").classList.remove("active");
      $("#tabComm").classList.remove("active");
      showSection("settings");
      loadSettings();
      loadAreaStatus();
    });
    $("#settingsRefresh").addEventListener("click", function () { loadSettings(); loadAreaStatus(); toast("اتحدثت"); });
    $("#areasAvailList").addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest(".area-toggle") : null;
      if (!btn) return;
      toggleArea(btn.getAttribute("data-area"), btn);
    });
    $("#settingsForm").addEventListener("submit", function (e) {
      e.preventDefault();
      saveSettings();
    });
    if ($("#onSound")) $("#onSound").addEventListener("change", function () {
      saveOwnerNotifyPrefs(this.checked, $("#onRepeat").value);
    });
    if ($("#onRepeat")) $("#onRepeat").addEventListener("change", function () {
      saveOwnerNotifyPrefs($("#onSound").checked, this.value);
    });
    if ($("#onTest")) $("#onTest").addEventListener("click", function () { beep(2); });

    var osSave = $("#osSave");
    if (osSave) osSave.addEventListener("click", function () { saveOwnerShop(); });
    $("#commRefresh").addEventListener("click", function () { loadComm(); toast("اتحدثت"); });
    $("#commPeriods").addEventListener("click", function (e) {
      var b = e.target.closest("[data-period]");
      if (!b) return;
      state.commPeriod = b.dataset.period;
      $$("#commPeriods .chip-btn").forEach(function (x) { x.classList.toggle("active", x === b); });
      $("#commRange").hidden = state.commPeriod !== "custom";
      loadComm();
    });
    $("#commApply").addEventListener("click", function () { loadComm(); });
    if ($("#ownerActRefresh")) $("#ownerActRefresh").addEventListener("click", function () { loadOwnerActivity(); toast("اتحدث"); });
    if ($("#actRefresh")) $("#actRefresh").addEventListener("click", function () { loadActivity(); toast("اتحدث"); });
    if ($("#actApply")) $("#actApply").addEventListener("click", function () { loadActivity(); });
    if ($("#actResto")) $("#actResto").addEventListener("change", function () { loadActivity(); });
    if ($("#actKind")) $("#actKind").addEventListener("change", function () { loadActivity(); });
    if ($("#actFrom")) $("#actFrom").addEventListener("change", function () { loadActivity(); });
    if ($("#actTo")) $("#actTo").addEventListener("change", function () { loadActivity(); });
    if ($("#rdBack")) $("#rdBack").addEventListener("click", function () { showSection("restos"); });
    if ($("#rdRefresh")) $("#rdRefresh").addEventListener("click", function () { if (state.restoDetailId) openRestoDetail(state.restoDetailId); });
    $("#commList").addEventListener("click", function (e) {
      var tgl = e.target.closest("[data-toggle-orders]");
      if (tgl) {
        var ul = tgl.parentNode.querySelector(".cm-orders");
        if (ul) { ul.hidden = !ul.hidden; tgl.textContent = ul.hidden ? "اعرض الطلبات" : "اخفي الطلبات"; }
        return;
      }
      var save = e.target.closest("[data-save-rate]");
      if (save) {
        var card = save.closest("[data-resto]");
        var inp = card.querySelector("[data-rate-input]");
        provider.setCommissionRate(card.dataset.resto, inp.value).then(function () {
          toast("اتحفظت النسبة"); loadComm();
        }).catch(function (err) { toast("مقدرناش نحفظ: " + err.message); });
      }
    });
    $("#reviewsRefresh").addEventListener("click", function () { loadReviews(); toast("اتحدثت"); });
    $("#reviewList").addEventListener("click", function (e) {
      var b = e.target.closest("[data-rstatus]");
      if (!b) return;
      provider.setReviewStatus(b.dataset.rid, b.dataset.rstatus).then(function () {
        toast("اتحفظ"); loadReviews();
      }).catch(function (err) { toast("مقدرناش نحفظ: " + err.message); });
    });
    $("#ordersRefresh").addEventListener("click", function () { loadOrders(false); toast("اتحدثت"); });
    $("#orderFilters").addEventListener("click", function (e) {
      var b = e.target.closest("[data-filter]");
      if (!b) return;
      state.orderFilter = b.dataset.filter;
      $$("#orderFilters .chip-btn").forEach(function (x) { x.classList.toggle("active", x === b); });
      renderOrders();
    });
    if ($("#orderRange")) $("#orderRange").addEventListener("click", function (e) {
      var b = e.target.closest("[data-range]");
      if (!b) return;
      state.orderRange = b.dataset.range;
      $$("#orderRange .chip-btn").forEach(function (x) { x.classList.toggle("active", x === b); });
      renderOrders();
    });
    if ($("#orderSearch")) $("#orderSearch").addEventListener("input", function () {
      state.orderQuery = this.value;
      renderOrders();
    });
    if ($("#psPrint")) $("#psPrint").addEventListener("click", function () { window.print(); });
    if ($("#psClose")) $("#psClose").addEventListener("click", function () { $("#printSheet").hidden = true; });

    $("#orderList").addEventListener("click", function (e) {
      var pr = e.target.closest("[data-print]");
      if (pr) {
        var li0 = pr.closest("[data-order]");
        var ord0 = li0 && state.orders.filter(function (x) { return x.id === li0.dataset.order; })[0];
        if (ord0) openPrintSheet(ord0);
        return;
      }
      var b = e.target.closest("[data-ostatus]");
      if (!b) return;
      var li = b.closest("[data-order]");
      if (!li) return;
      var status = b.dataset.ostatus;
      if (status === "rejected" && !window.confirm("ترفض الطلب ده؟")) return;
      b.disabled = true;
      changeOrderStatus(li.dataset.order, status);
    });
    $("#notifyBtn").addEventListener("click", function () {
      if (!window.Notification) { toast("المتصفح ده مش بيدعم التنبيهات"); return; }
      Notification.requestPermission().then(function (perm) {
        state.notifyOn = perm === "granted";
        $("#notifyBtn").textContent = state.notifyOn ? "التنبيهات شغالة" : "التنبيهات مرفوضة";
        beep();
      });
    });

    /* ---- حساب صاحب المطعم بالإيميل ---- */
    function refreshOwnerCard(id) {
      var r = state.restos.filter(function (x) { return x.id === id; })[0];
      if (r) renderOwnerCard(r);
      if (provider.listRestaurants) {
        provider.listRestaurants().then(function (rows) {
          var fresh = (rows || []).filter(function (x) { return x.id === id; })[0];
          if (fresh && r) {
            r.ownerId = fresh.ownerId;
            r.ownerEmail = fresh.ownerEmail;
            renderOwnerCard(r);
          }
        }).catch(function () {});
      }
    }

    $("#ownerEmailSave").addEventListener("click", function () {
      var id = $("#rId").value;
      if (!id) { toast("احفظ المطعم الأول"); return; }
      var email = ($("#ownerEmail").value || "").trim();
      if (!email) { toast("اكتب إيميل صاحب المطعم"); return; }
      var b = this;
      b.disabled = true;
      provider.setOwnerEmail(id, email).then(function (res) {
        b.disabled = false;
        toast(res && res.linked ? "الإيميل اتحفظ والحساب اتربط" : "الإيميل اتحفظ — هيتربط أول ما الحساب يتعمل");
        refreshOwnerCard(id);
      }).catch(function (err) {
        b.disabled = false;
        var m = String((err && err.message) || "");
        toast(m.indexOf("EMAIL_USED") > -1 ? "الإيميل ده مستخدم في مطعم تاني" : m.indexOf("EMAIL_INVALID") > -1 ? "الإيميل مش صح" : "مقدرناش نحفظ: " + m);
      });
    });

    $("#ownerCreateBtn").addEventListener("click", function () {
      var id = $("#rId").value;
      if (!id) { toast("احفظ المطعم الأول"); return; }
      var email = ($("#ownerEmail").value || "").trim();
      var pass = ($("#ownerPass").value || "").trim();
      if (!email) { toast("اكتب إيميل صاحب المطعم الأول"); return; }
      if (pass.length < 6) { toast("الباسورد ٦ حروف على الأقل"); return; }
      var b = this;
      b.disabled = true;
      provider.createOwner(id, email, pass).then(function (res) {
        b.disabled = false;
        $("#ownerPass").value = "";
        toast(res && res.existing ? "الحساب كان موجود واتربط بالمطعم" : "الحساب اتعمل واتربط — سلّمه الإيميل والباسورد");
        refreshOwnerCard(id);
      }).catch(function (err) {
        b.disabled = false;
        var m = String((err && err.message) || "");
        toast(m.indexOf("EMAIL_USED") > -1 ? "الإيميل ده مستخدم في مطعم تاني" : m.indexOf("PASSWORD_SHORT") > -1 ? "الباسورد ٦ حروف على الأقل" : "مقدرناش نعمل الحساب: " + m);
      });
    });

    $("#ownerUnlinkBtn").addEventListener("click", function () {
      var id = $("#rId").value;
      if (!id) return;
      if (!window.confirm("تفك ربط صاحب المطعم؟ حسابه هيفضل موجود بس مش هيشوف طلبات.")) return;
      var b = this;
      b.disabled = true;
      provider.ownerUnlink(id).then(function () {
        b.disabled = false;
        $("#ownerEmail").value = "";
        var r = state.restos.filter(function (x) { return x.id === id; })[0];
        if (r) { r.ownerId = ""; r.ownerEmail = ""; }
        renderOwnerCard(r);
        toast("اتفك الربط");
      }).catch(function (err) {
        b.disabled = false;
        toast("مقدرناش: " + err.message);
      });
    });
    if ($("#olaShow")) $("#olaShow").addEventListener("click", function () {
      markLinkedSeen(freshLinked().map(function (r) { return r.id; }));
      renderOwnerLinkedAlert();
      $("#tabRestos").click();
    });
    if ($("#tabRestos")) $("#tabRestos").addEventListener("click", function () {
      markLinkedSeen(freshLinked().map(function (r) { return r.id; }));
      renderOwnerLinkedAlert();
    });

    $("#noaShow").addEventListener("click", function () {
      var chip = $('#orderFilters [data-filter="new"]');
      if (chip) chip.click();
    });

    $("#newRestoBtn").addEventListener("click", function () { openRestoForm(null); });
    $("#restoFormBack").addEventListener("click", function () { showSection("restos"); });
    $("#areaList").addEventListener("change", function (e) {
      var row = e.target.closest(".area-item");
      if (row && e.target.type === "checkbox") row.classList.toggle("on", e.target.checked);
      updateAreaCount();
    });
    $("#areaSearch").addEventListener("input", function () {
      var q = this.value.trim();
      $$("#areaList .area-item").forEach(function (row) {
        row.classList.toggle("hide", q ? row.getAttribute("data-name").indexOf(q) === -1 : false);
      });
      $$("#areaList .area-group-title").forEach(function (t) { t.classList.remove("hide"); });
    });
    $("#areaAll").addEventListener("click", function () {
      $$("#areaList .area-item").forEach(function (row) {
        if (row.classList.contains("hide")) return;
        var cb = row.querySelector("input[type=checkbox]");
        cb.checked = true;
        row.classList.add("on");
      });
      updateAreaCount();
    });
    $("#areaNone").addEventListener("click", function () {
      $$("#areaList .area-item").forEach(function (row) {
        row.querySelector("input[type=checkbox]").checked = false;
        row.classList.remove("on");
      });
      updateAreaCount();
    });
    $("#restoCancelBtn").addEventListener("click", function () { showSection("restos"); });
    $("#dishesBack").addEventListener("click", function () { showSection("restos"); });

    $("#restoList").addEventListener("click", function (e) {
      var li = e.target.closest("[data-resto]");
      if (!li) return;
      var id = li.dataset.resto;
      var resto = state.restos.filter(function (r) { return r.id === id; })[0];
      var act = e.target.closest("[data-act]");
      var action = act ? act.dataset.act : "edit";
      if (action === "dishes") { openDishes(id); return; }
      if (action === "detail") { openRestoDetail(id); return; }
      if (action === "edit") { openRestoForm(resto); return; }
      if (action === "delete") {
        if (!window.confirm("حذف " + resto.name + " وكل أصنافه؟")) return;
        provider.deleteRestaurant(id).then(function () { toast("اتحذف المطعم"); loadAll(); })
          .catch(function (err) { toast("الحذف فشل: " + err.message); });
      }
      if (action === "newowner") {
        act.disabled = true;
        act.textContent = "بنعمل الحساب…";
        provider.ownerCreateAuto(id)
          .then(function (res) {
            act.disabled = false;
            act.textContent = "إنشاء حساب المالك";
            showCreds(res && res.email, res && res.password, "حساب مالك " + ((resto && resto.name) || ""));
            toast("الحساب اتعمل واتربط بالمطعم");
            return loadAll();
          })
          .catch(function (err) {
            act.disabled = false;
            act.textContent = "إنشاء حساب المالك";
            var m = String((err && err.message) || "");
            if (m.indexOf("OWNER_ALREADY_LINKED") > -1) m = "المطعم ده ليه حساب مالك بالفعل";
            toast("مقدرناش نعمل الحساب: " + m);
          });
      }
      if (action === "pass") {
        if (!resto || !resto.ownerId) return;
        if (!window.confirm("نعمل كلمة سر جديدة لحساب " + resto.name + "؟ كلمة السر القديمة هتبطل تشتغل.")) return;
        act.disabled = true;
        provider.ownerResetPassword(id)
          .then(function (res) {
            act.disabled = false;
            showCreds((res && res.email) || resto.ownerEmail, (res && res.password) || "", "كلمة سر جديدة لـ " + resto.name);
            toast("اتعملت كلمة سر جديدة");
          })
          .catch(function (err) { act.disabled = false; toast("مقدرناش: " + err.message); });
      }
    });

    $("#restoForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var r = collectResto();
      if (!validateResto(r)) return;
      var btn = $("#restoSaveBtn");
      btn.disabled = true;
      provider.saveRestaurant(r)
        .then(function () { btn.disabled = false; toast("اتحفظ المطعم"); return loadAll(); })
        .then(function () { showSection("restos"); })
        .catch(function (err) { btn.disabled = false; showError($("#restoErr"), "الحفظ فشل: " + err.message); });
    });

    $("#newDishBtn").addEventListener("click", function () { openDishForm(null); });
    $("#dishClose").addEventListener("click", function () { $("#dishBackdrop").hidden = true; });
    $("#dishCancelBtn").addEventListener("click", function () { $("#dishBackdrop").hidden = true; });
    $("#dishBackdrop").addEventListener("click", function (e) {
      if (e.target === $("#dishBackdrop")) $("#dishBackdrop").hidden = true;
    });

    if ($("#dishCatFilter")) $("#dishCatFilter").addEventListener("change", function () {
      state.dishCat = this.value;
      renderDishes();
    });

    $("#dishList").addEventListener("click", function (e) {
      var li = e.target.closest("[data-dish]");
      if (!li) return;
      var id = li.dataset.dish;
      var dish = state.dishes.filter(function (d) { return d.id === id; })[0];
      var act = e.target.closest("[data-act]");
      var action = act ? act.dataset.act : "edit";
      if (action === "edit") { openDishForm(dish); return; }
      if (action === "toggle") {
        if (!dish) return;
        var copy = {};
        for (var k in dish) copy[k] = dish[k];
        copy.isAvailable = dish.isAvailable === false;
        act.disabled = true;
        provider.saveDish(copy).then(function () {
          toast(copy.isAvailable ? "الصنف رجع متاح" : "الصنف اتوقف مؤقتًا");
          return loadAll();
        }).catch(function (err) {
          act.disabled = false;
          toast("مقدرناش نحفظ: " + err.message);
        });
        return;
      }
      if (action === "delete") {
        if (!window.confirm("حذف صنف " + dish.name + "؟")) return;
        provider.deleteDish(id).then(function () { toast("اتحذف الصنف"); loadAll(); })
          .catch(function (err) { toast("الحذف فشل: " + err.message); });
      }
    });

    $("#dOptAddGroup").addEventListener("click", function () {
      state.dishOptions = state.dishOptions || [];
      state.dishOptions.push({ id: optId("g"), name: "", type: "single", choices: [{ id: optId("c"), name: "", price: 0 }] });
      renderDishOptions();
    });
    $("#dOptGroups").addEventListener("input", function (e) {
      var t = e.target;
      var d = t.dataset || {};
      if (d.gname != null) { state.dishOptions[+d.gname].name = t.value; }
      else if (d.gtype != null) { state.dishOptions[+d.gtype].type = t.value === "multi" ? "multi" : "single"; }
      else if (d.cname != null) { var a = d.cname.split("."); state.dishOptions[+a[0]].choices[+a[1]].name = t.value; }
      else if (d.cprice != null) { var b = d.cprice.split("."); state.dishOptions[+b[0]].choices[+b[1]].price = Number(t.value || 0); }
    });
    $("#dOptGroups").addEventListener("click", function (e) {
      var btn = e.target.closest("button");
      if (!btn) return;
      var d = btn.dataset || {};
      if (d.gdel != null) {
        state.dishOptions.splice(+d.gdel, 1);
        renderDishOptions();
      } else if (d.cdel != null) {
        var a = d.cdel.split(".");
        state.dishOptions[+a[0]].choices.splice(+a[1], 1);
        renderDishOptions();
      } else if (d.cadd != null) {
        var gi = +d.cadd;
        state.dishOptions[gi].choices = state.dishOptions[gi].choices || [];
        state.dishOptions[gi].choices.push({ id: optId("c"), name: "", price: 0 });
        renderDishOptions();
      }
    });
    $("#dishForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("#dName").value.trim();
      var price = Number($("#dPrice").value);
      var ok = true;
      $$("#dishForm .field").forEach(function (f) { f.classList.remove("invalid"); });
      $$("#dishForm .err").forEach(function (er) { er.textContent = ""; });
      if (name.length < 2) {
        var f1 = $("#dName").closest(".field"); f1.classList.add("invalid");
        $('[data-err="dName"]', f1).textContent = "اكتب اسم الصنف"; ok = false;
      }
      if (!(price > 0)) {
        var f2 = $("#dPrice").closest(".field"); f2.classList.add("invalid");
        $('[data-err="dPrice"]', f2).textContent = "السعر لازم يكون أكبر من صفر"; ok = false;
      }
      if (!ok) {
        var firstBad = $("#dishForm .field.invalid");
        if (firstBad && firstBad.scrollIntoView) firstBad.scrollIntoView({ block: "center" });
        showError($("#dishErr"), "مش هينفع نحفظ قبل ما تصلّح الحقول اللي فوق.");
        return;
      }
      if (!state.restoId) {
        showError($("#dishErr"), "الحفظ فشل: مش عارفين المطعم بتاعك. اقفل الصفحة وافتحها تاني وسجّل دخول.");
        return;
      }

      var dish = {
        id: $("#dId").value || "",
        restaurantId: state.restoId,
        name: name,
        cat: $("#dCat").value.trim() || "منيو",
        price: price,
        desc: $("#dDesc").value.trim(),
        img: $("#dImg").value.trim(),
        sortOrder: Number($("#dSort").value || 0),
        isAvailable: $("#dAvail").value === "1",
        options: (state.dishOptions || []).map(function (g) {
          return {
            id: g.id || optId("g"),
            name: String(g.name || "").trim(),
            type: g.type === "multi" ? "multi" : "single",
            choices: (g.choices || []).filter(function (c) { return String(c.name || "").trim(); }).map(function (c) {
              return { id: c.id || optId("c"), name: String(c.name).trim(), price: Number(c.price || 0) };
            })
          };
        }).filter(function (g) { return g.name && g.choices.length; })
      };
      var btn = $("#dishSaveBtn");
      btn.disabled = true;
      btn.textContent = "بيتحفظ...";
      showError($("#dishErr"), "");
      var savedId = dish.id;
      provider.saveDish(dish)
        .then(function (saved) {
          btn.disabled = false;
          btn.textContent = "حفظ الصنف";
          savedId = (saved && saved.id) || savedId;
          state.flashDish = savedId || "";
          $("#dishBackdrop").hidden = true;
          toast("تم حفظ الصنف بنجاح", 3000);
          if (typeof showSection === "function") {
            try {
              $$("#adminTabs .tab-btn").forEach(function (x) { x.classList.toggle("active", x.dataset.tab === "menu"); });
              showSection("dishes");
            } catch (e) {}
          }
          return loadAll().then(function () { focusSavedDish(savedId); });
        })
        .catch(function (err) {
          btn.disabled = false;
          btn.textContent = "حفظ الصنف";
          var m = String((err && err.message) || "").trim();
          showError($("#dishErr"), "الحفظ فشل: " + (m || "حاول تاني، ولو كرر معاك اقفل الصفحة وافتحها."));
          var sheet = document.querySelector("#dishBackdrop .sheet");
          if (sheet) sheet.scrollTop = 0;
          if ($("#dishErr").scrollIntoView) $("#dishErr").scrollIntoView({ block: "center" });
        });
    });

    // بعد الحفظ: نروح للمنيو ونورّي الصنف اللي اتحفظ
    function focusSavedDish(id) {
      var card = id ? document.querySelector('#dishList [data-dish="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]') : null;
      if (!card) return;
      card.classList.add("dish-saved");
      try { card.scrollIntoView({ block: "center", behavior: "smooth" }); }
      catch (e) { card.scrollIntoView(); }
      setTimeout(function () { card.classList.remove("dish-saved"); }, 4000);
    }

    // رفع الصور (لو المزوّد بيدعمها)
    function wireUpload(inputSel, targetSel, stateSel) {
      $(inputSel).addEventListener("change", function () {
        var file = this.files && this.files[0];
        if (!file) return;
        $(stateSel).textContent = "بيرفع...";
        provider.uploadImage(file)
          .then(function (url) { $(targetSel).value = url; $(stateSel).textContent = "تم الرفع"; })
          .catch(function (err) { $(stateSel).textContent = err.message; });
      });
    }
    // أزرار شاشة طلب مندوب
    ["#crEligible", "#crWaiting"].forEach(function (sel) {
      var box = $(sel);
      if (!box) return;
      box.addEventListener("click", function (e) {
        var b = e.target.closest("[data-cr]");
        if (!b) return;
        var kind = b.getAttribute("data-cr");
        var id = b.getAttribute("data-id");
        b.disabled = true;
        var p = kind === "request" ? provider.requestCourier(id) : provider.cancelCourierRequest(id);
        p.then(function () {
          toast(kind === "request" ? "طلبنا مندوب، مستني حد يقبل" : "ألغينا طلب المندوب");
          return loadCourierBoard();
        }).catch(function (err) {
          b.disabled = false;
          var e2 = $("#crErr");
          if (e2) { e2.textContent = err.message === "ALREADY_ASSIGNED" ? "الطلب ده بقى مع مندوب خلاص" : err.message; e2.hidden = false; }
        });
      });
    });
    if ($("#courierRefresh")) $("#courierRefresh").addEventListener("click", function () { loadCourierBoard(); });
    if ($("#couriersRefresh")) $("#couriersRefresh").addEventListener("click", function () { loadPanelCouriers(); });
    if ($("#courierFlag")) $("#courierFlag").addEventListener("change", function () {
      var cb = this;
      var want = !!cb.checked;
      cb.disabled = true;
      provider.setFlag("courier_enabled", want).then(function (res) {
        cb.disabled = false;
        state.courierOn = !!(res && res.enabled);
        applyCourierFlag();
        toast(state.courierOn ? "طلب المندوب اتفعّل" : "طلب المندوب اتقفل");
      }).catch(function (err) {
        cb.disabled = false;
        cb.checked = !want;
        toast("مقدرناش نحفظ: " + err.message);
      });
    });
    if ($("#couriersList")) $("#couriersList").addEventListener("click", function (e) {
      var b = e.target.closest("[data-approve]");
      if (!b) return;
      var on = b.getAttribute("data-flag") === "1";
      var id = b.getAttribute("data-approve");
      b.disabled = true;
      provider.panelCourierApprove(id, on).then(function () {
        toast(on ? "المندوب اتفعّل" : "المندوب اتوقف");
        return loadPanelCouriers();
      }).catch(function (err) {
        b.disabled = false;
        toast("مقدرناش نحفظ: " + err.message);
      });
    });
    if ($("#ownCourierChk")) $("#ownCourierChk").addEventListener("change", function () {
      var chk = this;
      var rid = myRestaurantId() || state.restoId;
      if (!rid) { chk.checked = !chk.checked; return; }
      var val = chk.checked;
      provider.setOwnCourier(rid, val).then(function () {
        courierBoard.has_own_courier = val;
        toast(val ? "تمام، هتدير التوصيل بمناديبك" : "رجعنا شاشة طلب المندوب");
        return loadCourierBoard();
      }).catch(function (err) {
        chk.checked = !val;
        toast("مش قادرين نحفظ الاختيار: " + err.message);
      });
    });

    wireUpload("#rCoverFile", "#rCover", "#rCoverState");
    wireUpload("#dImgFile", "#dImg", "#dImgState");
  }

  function wire() {
    bindTabs();
    relabelStore($("#loginView"), "other");
    try { bindCreds(); } catch (e) { if (window.console) console.warn("creds:", e && e.message); }
    try { bindAccount(); } catch (e) { if (window.console) console.warn("account:", e && e.message); }
    try { bindHome(); } catch (e) { if (window.console) console.warn("home:", e && e.message); }
    try { wireRest(); } catch (e) { if (window.console) console.warn("wire partial:", e && e.message); }
  }

  /* ---------------- تشغيل ---------------- */
  function start() {
    wire();
    if (providerError) {
      $("#loginBtn").disabled = true;
      $("#loginMode").textContent = providerError;
      return;
    }
    bootLogin();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
