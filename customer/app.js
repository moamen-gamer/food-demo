/* ==========================================================================
   Egypt Mart — منطق الموقع (منصة مطاعم)
   كل البيانات في restaurants.js. السلة والطلبات بتتحفظ في localStorage.
   السلة بتشتغل مع مطعم واحد في المرة: { restaurantId, items: { dishId: qty } }
   ========================================================================== */
(function () {
  "use strict";

  var C = window.SITE_CONFIG;
  var RESTO = window.RESTAURANTS || [];
  var CUISINES = window.CUISINES || [{ id: "all", name: "الكل" }];

  var VIEWS = ["welcome", "home", "restaurant", "category", "cart", "checkout", "orders", "support", "donate", "account"];
  var STORE = { cart: "af_cart_v2", customer: "af_customer_v1", orders: "af_orders_v2", area: "af_area_v1", favs: "af_favs_v1" };

  /* ---------------- أدوات مساعدة ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function money(n) { return Number(n).toLocaleString("en-US") + " ج.م"; }

  /* ---------------- مواعيد العمل ---------------- */
  function toMin(hhmm) {
    var p = String(hhmm || "").split(":");
    var h = parseInt(p[0], 10), m = parseInt(p[1], 10);
    if (isNaN(h)) return null;
    return h * 60 + (isNaN(m) ? 0 : m);
  }

  function fmtTime(hhmm) {
    var t = toMin(hhmm);
    if (t == null) return "";
    var h = Math.floor(t / 60), m = t % 60;
    var ampm = h < 12 ? "ص" : "م";
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + (m ? ":" + (m < 10 ? "0" + m : m) : "") + " " + ampm;
  }

  // الساعة والأيام بتوقيت القاهرة مهما كان توقيت الجهاز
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

  function closedNote(r) {
    if (!r) return "";
    if (r.isOpen === false) return "المطعم مقفول مؤقتًا";
    var om = toMin(r.openTime), cm = toMin(r.closeTime);
    if (om == null || cm == null) return "المطعم مقفول دلوقتي";
    var now = cairoNow();
    var startDay = now.day;
    if (cm <= om && now.minutes < cm) startDay = (now.day + 6) % 7;
    if ((r.closedDays || []).indexOf(startDay) !== -1) return "المطعم في أجازة النهاردة";
    if (cm > om && now.minutes < om) return "يفتح الساعة " + fmtTime(r.openTime);
    return "يفتح بكرة الساعة " + fmtTime(r.openTime);
  }

  /* ---------------- منطقة التوصيل ---------------- */
  function areaFeeFor(r) {
    var a = state.area;
    if (!r || !a) return Number(r && r.deliveryFee || 0);
    var fees = r.areaFees || {};
    if (fees[a.id] != null && fees[a.id] !== "") return Number(fees[a.id]);
    return Number(r.deliveryFee || 0);
  }

  // null = المطعم مش محدد مناطق (يعني بيوصّل لكل حتة)
  function deliversTo(r) {
    if (!r) return true;
    var list = r.areas || [];
    if (!list.length) return true;
    if (!state.area) return true;
    return list.indexOf(state.area.id) !== -1;
  }

  function areaLabel() {
    return state.area ? state.area.name : "";
  }

  // سطر صغير تحت اختيار المنطقة: بيقول للعميل إيه المتاح دلوقتي
  function renderAreaNotice() {
    var el = $("#areaNotice");
    if (!el) return;
    var active = (window.areaActiveCount ? window.areaActiveCount() : 0);
    var total = (window.ALEX_AREA_FLAT || []).length;
    if (!active || active >= total) { el.hidden = true; return; }
    var names = (window.ALEX_AREA_FLAT || []).filter(function (a) {
      return window.isAreaActive && window.isAreaActive(a.id);
    }).map(function (a) { return a.name; });
    el.textContent = names.length === 1
      ? "بنوصّل دلوقتي في " + names[0] + " بس — باقي المناطق قريبًا."
      : "بنوصّل دلوقتي في: " + names.join("، ") + " — باقي المناطق قريبًا.";
    el.hidden = false;
  }

  function renderAreaSelect() {
    var sel = $("#areaSelect");
    if (!sel || !window.ALEX_AREAS) return;
    var cur = state.area ? state.area.id : "";
    // لو فيه منطقة متاحة واحدة بس، مش بنعرض «كل المناطق» — بنعرض اسمها على طول
    var onlyActive = (window.areaActiveCount ? window.areaActiveCount() : 0) === 1;
    var html = onlyActive ? "" : '<option value="">كل المناطق</option>';
    window.ALEX_AREAS.forEach(function (g) {
      html += '<optgroup label="' + g.name + '">';
      g.areas.forEach(function (a) {
        var on = window.isAreaActive ? window.isAreaActive(a.id) : true;
        html += '<option value="' + a.id + '"' + (a.id === cur ? " selected" : "") +
          (on ? "" : " disabled") + ">" + a.name + (on ? "" : " — قريبًا") + "</option>";
      });
      html += "</optgroup>";
    });
    sel.innerHTML = html;
  }

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* التخزين مقفول */ }
  }

  // تطبيع النص العربي عشان البحث يشتغل مهما اتكتبت الهمزات والتاء المربوطة
  function norm(text) {
    return String(text || "")
      .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function restaurantById(id) {
    for (var i = 0; i < RESTO.length; i++) if (RESTO[i].id === id) return RESTO[i];
    return null;
  }

  // بيرجّع { resto, dish } لأي صنف في أي مطعم
  function findDish(dishId) {
    for (var i = 0; i < RESTO.length; i++) {
      var r = RESTO[i];
      for (var j = 0; j < r.dishes.length; j++) {
        if (r.dishes[j].id === dishId) return { resto: r, dish: r.dishes[j] };
      }
    }
    return null;
  }

  function isPlaceholderNumber(number) {
    return /^2010000000/.test(String(number || "").replace(/[^\d]/g, ""));
  }

  /* ---------------- الحالة ---------------- */
  var savedCart = read(STORE.cart, null);
  var state = {
    cart: (savedCart && savedCart.items) ? savedCart : { restaurantId: null, items: {} },
    customer: read(STORE.customer, {}),
    area: read(STORE.area, null),          // { id, name } المنطقة اللي بيوصّل لها
    orders: read(STORE.orders, []),
    favs: (function () { var f = read(STORE.favs, []); return Array.isArray(f) ? f : []; })(),
    cuisine: "all",
    query: "",
    sheet: null,          // { resto, dish }
    sheetQty: 1,
    pendingAdd: null,     // { dishId, qty } لما السلة فيها مطعم تاني
    openResto: null       // id المطعم اللي صفحته مفتوحة
  };

  function cartResto() {
    return state.cart.restaurantId ? restaurantById(state.cart.restaurantId) : null;
  }

  function cartLines() {
    var r = cartResto();
    if (!r) return [];
    return Object.keys(state.cart.items)
      .filter(function (id) { return state.cart.items[id] > 0; })
      .map(function (key) {
        var m = (state.cart.meta && state.cart.meta[key]) || { dishId: key, opts: [], note: "" };
        var dish = null;
        for (var i = 0; i < r.dishes.length; i++) if (r.dishes[i].id === m.dishId) dish = r.dishes[i];
        if (!dish) return null;
        var qty = state.cart.items[key];
        var opts = m.opts || [];
        var extra = opts.reduce(function (s, o) { return s + Number(o.price || 0); }, 0);
        var unit = Number(dish.price) + extra;
        return {
          key: key, id: m.dishId, name: dish.name, price: unit, img: dish.img, qty: qty,
          opts: opts, optText: opts.map(function (o) { return o.name; }).join("، "),
          note: m.note || "", line: unit * qty
        };
      })
      .filter(Boolean);
  }

  function cartCount() {
    return cartLines().reduce(function (s, l) { return s + l.qty; }, 0);
  }

  function totals() {
    var r = cartResto();
    var subtotal = cartLines().reduce(function (s, l) { return s + l.line; }, 0);
    if (!r || subtotal === 0) return { subtotal: 0, delivery: 0, total: 0, fee: 0, freeOver: 0, minOrder: 0 };
    var freeOver = Number(r.freeDeliveryOver || 0);
    var baseFee = areaFeeFor(r);
    var delivery = (freeOver && subtotal >= freeOver) ? 0 : baseFee;
    return {
      subtotal: subtotal, delivery: delivery,
      total: subtotal + delivery,
      fee: baseFee, freeOver: freeOver, minOrder: Number(r.minOrder || 0)
    };
  }

  function saveCart() { write(STORE.cart, state.cart); }

  /* ---------------- تنبيه صغير ---------------- */
  var toastTimer = null;
  function hideToast() {
    clearTimeout(toastTimer);
    var el = $("#toast");
    if (el) el.classList.remove("show");
  }
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 1900);
  }

  /* ---------------- التنقل ---------------- */
  function parseHash() {
    var raw = (location.hash || "").replace(/^#/, "");
    if (!raw) return { view: "home", param: null };
    var parts = raw.split("/");
    var view = parts[0];
    if (VIEWS.indexOf(view) === -1) return { view: "home", param: null };
    return { view: view, param: parts[1] || null };
  }

  function go(view, param) {
    if (view === "category" && parseHash().view !== "category") {
      state.catSort = "near"; state.catQuery = "";
      var cs = $("#catSearch"); if (cs) cs.value = "";
      $$("#catChips .cat-chip").forEach(function (c) {
        var on = c.dataset.sort === "near";
        c.classList.toggle("on", on);
        c.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
    /* فتح «طلباتي» أو الجرس = الطلبات اتشافِت */
    if (view === "orders") markOrdersSeen();
    var target = "#" + view + (param ? "/" + param : "");
    if (location.hash === target) render();
    else location.hash = target;
  }

  function render() {
    var route = parseHash();
    if (route.view === "restaurant" && !restaurantById(route.param)) {
      location.hash = "#home";
      return;
    }
    VIEWS.forEach(function (v) {
      var sec = $("#view-" + v);
      if (sec) sec.hidden = v !== route.view;
    });

    var bar = document.querySelector(".tabbar");
    if (bar) bar.hidden = route.view === "welcome";
    /* على شاشة الترحيب مفيش ترحيب باسم حد: بنسيب اللوجو بس */
    var greet = $("#greetBtn");
    if (greet) greet.hidden = route.view === "welcome";
    var topbar = document.querySelector(".topbar");
    if (topbar) topbar.classList.toggle("is-welcome", route.view === "welcome");
    var tabFor = (route.view === "checkout") ? "cart"
      : (route.view === "restaurant" || route.view === "category" || route.view === "donate") ? "home"
      : route.view;
    $$(".tab").forEach(function (t) {
      if (t.dataset.tab === tabFor) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    });

    if (route.view === "home") renderHome();
    if (route.view === "restaurant") renderRestaurant(route.param);
    if (route.view === "category") renderCategory(route.param);
    if (route.view === "cart") renderCart();
    if (route.view === "checkout") renderCheckout();
    if (route.view === "orders") renderOrders();
    if (route.view === "donate") renderDonate();
    if (route.view === "account") renderAccount();

    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------------- صفحة قسم ---------------- */
  function categoryById(id) {
    var c = CUISINES.filter(function (x) { return x.id === id; })[0];
    if (c) return c;
    if (id === "offers") return { id: "offers", name: "عروض" };
    return null;
  }

  function categoryStores(id) {
    if (id === "all") return RESTO.slice();
    if (id === "offers") return RESTO.filter(function (r) { return Number(r.freeDeliveryOver || 0) > 0; });
    return RESTO.filter(function (r) { return r.cuisine === id; });
  }

  function catEsc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function catSortList(list, sort) {
    var out = list.slice();
    if (sort === "rating") {
      out.sort(function (a, b) { return (Number(b.rating) || 0) - (Number(a.rating) || 0); });
    } else if (sort === "free") {
      out = out.filter(function (r) { return Number(r.freeDeliveryOver || 0) > 0; });
    } else {
      out.sort(function (a, b) { return deliveryMinutes(a) - deliveryMinutes(b); });
    }
    return out;
  }

  function catFilterList(list, q) {
    var nq = norm(q);
    if (!nq) return list;
    return list.filter(function (r) {
      var hay = norm(r.name + " " + r.cuisineLabel + " " + r.area);
      if (hay.indexOf(nq) > -1) return true;
      return dishMatches(r, nq).length > 0;
    });
  }

  var IMG3D = {
    "burger-smouha-brownie":1,
    "burger-smouha-chicken":1,
    "burger-smouha-classic":1,
    "burger-smouha-double":1,
    "burger-smouha-fries":1,
    "burger-smouha-shake":1,
    "grill-anfoushi-basbousa":1,
    "grill-anfoushi-chicken":1,
    "grill-anfoushi-kebab":1,
    "grill-anfoushi-kofta":1,
    "grill-anfoushi-mixed":1,
    "grill-anfoushi-rice":1,
    "grill-anfoushi-riyash":1,
    "grill-anfoushi-salad":1,
    "koshari-tahrir-basbousa":1,
    "koshari-tahrir-koshari-big":1,
    "koshari-tahrir-koshari-med":1,
    "koshari-tahrir-mango":1,
    "koshari-tahrir-pasta":1,
    "koshari-tahrir-salad":1,
    "koshari-tahrir-tagen":1,
    "pizza-stanley-bbq":1,
    "pizza-stanley-caesar":1,
    "pizza-stanley-margherita":1,
    "pizza-stanley-mix":1,
    "pizza-stanley-orange":1,
    "pizza-stanley-veggie":1,
    "pizza-stanley-wedges":1
  };

  /* ===== صورة المتجر =====
     قاعدة صارمة: المتجر ميعرضش غير صورة من أصنافه هو، ومن نفس قسمه.
     صور الـ3D متسمّاة باسم المطعم اللي اتعملت له (burger-smouha-…)، فبنعرف
     من اسم الصنف هو تابع لأنہي قسم. لو المتجر اتغيّر اسمه أو قسمه (زي محل
     خضار ورث أصناف بيتزا) بنرفض صورة الصنف وننزل لرسمة القسم، ولو مفيش
     رسمة قسم بنستخدم غلاف المتجر نفسه. كده مستحيل متجر يورّث صورة مطعم تاني. */
  var IMG3D_FAMILY = {
    "burger-smouha": "burger",
    "grill-anfoushi": "grill",
    "koshari-tahrir": "egyptian",
    "pizza-stanley": "pizza"
  };
  /* القسم المسموح له يعرض صور أصناف من عيلة معيّنة */
  var FAMILY_OK = {
    egyptian: ["egyptian"],
    grill: ["grill"],
    butcher: ["grill"],
    burger: ["burger"],
    pizza: ["pizza"],
    breakfast: []
  };

  function dish3dFamily(dishId) {
    for (var fam in IMG3D_FAMILY) {
      if (Object.prototype.hasOwnProperty.call(IMG3D_FAMILY, fam) && dishId.indexOf(fam + "-") === 0) return IMG3D_FAMILY[fam];
    }
    return "";
  }

  function storeArt3d(r) {
    if (!r) return "";
    var ok = FAMILY_OK[r.cuisine] || [];
    var dishes = r.dishes || [];
    for (var i = 0; i < dishes.length; i++) {
      var d = dishes[i];
      if (!IMG3D[d.id]) continue;
      var fam = dish3dFamily(d.id);
      if (!fam || ok.indexOf(fam) < 0) continue;   /* صورة من قسم تاني — مرفوضة */
      return "assets/img3d/" + d.id + ".webp?v=2";
    }
    return "";
  }

  /* رسمة قسم المتجر (شفافة) — خضار لمحل خضار، لحمة للجزارة، شاورما للساندويتش */
  function categoryArt3d(r) {
    var c = (r && r.cuisine) || "";
    return CAT_ART[c] ? "assets/cat3d/" + c + ".webp?v=2" : "";
  }

  function storeArtIsFlat(r) {
    return !storeArt3d(r) && !categoryArt3d(r);
  }

  function storeArt(r) {
    return storeArt3d(r) || categoryArt3d(r) || (r && r.cover) || CAT_ART.all;
  }

  function storeCard(r) {
    var open = isOpenNow(r);
    var ok = deliversTo(r);
    var fee = areaFeeFor(r);
    var fav = isFav(r.id);
    var facts = [r.deliveryTime, (fee === 0 ? "توصيل مجاني" : "توصيل " + money(fee))];
    if (Number(r.minOrder || 0) > 0) facts.push("أقل " + money(r.minOrder));
    return '' +
      '<article class="store-card' + (open ? "" : " is-closed") + (ok ? "" : " no-area") + '" data-resto="' + r.id + '">' +
        '<div class="store-cover' + (storeArtIsFlat(r) ? " is-photo" : "") + '">' +
          '<img src="' + storeArt(r) + '" alt="' + catEsc(r.name) + '" loading="lazy" width="600" height="340">' +
          '<span class="store-rating">' + Number(r.rating).toFixed(1) + '<b>★</b></span>' +
          '<button class="store-fav' + (fav ? " on" : "") + '" type="button" data-fav="' + r.id + '" aria-pressed="' + (fav ? "true" : "false") +
            '" aria-label="' + (fav ? "شيل من المفضلة" : "ضيف للمفضلة") + '">' + favSvg(fav) + "</button>" +
          (open ? "" : '<span class="store-closed">مقفول دلوقتي</span>') +
        "</div>" +
        '<div class="store-body">' +
          '<div class="store-head">' +
            '<h3 class="store-name">' + catEsc(r.name) + "</h3>" +
            (r.tag ? '<span class="store-tag">' + catEsc(r.tag) + "</span>" : "") +
          "</div>" +
          '<p class="store-meta">' + catEsc(r.cuisineLabel) + " · " + catEsc(r.area) + "</p>" +
          '<p class="store-facts">' + facts.join('<i>·</i>') + "</p>" +
          (ok ? "" : '<p class="store-note">مش بيوصّل للمنطقة اللي مختارة دلوقتي</p>') +
        "</div>" +
      "</article>";
  }

  /* ---------------- صفحة التبرع (قيد التجهيز) ---------------- */
  function renderDonate() {
    var badge = $("#donStatus");
    if (badge) badge.textContent = "قيد التجهيز";
    renderGreeting();
  }

  function renderCategory(id) {
    var cat = categoryById(id);
    if (!cat) { location.hash = "#home"; return; }
    var isOffers = id === "offers";
    var title = id === "all" ? "مطاعم" : cat.name;
    $("#catPageTitle").textContent = title;
    var art = $("#catHeroArt");
    if (art) art.src = CAT_ART[id] || CAT_ART.all;

    var base = categoryStores(id);
    var controls = $("#catControls");
    var listEl = $("#catPageList");
    var emptyEl = $("#catPageEmpty");
    var skel = $("#catSkel");

    if (!base.length) {
      if (controls) controls.hidden = true;
      if (listEl) listEl.innerHTML = "";
      if (skel) skel.hidden = true;
      $("#catPageCount").textContent = isOffers ? "مفيش عروض متاحة دلوقتي" : "لسه مفيش متاجر في القسم ده";
      var eArt = $("#catEmptyArt");
      if (eArt) eArt.src = CAT_ART[id] || CAT_ART.all;
      var eTxt = $("#catPageEmptyText");
      if (eTxt) {
        eTxt.textContent = isOffers
          ? "مفيش عروض دلوقتي — بنجهزلك عروض جديدة قريبًا."
          : "لسه مفيش متاجر في قسم «" + title + "» — بنجهزوهم وهتلاقيهم هنا قريبًا.";
      }
      var allBtn = $("#catPageAll");
      if (allBtn) allBtn.hidden = id === "all";
      if (emptyEl) emptyEl.hidden = false;
      renderGreeting();
      return;
    }

    if (controls) controls.hidden = false;
    var q = state.catQuery || "";
    var shown = catSortList(catFilterList(base, q), state.catSort || "near");

    $("#catPageCount").textContent = isOffers
      ? (base.length === 1 ? "عرض واحد متاح دلوقتي" : base.length + " عروض متاحة دلوقتي")
      : (base.length === 1 ? "متجر واحد متاح دلوقتي" : base.length + " متاجر متاحة دلوقتي");

    if (listEl) listEl.innerHTML = shown.map(storeCard).join("");
    if (skel) skel.hidden = true;

    var none = !shown.length;
    if (emptyEl) emptyEl.hidden = !none;
    if (none) {
      var t2 = $("#catPageEmptyText");
      if (t2) t2.textContent = "مفيش متاجر تطابق البحث ده جوه القسم — جرّب كلمة تانية.";
      var b2 = $("#catPageAll");
      if (b2) b2.hidden = true;
      var eArt2 = $("#catEmptyArt");
      if (eArt2) eArt2.src = CAT_ART[id] || CAT_ART.all;
    }
    renderGreeting();
  }

  /* ---------------- الرئيسية: المطاعم ---------------- */
  function renderChips() {
    renderCatGrid();
  }

  function dishMatches(resto, q) {
    var hits = [];
    resto.dishes.forEach(function (d) {
      if (norm(d.name + " " + d.desc + " " + d.cat).indexOf(q) > -1) hits.push(d);
    });
    return hits;
  }

  /* ---------------- المفضلة ---------------- */
  function favSvg(on) {
    return '<svg viewBox="0 0 24 24" width="17" height="17" fill="' + (on ? "currentColor" : "none") +
      '" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 20s-7-4.35-7-9.2A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.8C19 15.65 12 20 12 20Z"/></svg>';
  }
  function isFav(id) { return (state.favs || []).indexOf(id) > -1; }
  function saveFavs() { write(STORE.favs, state.favs || []); }
  function setFavs(list) {
    var clean = [];
    (list || []).forEach(function (id) { if (id && clean.indexOf(id) < 0) clean.push(id); });
    state.favs = clean;
    saveFavs();
    renderHome();
    renderRestoFav();
  }
  function toggleFav(id) {
    if (!restaurantById(id)) return;
    var on = !isFav(id);
    state.favs = (state.favs || []).filter(function (x) { return x !== id; });
    if (on) state.favs.push(id);
    saveFavs();
    renderHome();
    renderRestoFav();
    toast(on ? "اتضاف للمفضلة" : "اتشال من المفضلة");
    if (window.AFCustomer && window.AFCustomer.favChanged) window.AFCustomer.favChanged(id, on, state.favs.slice());
  }
  // مزامنة المفضلة مع حساب العميل لو داخل بحساب (بتضيف المحفوظ على الجهاز للحساب)
  var favsSyncedFor = "";
  function syncFavs() {
    var tok = (window.AFCustomer && window.AFCustomer.token) ? window.AFCustomer.token() : "";
    if (!tok || tok === favsSyncedFor) return;
    window.AFCustomer.rpc("customer_favorites_merge", { p_token: tok, p_ids: state.favs || [] })
      .then(function (d) { favsSyncedFor = tok; if (d && d.favorites) setFavs(d.favorites); })
      .catch(function () {});
  }
  function renderRestoFav() {
    var btn = $("#restoFav");
    if (!btn) return;
    var on = state.openResto ? isFav(state.openResto) : false;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.className = "resto-fav" + (on ? " on" : "");
    btn.innerHTML = favSvg(on) + "<span>" + (on ? "في المفضلة" : "ضيف للمفضلة") + "</span>";
  }

  function filteredRestaurants() {
    var q = norm(state.query);
    var out = [];
    RESTO.forEach(function (r) {
      if (state.cuisine === "favs") {
        if (!isFav(r.id)) return;
      } else if (state.cuisine === "offers") {
        if (!(r.freeDeliveryOver > 0)) return;
      } else if (state.cuisine !== "all" && r.cuisine !== state.cuisine) return;
      if (!q) { out.push({ resto: r, dishes: [] }); return; }
      var selfMatch = norm(r.name + " " + r.cuisineLabel + " " + r.area).indexOf(q) > -1;
      var hits = dishMatches(r, q);
      if (selfMatch || hits.length) out.push({ resto: r, dishes: hits.slice(0, 3) });
    });
    return out;
  }

  function restoCard(entry) {
    var r = entry.resto;
    var ok = deliversTo(r);
    var fee = areaFeeFor(r);
    var chips = entry.dishes.map(function (d) {
      return '<button class="dish-hit" data-open-dish="' + d.id + '">' + d.name + " · " + money(d.price) + "</button>";
    }).join("");
    return '' +
      '<article class="resto-card' + (ok ? "" : " no-area") + '" data-resto="' + r.id + '">' +
        '<div class="resto-cover' + (storeArtIsFlat(r) ? " is-photo" : "") + '">' +
          '<img src="' + storeArt(r) + '" alt="' + r.name + '" loading="lazy" width="800" height="420">' +
          '<span class="resto-rating">' + Number(r.rating).toFixed(1) + " ★" + (r.reviewCount ? ' <span class="rating-count">(' + r.reviewCount + ')</span>' : '') + "</span>" +
          '<button class="fav-btn' + (isFav(r.id) ? " on" : "") + '" type="button" data-fav="' + r.id +
            '" aria-pressed="' + (isFav(r.id) ? "true" : "false") +
            '" aria-label="' + (isFav(r.id) ? "شيل من المفضلة" : "ضيف للمفضلة") + '">' + favSvg(isFav(r.id)) + "</button>" +
        "</div>" +
        '<div class="resto-body">' +
          '<div class="resto-card-head">' +
            '<h3 class="resto-name">' + r.name + "</h3>" +
            (r.tag ? '<span class="store-tag">' + catEsc(r.tag) + "</span>" : "") +
          "</div>" +
          '<p class="resto-cuisine">' + r.cuisineLabel + " · " + r.area + "</p>" +
          '<p class="store-facts resto-facts">' + [
            r.deliveryTime,
            (fee === 0 ? "توصيل مجاني" : "توصيل " + money(fee))
          ].concat(Number(r.minOrder || 0) > 0 ? ["أقل " + money(r.minOrder)] : []).join("<i>·</i>") + "</p>" +
          (isOpenNow(r) ? "" : '<p class="closed-miss">' + closedNote(r) + "</p>") +
          (ok ? "" : '<p class="area-miss">مش بيوصّل لمنطقة ' + areaLabel() + "</p>") +
          (chips ? '<div class="dish-hits">' + chips + "</div>" : "") +
        "</div>" +
      "</article>";
  }

  /* ---------------- الرئيسية الجديدة: تحية + بانرات + أقسام + شرائط ---------------- */
  var CAT_ICONS = {
    all: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v7a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V3"/><path d="M8 12v9"/><path d="M17 3c-1.6 1-2.4 2.6-2.4 4.4 0 1.6.8 2.6 2.4 3.1V21"/></svg>',
    egyptian: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16a8 8 0 0 1-8 8 8 8 0 0 1-8-8Z"/><path d="M9 7c0-1.2 1-1.6 1-2.8M13 7c0-1.2 1-1.6 1-2.8"/></svg>',
    sandwich: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12 12 4l9 8"/><path d="M5 12v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/><path d="M8 15h8"/></svg>',
    grill: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c2.4 2.4 4 4.6 4 7a4 4 0 0 1-8 0c0-1 .3-1.9.9-2.8"/><path d="M5 21c1.8-2.6 4-3.9 7-3.9s5.2 1.3 7 3.9"/></svg>',
    pizza: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4c4 0 7.2 2.4 8 4L12 20 4 8c.8-1.6 4-4 8-4Z"/><circle cx="10" cy="10" r="1"/><circle cx="14" cy="12" r="1"/></svg>',
    burger: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a8 8 0 0 1 16 0Z"/><path d="M4 13h16M4 17h16"/><path d="M5 20h14"/></svg>',
    breakfast: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="6"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19"/></svg>',
    offers: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12.5 12.5 20 4 11.5V4h7.5L20 12.5Z"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>',
    veg: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20c0-8.2 6-14.2 16-15 .8 9.8-5.2 15.8-13 15.8"/><path d="M4 20c2.8-3 6-5.1 9.4-6.2"/></svg>',
    supermarket: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.5h17l-1.7 8a2.6 2.6 0 0 1-2.5 2H7.7a2.6 2.6 0 0 1-2.5-2l-1.7-8Z"/><path d="M8.4 9.5 10.8 4M15.6 9.5 13.2 4"/><path d="M9.6 13.4v2.6M14.4 13.4v2.6"/></svg>'
  };

  // بيحوّل "٢٥–٣٥ دقيقة" لرقم دقايق نقدر نرتّب بيه
  function deliveryMinutes(r) {
    var t = String(r.deliveryTime || "").replace(/[\u0660-\u0669]/g, function (d) {
      return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
    });
    var m = t.match(/\d+/);
    return m ? parseInt(m[0], 10) : 999;
  }

  function renderGreeting() {
    // لو فيه حساب مسجل، الاسم والرقم في الهيدر من الحساب مش من البروفايل القديم
    var acc = (window.CUSTOMER_UI && window.CUSTOMER_UI.account) ? window.CUSTOMER_UI.account() : null;
    var c = acc ? { name: acc.name } : { name: (state.customer || {}).name };
    var full = String(c.name || "").trim();
    var first = full ? full.split(/\s+/)[0] : "";
    var nameEl = $("#greetName"), phoneEl = $("#greetPhone"), hiEl = $(".greet-hi");
    if (first) {
      /* مسجّل باسمه: «أهلا بيك مؤمن» بدل «أهلا بيك / سجّل رقمك وعنوانك» */
      if (hiEl) hiEl.textContent = "أهلا بيك";
      if (nameEl) nameEl.textContent = first;
      /* مفيش رقم موبايل في الهيدر */
      if (phoneEl) { phoneEl.textContent = "حسابك على الجهاز ده"; phoneEl.hidden = false; }
    } else {
      if (hiEl) hiEl.textContent = "أهلا";
      if (nameEl) nameEl.textContent = "بيك";
      if (phoneEl) { phoneEl.textContent = "سجّل رقمك وعنوانك"; phoneEl.hidden = false; }
    }
  }

  var CAT_ART = {
    all: "assets/cat/all.webp",
    veg: "assets/cat/veg.webp",
    supermarket: "assets/cat/supermarket.webp",
    sandwich: "assets/cat/sandwich.webp",
    grill: "assets/cat/grill.webp",
    pizza: "assets/cat/pizza.webp",
    burger: "assets/cat/burger.webp",
    pharmacy: "assets/cat/pharmacy.webp",
    cleaning: "assets/cat/cleaning.webp",
    herbs: "assets/cat/herbs.webp",
    butcher: "assets/cat/butcher.webp",
    bakery: "data:image/webp;base64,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",
    donate: "data:image/webp;base64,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",
    offers: "assets/cat/offers.webp"
  };

  function catCardHtml(attr, art, label, on) {
    return '<button class="cat-tile-card' + (on ? " on" : "") + '" role="tab" aria-selected="' + (on ? "true" : "false") + '" ' + attr + '>' +
      '<span class="cat-art"><img src="' + art + '" alt="" width="256" height="256" loading="lazy" decoding="async"></span>' +
      '<span class="cat-label">' + label + '</span></button>';
  }

  function renderCatGrid() {
    var grid = $("#catGrid");
    if (!grid) return;
    var html = CUISINES.map(function (c) {
      var on = c.id === state.cuisine;
      return catCardHtml('data-cuisine="' + c.id + '"', CAT_ART[c.id] || CAT_ART.all, c.id === "all" ? "مطاعم" : c.name, on);
    });
    html.push(catCardHtml('data-offers="1"', CAT_ART.offers, "عروض", state.cuisine === "offers"));
    html.push(catCardHtml('data-donate="1"', CAT_ART.donate, "تبرع", false));
    grid.innerHTML = html.join("");
  }

  var bannerTimer = null;
  var bannerIdx = 0;

  /* صورة السلايد: صنف المتجر نفسه أو رسمة قسمه — ومش غلاف مسطح */
  function slideArt(r) {
    return storeArtIsFlat(r) ? "" : storeArt(r);
  }

  function bannerSlides() {
    var list = RESTO.slice();
    if (!list.length) return [];
    var top = list.slice().sort(function (a, b) { return (b.rating || 0) - (a.rating || 0); })[0];
    var fast = list.slice().sort(function (a, b) { return deliveryMinutes(a) - deliveryMinutes(b); })[0];
    var free = list.filter(function (r) { return r.freeDeliveryOver; })
      .sort(function (a, b) { return (a.freeDeliveryOver || 0) - (b.freeDeliveryOver || 0); })[0];
    return [
      { cls: "b1", kicker: "", title: free ? free.name : "مطاعم إسكندرية", sub: free ? "توصيل مجاني فوق " + money(free.freeDeliveryOver) : "اطلب ووصلك للبيت", resto: free ? free.id : "", art: slideArt(free) },
      { cls: "b2", kicker: "الأعلى تقييمًا", title: top.name, sub: Number(top.rating).toFixed(1) + " ★ · " + top.area, resto: top.id, art: slideArt(top) },
      { cls: "b3", kicker: "أسرع توصيل", title: fast.name, sub: fast.deliveryTime + " · توصيل " + money(fast.deliveryFee), resto: fast.id, art: slideArt(fast) },
      { cls: "b4", kicker: "عروض النهارده", title: "شوف كل المطاعم", sub: list.length + " مطعم في إسكندرية", resto: "", art: "assets/cat3d/all.webp?v=2" }
    ];
  }

  function renderBanners() {
    var track = $("#bannerTrack"), dots = $("#bannerDots"), box = $("#banners");
    if (!track || !box) return;
    var slides = bannerSlides();
    if (!slides.length) { box.hidden = true; return; }
    box.hidden = false;
    track.innerHTML = slides.map(function (b, i) {
      return '<button class="banner ' + b.cls + '" data-banner="' + i + '"' + (b.resto ? ' data-resto="' + b.resto + '"' : "") + ">" +
        (b.art ? '<img class="banner-art" src="' + b.art + '" alt="" aria-hidden="true" loading="lazy" decoding="async">' : "") +
        '<span class="banner-body">' +
          (b.kicker ? '<span class="banner-kicker">' + b.kicker + "</span>" : "") +
          '<span class="banner-title">' + b.title + "</span>" +
          '<span class="banner-sub">' + b.sub + "</span>" +
        "</span>" +
        '<span class="banner-go" aria-hidden="true">›</span></button>';
    }).join("");
    if (dots) {
      dots.innerHTML = slides.map(function (b, i) {
        return '<button class="banner-dot' + (i === 0 ? " on" : "") + '" data-dot="' + i + '" aria-label="بانر ' + (i + 1) + '"></button>';
      }).join("");
    }
    bannerIdx = 0;
    startBannerAuto();
  }

  function scrollBanner(i) {
    var track = $("#bannerTrack");
    if (!track) return;
    var slide = track.children[i];
    if (!slide) return;
    bannerIdx = i;
    if (slide.scrollIntoView) slide.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    $$("#bannerDots .banner-dot").forEach(function (d, k) { d.classList.toggle("on", k === i); });
  }

  function startBannerAuto() {
    stopBannerAuto();
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var track = $("#bannerTrack");
    if (!track || track.children.length < 2) return;
    bannerTimer = setInterval(function () {
      if (document.hidden) return;
      scrollBanner((bannerIdx + 1) % track.children.length);
    }, 5200);
  }

  function stopBannerAuto() {
    if (bannerTimer) { clearInterval(bannerTimer); bannerTimer = null; }
  }

  /* كارت الشريط في الرئيسية: نفس كارت المتجر بس بعرض عمودين */
  function railCard(r) {
    var open = isOpenNow(r);
    var ok = deliversTo(r);
    var fee = areaFeeFor(r);
    var fav = isFav(r.id);
    var facts = [r.deliveryTime, (fee === 0 ? "توصيل مجاني" : "توصيل " + money(fee))];
    return '' +
      '<article class="rail-card store-card' + (open ? "" : " is-closed") + (ok ? "" : " no-area") + '" data-resto="' + r.id + '">' +
        '<div class="store-cover' + (storeArtIsFlat(r) ? " is-photo" : "") + '">' +
          '<img src="' + storeArt(r) + '" alt="' + catEsc(r.name) + '" loading="lazy" decoding="async" width="600" height="340">' +
          '<span class="store-rating">' + Number(r.rating).toFixed(1) + '<b>★</b></span>' +
          '<button class="store-fav' + (fav ? " on" : "") + '" type="button" data-fav="' + r.id +
            '" aria-pressed="' + (fav ? "true" : "false") +
            '" aria-label="' + (fav ? "شيل من المفضلة" : "ضيف للمفضلة") + '">' + favSvg(fav) + '</button>' +
          (ok ? (open ? "" : '<span class="store-closed">مقفول دلوقتي</span>') : '<span class="store-closed">مش بيوصّل</span>') +
        '</div>' +
        '<div class="store-body">' +
          '<h3 class="store-name">' + catEsc(r.name) + '</h3>' +
          '<p class="store-facts">' + facts.join('<i>·</i>') + '</p>' +
        '</div>' +
      '</article>';
  }

  function renderRails() {
    var wrap = $("#rails");
    if (!wrap) return;
    var list = RESTO.slice();
    var sections = [
      { id: "favs", title: "المفضلة", items: list.filter(function (r) { return isFav(r.id); }) },
      { id: "popular", title: "الأكثر طلباً", items: list.slice().sort(function (a, b) { return (b.rating || 0) - (a.rating || 0); }) },
      { id: "fast", title: "توصيل سريع", items: list.slice().sort(function (a, b) { return deliveryMinutes(a) - deliveryMinutes(b); }) },
      { id: "new", title: "جديد", items: list.slice().sort(function (a, b) { return String(b.createdAt || "").localeCompare(String(a.createdAt || "")) || (b.sortOrder || 0) - (a.sortOrder || 0); }) },
      { id: "offers", title: "عروض وتوصيل مجاني", items: list.filter(function (r) { return r.freeDeliveryOver; }).sort(function (a, b) { return (a.freeDeliveryOver || 0) - (b.freeDeliveryOver || 0); }) }
    ];
    wrap.innerHTML = sections.filter(function (sec) { return sec.items.length; }).map(function (sec) {
      return '<section class="rail" id="rail-' + sec.id + '">' +
        '<div class="rail-head"><h2>' + sec.title + '</h2><span class="rail-count">' + sec.items.length + " مطعم</span></div>" +
        '<div class="rail-track">' + sec.items.slice(0, 8).map(railCard).join("") + "</div></section>";
    }).join("");
  }

  function renderHome() {
    var list = filteredRestaurants();
    var searching = !!state.query;

    // وقت البحث بنعرض النتايج بس، ومن غير بحث بنعرض البانرات والأقسام والشرائط
    var banners = $("#banners"), catCard = $("#catCard"), rails = $("#rails");
    if (banners) banners.hidden = searching;
    if (catCard) catCard.hidden = searching;
    if (rails) rails.hidden = searching;
    if (!searching) {
      renderBanners();
      renderRails();
      renderCatGrid();
    }
    if (searching) stopBannerAuto();

    $("#restoList").innerHTML = list.map(restoCard).join("");
    $("#restoEmpty").hidden = list.length > 0;
    if (!list.length) {
      var emptyMsg = $("#restoEmpty p");
      if (emptyMsg) {
        emptyMsg.textContent = state.cuisine === "favs"
          ? "لسه مفيش مطاعم في المفضلة — دوس على القلب في أي مطعم وهيتحفظ هنا."
          : (!state.query && state.cuisine !== "all")
            ? "لسه مفيش مطاعم في القسم ده — قريبًا."
            : "مفيش نتايج للبحث ده.";
      }
    }
    $("#restoCount").textContent = list.length ? list.length + " مطعم" : "";
    var catName = (CUISINES.filter(function (c) { return c.id === state.cuisine; })[0] || {}).name;
    $("#restoTitle").textContent = state.query
      ? "نتايج البحث"
      : state.cuisine === "all" ? "كل المطاعم"
      : state.cuisine === "favs" ? "المفضلة"
      : state.cuisine === "offers" ? "عروض وتوصيل مجاني"
      : (catName || "كل المطاعم");
    renderGreeting();
  }

  /* ---------------- صفحة المطعم ---------------- */
  function renderRestaurant(id) {
    var r = restaurantById(id);
    if (!r) return;
    state.openResto = id;

    var heroArt = storeArt3d(r) || categoryArt3d(r);
    $("#restoCover").src = heroArt || r.cover;
    $("#restoCover").alt = r.name;
    var heroBox = $("#restoCover").closest(".resto-hero");
    if (heroBox) heroBox.classList.toggle("is-3d", !!heroArt);
    renderRestoFav();
    $("#restoName").textContent = r.name;
    $("#restoCuisine").textContent = r.cuisineLabel + " · " + r.area;
    var feeNow = areaFeeFor(r);
    var minNow = Number(r.minOrder || 0);
    $("#restoStats").innerHTML =
      '<span class="stat"><strong>' + Number(r.rating).toFixed(1) + " ★</strong><small>" + (r.reviewCount ? "التقييم · " + r.reviewCount + " مراجعة" : "التقييم") + "</small></span>" +
      '<span class="stat"><strong>' + r.deliveryTime + "</strong><small>وقت التوصيل</small></span>" +
      '<span class="stat"><strong>' + (feeNow === 0 ? "مجاني" : money(feeNow)) + "</strong><small>التوصيل</small></span>" +
      (minNow > 0 ? '<span class="stat"><strong>' + money(minNow) + "</strong><small>أقل طلب</small></span>" : "");

    var freeNote = $("#restoFreeNote");
    if (freeNote) {
      var freeOver = Number(r.freeDeliveryOver || 0);
      freeNote.hidden = !freeOver;
      freeNote.textContent = freeOver
        ? "توصيل مجاني للطلبات فوق " + money(freeOver) + (state.area ? " لمنطقة " + areaLabel() : "") + "."
        : "";
    }

    var note = $("#restoPlaceholder");
    if (note) note.hidden = true;   /* الطلبات بتوصل للمطعم من لوحة المطعم، مش محتاجة واتساب */

    // تجميع الأصناف تحت أقسامها بترتيب ظهورها في البيانات
    var groups = [];
    r.dishes.forEach(function (d) {
      var g = groups.filter(function (x) { return x.cat === d.cat; })[0];
      if (!g) { g = { cat: d.cat, dishes: [] }; groups.push(g); }
      g.dishes.push(d);
    });

    var dishFallback = categoryArt3d(r) || CAT_ART.all;
    var menuHtml = groups.map(function (g) {
      return '' +
        '<div class="menu-group">' +
          '<div class="section-head"><h2>' + g.cat + '</h2><span class="count">' + g.dishes.length + " صنف</span></div>" +
          '<div class="grid">' + g.dishes.map(function (d) { return dishCard(d, dishFallback); }).join("") + "</div>" +
        "</div>";
    }).join("");

    /* مفيش أصناف خالص: بنقفل السلة وبنوضّح للمطعم إن القائمة فاضية بدل شاشة بيضا */
    if (!groups.length) {
      menuHtml = '<div class="menu-empty">' +
        '<div class="menu-empty-art">' + CAT_ICONS.all + "</div>" +
        "<p>لسه مفيش أصناف هنا</p>" +
        '<span>المطعم لسه مضّفش أصنافه. جرّب مطعم تاني أو ارجع بعدين.</span>' +
      "</div>";
    }
    $("#restoMenu").innerHTML = menuHtml;
  }

  function dishCard(d, fallbackImg) {
    /* صنف من غير صورة (زي اللي المطعم بيضيفه بنفسه): بنحط رسمة قسم المتجر بدل صورة مكسورة */
    var pic = d.img || fallbackImg || CAT_ART.all;
    return '' +
      '<article class="card" data-dish="' + d.id + '" id="dish-' + d.id + '">' +
        '<div class="card-media' + (d.img ? "" : " is-fallback") + '">' +
          '<img src="' + pic + '" alt="' + d.name + '" loading="lazy" width="300" height="220" onerror="this.onerror=null;this.src=\'' + (fallbackImg || CAT_ART.all) + '\'">' +
          (d.tag ? '<span class="tag">' + d.tag + "</span>" : "") +
        "</div>" +
        '<div class="card-body">' +
          '<h3 class="card-name">' + d.name + "</h3>" +
          '<p class="card-desc">' + d.desc + "</p>" +
          '<div class="card-foot">' +
            '<span class="price">' + money(d.price).replace(" ج.م", "<small>ج.م</small>") + "</span>" +
            '<button class="add-btn" data-add="' + d.id + '" aria-label="أضف ' + d.name + ' للسلة">' +
              '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' +
            "</button>" +
          "</div>" +
        "</div>" +
      "</article>";
  }

  /* ---------------- السلة ---------------- */
  function renderCart() {
    var r0 = cartResto();
    // صنف وقفه المطعم بيطلع من السلة لوحده بدل ما يفضل فيها من غير ما العميل يعرف
    if (r0 && state.cart && state.cart.items) {
      var known = {};
      r0.dishes.forEach(function (d) { known[d.id] = 1; });
      var gone = Object.keys(state.cart.items).filter(function (k) {
        var m = (state.cart.meta && state.cart.meta[k]) || { dishId: k };
        return state.cart.items[k] > 0 && !known[m.dishId];
      });
      if (gone.length) {
        gone.forEach(function (k) {
          delete state.cart.items[k];
          if (state.cart.meta) delete state.cart.meta[k];
        });
        saveCart();
        toast("صنف مش متاح اتشال من السلة");
      }
    }
    var lines = cartLines();
    var empty = lines.length === 0;
    var r = cartResto();

    $("#cartEmpty").hidden = !empty;
    $("#cartBody").hidden = empty;
    $("#clearCartBtn").hidden = empty;

    if (r) {
      $("#cartRestoImg").src = r.cover;
      $("#cartRestoImg").alt = r.name;
      $("#cartRestoName").textContent = r.name;
    }

    $("#cartList").innerHTML = lines.map(function (l) {
      return '' +
        '<li class="cart-item" data-id="' + l.key + '">' +
          '<img src="' + l.img + '" alt="' + l.name + '" width="62" height="62">' +
          '<div class="ci-main">' +
            '<span class="ci-name">' + l.name + "</span>" +
            (l.optText ? '<span class="ci-opts">' + l.optText + "</span>" : "") +
            (l.note ? '<span class="ci-note">ملاحظة: ' + l.note + "</span>" : "") +
            '<span class="ci-unit">' + money(l.price) + (l.qty > 1 ? " للقطعة" : "") + "</span>" +
            '<div class="stepper">' +
              '<button data-dec="' + l.key + '" aria-label="تقليل ' + l.name + '">−</button>' +
              "<span>" + l.qty + "</span>" +
              '<button data-inc="' + l.key + '" aria-label="زيادة ' + l.name + '">+</button>' +
            "</div>" +
          "</div>" +
          '<div class="ci-side">' +
            '<span class="ci-total">' + money(l.line) + "</span>" +
            '<button class="remove-btn" data-remove="' + l.key + '" aria-label="احذف ' + l.name + ' من السلة">' +
              '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/></svg>' +
            "</button>" +
          "</div>" +
        "</li>";
    }).join("");

    var t = totals();
    $("#sumSubtotal").textContent = money(t.subtotal);
    $("#sumDelivery").innerHTML = t.delivery === 0 ? '<span class="free">مجاني</span>' : money(t.delivery);
    $("#sumTotal").textContent = money(t.total);

    var below = t.subtotal < t.minOrder;
    var hint = $("#minOrderHint");
    hint.hidden = !below;
    hint.className = "hint warn";
    hint.textContent = below
      ? "أقل قيمة للطلب من " + r.name + " هي " + money(t.minOrder) + " — زوّد بقيمة " + money(t.minOrder - t.subtotal) + " كمان."
      : "";
    $("#goCheckoutBtn").disabled = below || empty;
  }

  // مفتاح السطر: نفس الصنف باختيارات مختلفة = سطرين في السلة
  function lineKey(dishId, opts, note) {
    if ((!opts || !opts.length) && !note) return dishId;
    var sig = (opts || []).map(function (o) { return o.cid; }).sort().join("+");
    return dishId + "~" + sig + (note ? "~n" + note.length : "");
  }

  function addToCart(dishId, qty, opts, note) {
    var hit = findDish(dishId);
    if (!hit) return;
    var r = hit.resto;
    if (!isOpenNow(r)) { toast(r.name + " مقفول دلوقتي — " + closedNote(r)); return; }
    var n = qty || 1;

    // مطعم مختلف والسلة فيها حاجة؟ نسأل الأول
    if (state.cart.restaurantId && state.cart.restaurantId !== r.id && cartLines().length) {
      openSwitch(hit.resto, dishId, n, opts, note);
      return;
    }

    if (state.cart.restaurantId !== r.id) {
      state.cart = { restaurantId: r.id, items: {}, meta: {} };
    }
    if (!state.cart.meta) state.cart.meta = {};
    var key = lineKey(dishId, opts, note);
    state.cart.items[key] = (state.cart.items[key] || 0) + n;
    if (key !== dishId) {
      state.cart.meta[key] = { dishId: dishId, opts: opts || [], note: note || "" };
    }
    saveCart();
    updateBadges();
    if (parseHash().view === "cart") renderCart();
    toast("تمت إضافة " + hit.dish.name + " من " + r.name);
  }

  function setQty(key, qty) {
    if (!state.cart.restaurantId) return;
    if (qty <= 0) {
      delete state.cart.items[key];
      if (state.cart.meta) delete state.cart.meta[key];
    } else state.cart.items[key] = qty;
    if (!Object.keys(state.cart.items).length) {
      state.cart = { restaurantId: null, items: {}, meta: {} };
    }
    saveCart();
    updateBadges();
    renderCart();
  }

  /* ---------------- جرس الإشعارات: نقطة بتظهر للمتغيّر بس ---------------- */
  var SEEN_KEY = "af_seen_orders_v1";
  function seenMap() {
    try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function saveSeen(m) {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(m)); } catch (e) {}
  }
  function orderKey(o) { return String(o && (o.id || o.number) || ""); }
  function unseenOrders() {
    var seen = seenMap();
    return (state.orders || []).filter(function (o) {
      var k = orderKey(o);
      if (!k) return false;
      return seen[k] !== String(o.status || "");
    });
  }
  /* اتفتحت القايمة: كل اللي موجود بقى متشاف */
  function markOrdersSeen() {
    var seen = seenMap();
    (state.orders || []).forEach(function (o) {
      var k = orderKey(o);
      if (k) seen[k] = String(o.status || "");
    });
    saveSeen(seen);
    updateBadges();
  }

  function updateBadges() {
    var dot = $("#bellDot");
    if (dot) dot.hidden = unseenOrders().length === 0;
    var n = cartCount();
    ["#cartBadge", "#tabCartBadge"].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      el.textContent = n;
      el.hidden = n === 0;
    });
  }

  /* ---------------- نافذة تغيير المطعم ---------------- */
  function openSwitch(newResto, dishId, qty, opts, note) {
    var old = cartResto();
    state.pendingAdd = { dishId: dishId, qty: qty, opts: opts || [], note: note || "" };
    $("#switchDesc").textContent =
      "السلة فيها أصناف من " + (old ? old.name : "مطعم تاني") + ". لو كمّلت هتمسحها وتضيف من " + newResto.name + ".";
    $("#switchBackdrop").hidden = false;
  }
  function closeSwitch() {
    $("#switchBackdrop").hidden = true;
    state.pendingAdd = null;
  }

  /* ---------------- إتمام الطلب ---------------- */
  /* ---------------- وقت التوصيل (جدولة) ---------------- */
  var sched = { mode: "now", day: 0, time: "" };

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /* نفس حدود الداتابيز: 30 دقيقة أقل ميعاد، و8 أيام أقصى */
  var SCHED_MIN_MINUTES = 30;
  var SCHED_MAX_DAYS = 8;

  function schedSlots(dayOffset) {
    var out = [];
    var now = new Date();
    if (dayOffset >= SCHED_MAX_DAYS) return out;
    var minAt = now.getTime() + SCHED_MIN_MINUTES * 60000;
    for (var m = 10 * 60; m <= 23 * 60 + 30; m += 30) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, Math.floor(m / 60), m % 60, 0, 0);
      if (d.getTime() < minAt) continue;
      out.push({ value: pad2(Math.floor(m / 60)) + ":" + pad2(m % 60), label: schedClock(m) });
    }
    return out;
  }

  function schedClock(m) {
    var h = Math.floor(m / 60), mi = m % 60;
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ":" + pad2(mi) + " " + (h < 12 ? "ص" : "م");
  }

  function schedDayLabel(i, d) {
    if (i === 0) return "النهاردة";
    if (i === 1) return "بكرة";
    try {
      return new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "short" }).format(d);
    } catch (e) { return i + " يوم"; }
  }

  function fillSchedDays() {
    var sel = $("#schedDay");
    if (!sel) return;
    var now = new Date();
    var html = "";
    for (var i = 0; i < SCHED_MAX_DAYS; i++) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      html += '<option value="' + i + '">' + schedDayLabel(i, d) + "</option>";
    }
    sel.innerHTML = html;
    if (!(sched.day >= 0 && sched.day < SCHED_MAX_DAYS)) sched.day = 0;
    sel.value = String(sched.day);
  }

  function fillSchedTimes() {
    var sel = $("#schedTime");
    if (!sel) return;
    var slots = schedSlots(sched.day);
    if (!slots.length && sched.mode === "later" && sched.day < SCHED_MAX_DAYS - 1) {
      for (var k = sched.day + 1; k < SCHED_MAX_DAYS; k++) {
        var nx = schedSlots(k);
        if (nx.length) { sched.day = k; $("#schedDay").value = String(k); slots = nx; break; }
      }
    }
    sel.innerHTML = slots.length
      ? slots.map(function (s) { return '<option value="' + s.value + '">' + s.label + "</option>"; }).join("")
      : '<option value="">مفيش مواعيد متاحة</option>';
    if (sched.time && slots.some(function (s) { return s.value === sched.time; })) sel.value = sched.time;
    sched.time = sel.value || "";
    var note = $("#schedNote");
    if (note) {
      note.textContent = sched.mode !== "later" ? ""
        : (slots.length ? "المطعم هيجهز الطلب قبل الميعاد، وممكن يوصلك في حدود الوقت ده."
                        : "مفيش مواعيد متاحة النهاردة — اختار بكرة.");
    }
  }

  function scheduledIso() {
    if (sched.mode !== "later" || !sched.time) return null;
    var p = sched.time.split(":");
    var now = new Date();
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + Number(sched.day || 0), Number(p[0]), Number(p[1]), 0, 0);
    return d.toISOString();
  }

  function schedText(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
    } catch (e) { return iso; }
  }

  function renderCheckout() {
    var lines = cartLines();
    var r = cartResto();
    var t = totals();

    $("#checkoutItems").innerHTML = lines.map(function (l) {
      return '<li><span>' + l.name + ' <span class="q">× ' + l.qty + "</span></span><span>" + money(l.line) + "</span></li>";
    }).join("") || '<li><span>السلة فاضية</span></li>';

    if (r) {
      $("#coRestoImg").src = r.cover;
      $("#coRestoImg").alt = r.name;
      $("#coRestoName").textContent = r.name;
    }

    $("#coSubtotal").textContent = money(t.subtotal);
    $("#coDelivery").innerHTML = t.delivery === 0 ? '<span class="free">مجاني</span>' : money(t.delivery);
    $("#coTotal").textContent = money(t.total);
    var areaNote = $("#areaNote");
    if (areaNote) {
      var miss = r && !deliversTo(r);
      areaNote.hidden = !miss;
      if (miss) areaNote.textContent = r.name + " مش بيوصّل لمنطقة " + areaLabel() + " دلوقتي. غيّر منطقتك من فوق أو اختار مطعم تاني — الطلب هيتسجل زي ما هو.";
    }

    var cust = state.customer || {};
    if (cust.name && !$("#fName").value) $("#fName").value = cust.name;
    if (cust.phone && !$("#fPhone").value) $("#fPhone").value = cust.phone;
    if (cust.address && !$("#fAddress").value) $("#fAddress").value = cust.address;
    if (window.CUSTOMER_UI && window.CUSTOMER_UI.prefillCheckout) window.CUSTOMER_UI.prefillCheckout();
    fillSchedDays();
    fillSchedTimes();
  }

  function orderDateLabel(d) {
    try {
      return new Intl.DateTimeFormat("ar-EG", {
        day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"
      }).format(d);
    } catch (e) {
      return d.toLocaleString();
    }
  }

  // بيسجل الطلب في قاعدة البيانات الأول (لو الموقع متوصل بـ Supabase)
  function saveOrderToDb(order) {
    var cfg = window.DATA_CONFIG || {};
    if (cfg.provider !== "supabase" || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      return Promise.resolve("local");
    }
    var base = String(cfg.supabaseUrl).replace(/\/+$/, "");
    var orderId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : (Date.now().toString(16) + "-" + Math.random().toString(16).slice(2, 10) + "-4000-8000-" + Math.random().toString(16).slice(2, 14));
    var head = {
      id: orderId,
      code: order.number,
      restaurant_id: order.restaurantId,
      customer_name: order.name,
      customer_phone: order.phone,
      address: order.address,
      notes: order.notes,
      subtotal: order.subtotal,
      delivery_fee: order.delivery,
      total: order.total,
      customer_id: (window.CUSTOMER_UI && window.CUSTOMER_UI.customerId) ? window.CUSTOMER_UI.customerId() : null,
      address_id: (window.CUSTOMER_UI && window.CUSTOMER_UI.pickedAddressId) ? window.CUSTOMER_UI.pickedAddressId() : null,
      area_id: order.areaId || null,
      scheduled_for: order.scheduledFor || null
    };
    var items = order.items.map(function (l) {
      return {
        order_id: orderId,
        dish_id: l.id || null,
        name: l.name,
        price: Number(l.price || 0),
        qty: Number(l.qty || 1),
        options: l.optText || null,
        note: l.note || null
      };
    });
    function post(path, payload) {
      return fetch(base + path, {
        method: "POST",
        headers: (function () {
          var h = {
            "apikey": cfg.supabaseAnonKey,
            "Authorization": "Bearer " + cfg.supabaseAnonKey,
            "Content-Type": "application/json",
            "Prefer": "return=minimal"
          };
          try {
            var tok = localStorage.getItem("af_session_v1") || "";
            if (tok) h["x-customer-token"] = tok;
          } catch (e) {}
          return h;
        })(),
        body: JSON.stringify(payload)
      }).then(function (res) {
        if (!res.ok) {
          return res.text().then(function (t) { throw new Error("HTTP " + res.status + " " + t); });
        }
        return true;
      });
    }
    var req = post("/rest/v1/orders", head)
      .then(function () { return post("/rest/v1/order_items", items); })
      .then(function () { return "saved"; });
    var timeout = new Promise(function (resolve) {
      setTimeout(function () { resolve("timeout"); }, 7000);
    });
    return Promise.race([req, timeout]).catch(function (e) {
      if (String((e && e.message) || "").indexOf("DISH_UNAVAILABLE") >= 0) return "dish";
      if (String((e && e.message) || "").indexOf("DISH_NOT_FOUND") >= 0) return "dish";
      return "failed";
    });
  }

  function buildWaLink(number, text) {
    var digits = String(number || "").replace(/[^\d]/g, "");
    return "https://wa.me/" + digits + "?text=" + encodeURIComponent(text);
  }

  function validateForm() {
    var ok = true;
    var fields = [
      { el: $("#fName"), key: "name", test: function (v) { return v.trim().length >= 2; }, msg: "اكتب اسمك (حرفين على الأقل)" },
      { el: $("#fPhone"), key: "phone", test: function (v) { return /^01[0125][0-9]{8}$/.test(v.replace(/[\s-]/g, "")); }, msg: "اكتب رقم موبايل صحيح من 11 رقم يبدأ بـ 01" },
      { el: $("#fAddress"), key: "address", test: function (v) { return v.trim().length >= 8; }, msg: "اكتب العنوان بالتفصيل (المنطقة والشارع ورقم العمارة)" }
    ];
    fields.forEach(function (f) {
      var wrap = f.el.closest(".field");
      var err = $('[data-err="' + f.key + '"]', wrap);
      var valid = f.test(f.el.value || "");
      wrap.classList.toggle("invalid", !valid);
      err.textContent = valid ? "" : f.msg;
      if (!valid && ok) { f.el.focus(); ok = false; }
    });
    return ok;
  }

  function submitOrder(e) {
    if (e) e.preventDefault();
    var lines = cartLines();
    var r = cartResto();
    if (!lines.length || !r) { toast("السلة فاضية — اختار مطعم وأكلك الأول"); go("cart"); return; }
    if (!isOpenNow(r)) { toast(r.name + " مقفول دلوقتي — " + closedNote(r) + ". جرّب تطلب لما يفتح."); return; }
    if (!state.area) {
      toast("اختار منطقة التوصيل الأول عشان نعرف نوصّلك");
      if ($("#areasBackdrop")) $("#areasBackdrop").hidden = false;
      return;
    }
    if (window.isAreaActive && !window.isAreaActive(state.area.id)) {
      toast("منطقة " + areaLabel() + " لسه مش متاحة للتوصيل — اختار منطقة متاحة من فوق");
      return;
    }

    var t = totals();
    if (t.subtotal < t.minOrder) {
      toast("أقل قيمة للطلب من " + r.name + " هي " + money(t.minOrder));
      go("cart");
      return;
    }
    if (!validateForm()) { toast("كمّل البيانات الناقصة"); return; }

    // بنحفظ الاسم والموبايل في الحساب زي العنوان، عشان «بياناتي» يتعمر وميكتبهمش كل طلب
    if (window.CUSTOMER_UI && window.CUSTOMER_UI.saveCheckoutProfile) {
      try { window.CUSTOMER_UI.saveCheckoutProfile($("#fName").value.trim(), $("#fPhone").value.trim()); } catch (err) {}
    }

    var now = new Date();
    var schedIso = scheduledIso();
    if (sched.mode === "later" && !schedIso) { toast("اختار وقت التوصيل أو رجّعها لأقرب وقت"); return; }
    var order = {
      number: String(now.getTime()).slice(-5),
      restaurantId: r.id,
      restaurantName: r.name,
      areaId: state.area ? state.area.id : null,
      areaName: areaLabel(),
      name: $("#fName").value.trim(),
      phone: $("#fPhone").value.trim(),
      address: $("#fAddress").value.trim(),
      notes: $("#fNotes").value.trim(),
      items: lines,
      subtotal: t.subtotal,
      delivery: t.delivery,
      total: t.total,
      dateLabel: orderDateLabel(now),
      iso: now.toISOString(),
      scheduledFor: schedIso,
      schedLabel: schedIso ? schedText(schedIso) : "",
      status: "بانتظار التأكيد"
    };

    state.customer = { name: order.name, phone: order.phone, address: order.address };
    write(STORE.customer, state.customer);
    if (window.CUSTOMER_UI && window.CUSTOMER_UI.onOrderPlaced) {
      try { window.CUSTOMER_UI.onOrderPlaced(order); } catch (err) {}
    }

    var localEntry = {
      number: order.number, iso: order.iso, dateLabel: order.dateLabel,
      schedLabel: order.schedLabel || "",
      restaurantName: order.restaurantName,
      items: order.items.map(function (l) {
        return { name: l.name + (l.optText ? " (" + l.optText + ")" : ""), qty: l.qty, line: l.line };
      }),
      total: order.total, status: order.status
    };

    var doneTitle = $("#orderDoneTitle");
    if (doneTitle) doneTitle.textContent = "تم إرسال طلبك للمطعم";
    var doneSub = $("#orderDoneSub");
    if (doneSub) doneSub.textContent = "المطعم استلم الطلب وهيبدأ يجهزه. تقدر تتابع حالته من «طلباتي».";
    $("#orderDone").hidden = false;
    $("#checkoutForm").hidden = true;
    hideToast();
    var savedNote = $("#orderSavedNote");
    if (savedNote) { savedNote.textContent = "بنسجل طلبك..."; savedNote.hidden = false; }
    saveOrderToDb(order).then(function (result) {
      var title = $("#orderDoneTitle"), sub = $("#orderDoneSub");
      if (result === "saved") {
        state.orders.unshift(localEntry);
        state.orders = state.orders.slice(0, 10);
        write(STORE.orders, state.orders);
        if (window.CUSTOMER_UI && window.CUSTOMER_UI.renderOrders) {
          try { window.CUSTOMER_UI.renderOrders(); } catch (err) {}
        }
        if (savedNote) { savedNote.textContent = "تم تسجيل الطلب رقم #" + order.number + " عند المطعم."; savedNote.hidden = false; }
        if (title) title.textContent = "تم إرسال طلبك للمطعم";
        if (sub) sub.textContent = "المطعم استلم الطلب وهيبدأ يجهزه. تقدر تتابع حالته من «طلباتي».";
      } else if (result === "dish") {
        if (savedNote) { savedNote.textContent = "صنف في طلبك مش متاح دلوقتي — شيله من السلة وجرّب تاني."; savedNote.hidden = false; }
        if (title) title.textContent = "الطلب ماتسجلش";
        if (sub) sub.textContent = "المطعم وقف صنف من اللي في سلتك. راجع السلة وجرّب تاني.";
        toast("صنف في السلة مش متاح دلوقتي — شيله وجرّب تاني");
      } else if (result === "local") {
        if (savedNote) { savedNote.textContent = "الطلب ماتسجلش في النظام — جرّب تاني."; savedNote.hidden = false; }
        if (title) title.textContent = "الطلب محتاج يتأكد";
        if (sub) sub.textContent = "مقدرناش نوصّل طلبك للمطعم دلوقتي.";
      } else {
        if (savedNote) { savedNote.textContent = "الطلب ماتسجلش في النظام — جرّب تاني."; savedNote.hidden = false; }
        if (title) title.textContent = "الطلب محتاج يتأكد";
        if (sub) sub.textContent = "مقدرناش نوصّل طلبك للمطعم دلوقتي. جرّب تاني بعد شوية.";
      }
    });

    state.cart = { restaurantId: null, items: {} };
    saveCart();
    updateBadges();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------------- طلباتي ---------------- */
  function renderOrders() {
    if (window.CUSTOMER_UI && window.CUSTOMER_UI.renderOrders) { window.CUSTOMER_UI.renderOrders(); return; }
    var list = state.orders || [];
    $("#ordersEmpty").hidden = list.length > 0;
    $("#ordersList").innerHTML = list.map(function (o) {
      return '' +
        '<li class="order-card">' +
          '<div class="order-top">' +
            '<span class="order-id">طلب رقم <span dir="ltr">' + o.number + "</span></span>" +
            '<span class="order-status">' + o.status + "</span>" +
          "</div>" +
          (o.restaurantName ? '<div class="order-resto">' + o.restaurantName + "</div>" : "") +
          '<div class="order-meta">' + o.dateLabel + "</div>" +
          (o.schedLabel ? '<div class="order-sched">مجدول ' + o.schedLabel + "</div>" : "") +
          '<div class="order-items">' + o.items.map(function (i) { return i.qty + " × " + i.name; }).join(" · ") + "</div>" +
          '<div class="order-total">الإجمالي: ' + money(o.total) + "</div>" +
        "</li>";
    }).join("");
  }

  /* ---------------- حسابي ---------------- */
  function renderAccount() {
    if (window.CUSTOMER_UI && window.CUSTOMER_UI.renderAccount) { window.CUSTOMER_UI.renderAccount(); return; }
    var c = state.customer || {};
    $("#accName").textContent = c.name || "زائر";
    $("#accPhone").textContent = c.phone || "لسه مسجلتش بياناتك";
    $("#accAddress").textContent = c.address || "";
  }

  /* ---------------- نافذة الصنف ---------------- */
  function openSheet(dishId) {
    var hit = findDish(dishId);
    if (!hit) return;
    state.sheet = hit;
    state.sheetQty = 1;
    state.sheetGroups = hit.dish.options || [];
    state.sheetSel = {};
    state.sheetGroups.forEach(function (g) {
      if (g.type === "single") {
        var chs = g.choices || [];
        // الافتراضي هو الحجم الأساسي اللي في الداتابيز، مش أول سطر في القائمة
        var pick = chs.filter(function (c) { return c.default; })[0]
                || chs.filter(function (c) { return Number(c.price) === 0; })[0]
                || chs[0];
        state.sheetSel[g.id] = pick ? pick.id : null;
      } else {
        state.sheetSel[g.id] = [];
      }
    });
    $("#sheetImg").src = hit.dish.img;
    $("#sheetImg").alt = hit.dish.name;
    $("#sheetName").textContent = hit.dish.name;
    $("#sheetDesc").textContent = hit.dish.desc + " — من " + hit.resto.name;
    $("#sheetNote").value = "";
    renderSheetOpts();
    $("#sheetBackdrop").hidden = false;
  }

  // سعر الاختيار: الأساسي بيسيب الخانة فاضية، الأصغر بيخصم، الإضافات بس بتتكتب «مجاناً»
  function optPrice(price, single) {
    var n = Number(price || 0);
    if (n > 0) return "+ " + money(n);
    if (n < 0) return "− " + money(Math.abs(n));
    return single ? "" : "مجاناً";
  }

  // اختيارات الصنف: حجم (اختيار واحد) وإضافات (اختيار متعدد) بسعر لكل اختيار
  function renderSheetOpts() {
    var host = $("#sheetOpts");
    if (!host) return;
    var groups = state.sheetGroups || [];
    if (!groups.length) { host.innerHTML = ""; host.hidden = true; return; }
    host.hidden = false;
    host.innerHTML = groups.map(function (g) {
      var single = g.type === "single";
      var rows = (g.choices || []).map(function (c) {
        var on = single ? state.sheetSel[g.id] === c.id
                        : (state.sheetSel[g.id] || []).indexOf(c.id) !== -1;
        return '' +
          '<label class="opt-row' + (on ? " on" : "") + '">' +
            '<input type="' + (single ? "radio" : "checkbox") + '" name="opt-' + g.id + '" value="' + c.id + '"' +
              (on ? " checked" : "") + '>' +
            '<span class="opt-name">' + c.name + "</span>" +
            '<span class="opt-price">' + optPrice(c.price, single) + "</span>" +
          "</label>";
      }).join("");
      return '<div class="opt-group" data-group="' + g.id + '">' +
        '<div class="opt-title">' + g.name + (single ? "" : ' <span class="opt-hint">(تقدر تختار أكتر من واحدة)</span>') + "</div>" +
        rows + "</div>";
    }).join("");
    syncSheetPrice();
  }

  function selectedOpts() {
    var out = [];
    (state.sheetGroups || []).forEach(function (g) {
      var sel = state.sheetSel[g.id];
      (g.choices || []).forEach(function (c) {
        var on = g.type === "single" ? sel === c.id : (sel || []).indexOf(c.id) !== -1;
        if (on) out.push({ gid: g.id, cid: c.id, name: c.name, price: Number(c.price || 0) });
      });
    });
    return out;
  }
  function closeSheet() { $("#sheetBackdrop").hidden = true; state.sheet = null; }

  function syncSheetPrice() {
    if (!state.sheet) return;
    var extra = selectedOpts().reduce(function (s, o) { return s + Number(o.price || 0); }, 0);
    $("#sheetQty").textContent = state.sheetQty;
    $("#sheetPrice").textContent = money((Number(state.sheet.dish.price) + extra) * state.sheetQty);
  }

  /* ---------------- التهيئة ---------------- */
  function init() {
    $$("[data-brand]").forEach(function (el) { el.textContent = C.brandName; });
    $$("[data-tagline]").forEach(function (el) { el.textContent = C.brandTagline; });
    document.title = C.brandName + " — اطلب من مطاعم إسكندرية";

    var promoEl = $("#promoStripText");
    if (promoEl) promoEl.textContent = RESTO.length + " مطاعم في إسكندرية — توصيل للبيت";
    var addrEl = $("#addressValue");
    if (addrEl) addrEl.textContent = "البيت · " + C.address;
    var mailCard = $("#supportMail");
    if (mailCard) {
      var mail = String(C.supportEmail || "").trim();
      mailCard.hidden = !mail;
      if (mail) {
        $("#supportMailAddr").textContent = mail;
        mailCard.href = "mailto:" + mail;
      }
    }
    $("#supportHours").textContent = C.workingHours;
    // مناطق التوصيل اللي بتتعرض للعميل = المناطق المتاحة فعلًا (من areas.js وحالة اللوحة)
    var liveAreas = (window.ALEX_AREA_FLAT || []).filter(function (a) {
      return window.isAreaActive ? window.isAreaActive(a.id) : true;
    }).map(function (a) { return a.name; });
    if (!liveAreas.length) liveAreas = (C.deliveryAreas || []);

    $("#supportAddress").textContent = liveAreas.join("، ");
    $("#faqAreas").textContent = liveAreas.join("، ");
    $("#aboutBrand").textContent = C.brandName;
    $("#areasList").innerHTML = liveAreas.map(function (a) { return "<li>" + a + "</li>"; }).join("");

    // لو فيه منطقة متاحة واحدة بس، العميل يبدأ عليها على طول بدل «كل المناطق»
    if (!state.area && window.areaActiveCount && window.areaActiveCount() === 1) {
      var only = (window.ALEX_AREA_FLAT || []).filter(function (a) { return window.isAreaActive(a.id); })[0];
      if (only) {
        state.area = { id: only.id, name: only.name };
        write(STORE.area, state.area);
      }
    }

    // لو المنطقة اللي محفوظة بقت مقفولة، نفضّيها ونقول للعميل يختار منطقة متاحة
    if (state.area && window.isAreaActive && !window.isAreaActive(state.area.id)) {
      var goneName = state.area.name;
      state.area = null;
      try { localStorage.removeItem(STORE.area); } catch (e) {}
      toast("منطقة " + goneName + " لسه مش متاحة للتوصيل — اختار منطقة متاحة من فوق");
    }

    renderChips();
    renderAreaSelect();
    renderAreaNotice();
    renderGreeting();
    updateBadges();
    render();
    renderCart();
    renderCheckout();
    renderOrders();
    renderAccount();

    // منطقة التوصيل
    var areaSel = $("#areaSelect");
    if (areaSel) areaSel.addEventListener("change", function () {
      var id = areaSel.value;
      state.area = id ? { id: id, name: window.areaName(id) } : null;
      if (state.area) write(STORE.area, state.area); else localStorage.removeItem(STORE.area);
      renderHome();
      renderCheckout();
      if (state.openResto) renderRestaurant(state.openResto);
    });

    // البحث
    var search = $("#searchInput");
    search.addEventListener("input", function () {
      state.query = search.value;
      $("#searchClear").hidden = !state.query;
      if (parseHash().view !== "home") go("home");
      else renderHome();
    });
    $("#searchClear").addEventListener("click", function () {
      search.value = ""; state.query = ""; $("#searchClear").hidden = true; renderHome(); search.focus();
    });

    // شبكة الأقسام
    var catGrid = $("#catGrid");
    if (catGrid) catGrid.addEventListener("click", function (e) {
      var offers = e.target.closest("[data-offers]");
      if (offers) { go("category", "offers"); return; }
      var don = e.target.closest("[data-donate]");
      if (don) { go("donate"); return; }
      var btn = e.target.closest("[data-cuisine]");
      if (!btn) return;
      go("category", btn.dataset.cuisine);
    });
    var catAll = $("#catAll");
    if (catAll) catAll.addEventListener("click", function () {
      go("category", "all");
    });

    // صفحة القسم: رجوع + فتح متجر + مفضلة + ترتيب + بحث + «شوف كل المطاعم»
    var catBack = $("#catBack");
    if (catBack) catBack.addEventListener("click", function () { go("home"); });
    var donBack = $("#donateBack");
    if (donBack) donBack.addEventListener("click", function () { go("home"); });
    var donSupport = $("#donateSupport");
    if (donSupport) donSupport.addEventListener("click", function () { go("support"); });
    var donAmts = $("#donAmounts");
    if (donAmts) donAmts.addEventListener("click", function (e) {
      var b = e.target.closest("[data-donate-amt]");
      if (!b) return;
      toast("التبرع لسه قيد التجهيز — هيفتح قريبًا");
    });
    var catAllBtn = $("#catPageAll");
    if (catAllBtn) catAllBtn.addEventListener("click", function () { go("category", "all"); });
    var catList = $("#catPageList");
    if (catList) catList.addEventListener("click", function (e) {
      var favBtn = e.target.closest("[data-fav]");
      if (favBtn) { e.stopPropagation(); toggleFav(favBtn.dataset.fav); renderCategory(parseHash().param); return; }
      var card = e.target.closest("[data-resto]");
      if (card) go("restaurant", card.dataset.resto);
    });
    var catChips = $("#catChips");
    if (catChips) catChips.addEventListener("click", function (e) {
      var chip = e.target.closest("[data-sort]");
      if (!chip) return;
      state.catSort = chip.dataset.sort;
      $$("#catChips .cat-chip").forEach(function (c) {
        var on = c === chip;
        c.classList.toggle("on", on);
        c.setAttribute("aria-selected", on ? "true" : "false");
      });
      renderCategory(parseHash().param);
    });
    var catSearch = $("#catSearch");
    if (catSearch) catSearch.addEventListener("input", function () {
      state.catQuery = catSearch.value;
      renderCategory(parseHash().param);
    });

    $("#resetFilters").addEventListener("click", function () {
      state.query = ""; state.cuisine = "all";
      $("#searchInput").value = ""; $("#searchClear").hidden = true;
      renderChips(); renderHome();
    });

    // كروت المطاعم + نتايج الأصناف
    $("#restoList").addEventListener("click", function (e) {
      var dishHit = e.target.closest("[data-open-dish]");
      if (dishHit) {
        var hit = findDish(dishHit.dataset.openDish);
        if (hit) {
          go("restaurant", hit.resto.id);
          setTimeout(function () {
            var el = document.getElementById("dish-" + hit.dish.id);
            if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "center" });
          }, 120);
        }
        return;
      }
      var favBtn = e.target.closest("[data-fav]");
      if (favBtn) { e.stopPropagation(); toggleFav(favBtn.dataset.fav); return; }
      var card = e.target.closest("[data-resto]");
      if (card) go("restaurant", card.dataset.resto);
    });

    // صفحة المطعم
    $("#restoBack").addEventListener("click", function () { go("home"); });
    var restoFav = $("#restoFav");
    if (restoFav) restoFav.addEventListener("click", function () { if (state.openResto) toggleFav(state.openResto); });
    $("#restoMenu").addEventListener("click", function (e) {
      var add = e.target.closest("[data-add]");
      if (add) { e.stopPropagation(); addToCart(add.dataset.add, 1); return; }
      var card = e.target.closest(".card");
      if (card) openSheet(card.dataset.dish);
    });

    // السلة
    $("#cartList").addEventListener("click", function (e) {
      var inc = e.target.closest("[data-inc]");
      var dec = e.target.closest("[data-dec]");
      var rem = e.target.closest("[data-remove]");
      if (inc) setQty(inc.dataset.inc, (state.cart.items[inc.dataset.inc] || 0) + 1);
      else if (dec) setQty(dec.dataset.dec, (state.cart.items[dec.dataset.dec] || 0) - 1);
      else if (rem) { setQty(rem.dataset.remove, 0); toast("اتشال من السلة"); }
    });
    $("#clearCartBtn").addEventListener("click", function () {
      state.cart = { restaurantId: null, items: {} };
      saveCart(); updateBadges(); renderCart(); toast("السلة اتفضّت");
    });
    $("#cartRestoOpen").addEventListener("click", function () {
      var r = cartResto();
      if (r) go("restaurant", r.id);
    });
    $("#goMenuBtn").addEventListener("click", function () { go("home"); });
    $("#ordersGoMenu").addEventListener("click", function () { go("home"); });
    $("#goCheckoutBtn").addEventListener("click", function () { go("checkout"); });
    $("#checkoutBack").addEventListener("click", function () { go("cart"); });

    // شريط التنقل
    $$(".tab").forEach(function (t) {
      t.addEventListener("click", function () { go(t.dataset.tab); });
    });
    $("#headerCartBtn").addEventListener("click", function () { go("cart"); });
    var greetBtn = $("#greetBtn");
    if (greetBtn) greetBtn.addEventListener("click", function () { go("account"); });
    var bell = $("#homeBell");
    if (bell) bell.addEventListener("click", function () { go("orders"); });
    var searchBtn = $("#homeSearchBtn");
    if (searchBtn) searchBtn.addEventListener("click", function () {
      if (parseHash().view !== "home") go("home");
      var inp = $("#searchInput");
      if (inp) { inp.focus(); if (inp.scrollIntoView) inp.scrollIntoView({ behavior: "smooth", block: "center" }); }
    });

    // البانرات والشرائط: أي كارت بيفتح المطعم الصح
    var bannerTrack = $("#bannerTrack");
    if (bannerTrack) {
      bannerTrack.addEventListener("click", function (e) {
        var b = e.target.closest("[data-banner]");
        if (!b) return;
        if (b.dataset.resto) { go("restaurant", b.dataset.resto); return; }
        var rails = $("#rails");
        if (rails && rails.scrollIntoView) rails.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      bannerTrack.addEventListener("pointerdown", stopBannerAuto, { passive: true });
      bannerTrack.addEventListener("scroll", function () {
        var track = $("#bannerTrack");
        if (!track) return;
        var mid = track.scrollLeft + track.clientWidth / 2;
        var best = 0, bestD = Infinity;
        Array.prototype.forEach.call(track.children, function (el, i) {
          var c = el.offsetLeft + el.offsetWidth / 2;
          var d = Math.abs(c - mid);
          if (d < bestD) { bestD = d; best = i; }
        });
        bannerIdx = best;
        $$("#bannerDots .banner-dot").forEach(function (d, k) { d.classList.toggle("on", k === best); });
      }, { passive: true });
    }
    var bannerDots = $("#bannerDots");
    if (bannerDots) bannerDots.addEventListener("click", function (e) {
      var d = e.target.closest("[data-dot]");
      if (!d) return;
      stopBannerAuto();
      scrollBanner(parseInt(d.dataset.dot, 10));
    });
    var railsEl = $("#rails");
    if (railsEl) railsEl.addEventListener("click", function (e) {
      var favBtn = e.target.closest("[data-fav]");
      if (favBtn) { e.stopPropagation(); toggleFav(favBtn.dataset.fav); return; }
      var card = e.target.closest("[data-resto]");
      if (card) go("restaurant", card.dataset.resto);
    });
    $("#areasClose").addEventListener("click", function () { $("#areasBackdrop").hidden = true; });
    $("#areasBackdrop").addEventListener("click", function (e) {
      if (e.target === $("#areasBackdrop")) $("#areasBackdrop").hidden = true;
    });

    // نافذة تغيير المطعم
    $("#switchCancel").addEventListener("click", closeSwitch);
    $("#switchBackdrop").addEventListener("click", function (e) {
      if (e.target === $("#switchBackdrop")) closeSwitch();
    });
    $("#switchConfirm").addEventListener("click", function () {
      var pending = state.pendingAdd;
      state.cart = { restaurantId: null, items: {} };
      saveCart();
      closeSwitch();
      if (pending) addToCart(pending.dishId, pending.qty, pending.opts, pending.note);
      updateBadges();
      if (parseHash().view === "cart") renderCart();
    });

    // نافذة الصنف
    $("#sheetClose").addEventListener("click", closeSheet);
    $("#sheetBackdrop").addEventListener("click", function (e) {
      if (e.target === $("#sheetBackdrop")) closeSheet();
    });
    $("#sheetPlus").addEventListener("click", function () { state.sheetQty += 1; syncSheetPrice(); });
    $("#sheetMinus").addEventListener("click", function () { state.sheetQty = Math.max(1, state.sheetQty - 1); syncSheetPrice(); });
    $("#sheetAdd").addEventListener("click", function () {
      if (!state.sheet) return;
      var dishId = state.sheet.dish.id;
      var qty = state.sheetQty;
      var opts = selectedOpts();
      var note = ($("#sheetNote").value || "").trim();
      closeSheet();
      addToCart(dishId, qty, opts, note);
    });
    var sheetOptsEl = $("#sheetOpts");
    if (sheetOptsEl) sheetOptsEl.addEventListener("change", function (e) {
      var input = e.target;
      if (!input || !input.name || input.name.indexOf("opt-") !== 0) return;
      var gid = input.name.slice(4);
      var g = (state.sheetGroups || []).filter(function (x) { return x.id === gid; })[0];
      if (!g) return;
      if (g.type === "single") state.sheetSel[gid] = input.value;
      else {
        var list = (state.sheetSel[gid] || []).slice();
        var at = list.indexOf(input.value);
        if (input.checked && at === -1) list.push(input.value);
        if (!input.checked && at !== -1) list.splice(at, 1);
        state.sheetSel[gid] = list;
      }
      renderSheetOpts();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeSheet(); closeSwitch(); $("#areasBackdrop").hidden = true; }
    });

    // الطلب
    $$("#checkoutForm input, #checkoutForm textarea").forEach(function (el) {
      el.addEventListener("input", function () {
        var wrap = el.closest(".field");
        if (!wrap) return;
        wrap.classList.remove("invalid");
        var err = $(".err", wrap);
        if (err) err.textContent = "";
      });
    });
    $("#checkoutForm").addEventListener("submit", submitOrder);
    if ($("#schedChips")) $("#schedChips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-sched]");
      if (!b) return;
      sched.mode = b.dataset.sched;
      $$("#schedChips .chip-btn").forEach(function (x) { x.classList.toggle("active", x === b); });
      $("#schedPick").hidden = sched.mode !== "later";
      if (sched.mode === "later") fillSchedTimes();
      else { var n = $("#schedNote"); if (n) n.textContent = ""; }
    });
    if ($("#schedDay")) $("#schedDay").addEventListener("change", function () {
      sched.day = Number(this.value || 0);
      sched.time = "";
      fillSchedTimes();
    });
    if ($("#schedTime")) $("#schedTime").addEventListener("change", function () {
      sched.time = this.value;
    });
    $("#newOrderBtn").addEventListener("click", function () {
      $("#orderDone").hidden = true;
      $("#checkoutForm").hidden = false;
      $("#checkoutForm").reset();
      sched = { mode: "now", day: 0, time: "" };
      if ($("#schedPick")) $("#schedPick").hidden = true;
      $$("#schedChips .chip-btn").forEach(function (x) { x.classList.toggle("active", x.dataset.sched === "now"); });
      renderCheckout();
      go("home");
    });

    // حسابي
    $("#accOrders").addEventListener("click", function () { go("orders"); });
    var accFavs = $("#accFavs");
    if (accFavs) accFavs.addEventListener("click", function () {
      state.cuisine = "favs"; state.query = "";
      var si = $("#searchInput"); if (si) si.value = "";
      var sc = $("#searchClear"); if (sc) sc.hidden = true;
      go("home");
      var t = document.getElementById("restoTitle");
      if (t && t.scrollIntoView) t.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("#accSupport").addEventListener("click", function () { go("support"); });
    $("#accAddressBtn").addEventListener("click", function () { $("#areasBackdrop").hidden = false; });
    window.addEventListener("hashchange", render);
  }

  /* جسر بسيط لوحدة حساب العميل (customer.js) */
  window.AF = {
    go: go, toast: toast, money: money,
    restaurantById: restaurantById, findDish: findDish,
    state: state, saveCart: saveCart, updateBadges: updateBadges, renderCart: renderCart,
    read: read, write: write, STORE: STORE, areaLabel: areaLabel,
    renderGreeting: renderGreeting, renderCheckout: renderCheckout,
    setFavs: setFavs, syncFavs: syncFavs, toggleFav: toggleFav, isFav: isFav, renderHome: renderHome,
    setOrders: function (list) { state.orders = list || []; write(STORE.orders, state.orders); }
  };

  function start() {
    // لو فيه تحميل بيانات من قاعدة البيانات، نستناه الأول
    if (window.DATA_READY && typeof window.DATA_READY.then === "function") {
      window.DATA_READY.then(function () { RESTO = window.RESTAURANTS || []; init(); syncFavs(); },
                             function () { init(); syncFavs(); });
    } else {
      init(); syncFavs();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
