/* ==========================================================================
   مطعم البركة — منطق الموقع
   السلة والبيانات بتتحفظ في localStorage على المتصفح
   ========================================================================== */
(function () {
  "use strict";

  var C = window.SITE_CONFIG;
  var MENU = window.MENU;
  var CATEGORIES = window.CATEGORIES;

  var VIEWS = ["home", "cart", "checkout", "orders", "support", "account"];
  var STORE = { cart: "abk_cart_v1", customer: "abk_customer_v1", orders: "abk_orders_v1" };

  /* ---------------- أدوات مساعدة ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function money(n) { return Number(n).toLocaleString("en-US") + " ج.م"; }

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* المتصفح قافل التخزين */ }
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

  function itemById(id) {
    for (var i = 0; i < MENU.length; i++) if (MENU[i].id === id) return MENU[i];
    return null;
  }

  /* ---------------- الحالة ---------------- */
  var state = {
    cart: read(STORE.cart, {}),
    customer: read(STORE.customer, {}),
    orders: read(STORE.orders, []),
    category: "all",
    query: "",
    sheetItem: null,
    sheetQty: 1
  };

  function cartLines() {
    return Object.keys(state.cart)
      .filter(function (id) { return state.cart[id] > 0 && itemById(id); })
      .map(function (id) {
        var it = itemById(id);
        var qty = state.cart[id];
        return { id: id, name: it.name, price: it.price, img: it.img, qty: qty, line: it.price * qty };
      });
  }

  function cartCount() {
    return cartLines().reduce(function (s, l) { return s + l.qty; }, 0);
  }

  function totals() {
    var subtotal = cartLines().reduce(function (s, l) { return s + l.line; }, 0);
    var delivery = subtotal === 0 ? 0 : (subtotal >= C.freeDeliveryOver ? 0 : C.deliveryFee);
    return { subtotal: subtotal, delivery: delivery, total: subtotal + delivery };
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
  function currentView() {
    var h = (location.hash || "").replace("#", "");
    return VIEWS.indexOf(h) > -1 ? h : "home";
  }

  function go(view) {
    if (currentView() === view) { renderView(view); }
    else { location.hash = view; }
  }

  function renderView(view) {
    VIEWS.forEach(function (v) {
      var sec = $("#view-" + v);
      if (sec) sec.hidden = v !== view;
    });
    var tabFor = view === "checkout" ? "cart" : view;
    $$(".tab").forEach(function (t) {
      if (t.dataset.tab === tabFor) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    });
    if (view === "cart") renderCart();
    if (view === "checkout") renderCheckout();
    if (view === "orders") renderOrders();
    if (view === "account") renderAccount();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------------- الرئيسية: المنيو ---------------- */
  function renderChips() {
    var wrap = $("#chips");
    wrap.innerHTML = CATEGORIES.map(function (c) {
      var on = c.id === state.category;
      return '<button class="chip" role="tab" data-cat="' + c.id + '" aria-selected="' + on + '">' + c.name + "</button>";
    }).join("");
  }

  function filteredMenu() {
    var q = norm(state.query);
    return MENU.filter(function (it) {
      var okCat = state.category === "all" || it.cat === state.category;
      if (!okCat) return false;
      if (!q) return true;
      var catName = (CATEGORIES.filter(function (c) { return c.id === it.cat; })[0] || {}).name || "";
      return norm(it.name + " " + it.desc + " " + catName).indexOf(q) > -1;
    });
  }

  function renderMenu() {
    var list = filteredMenu();
    var grid = $("#menuGrid");
    grid.innerHTML = list.map(function (it) {
      return '' +
        '<article class="card" data-id="' + it.id + '">' +
          '<div class="card-media">' +
            '<img src="' + it.img + '" alt="' + it.name + '" loading="lazy" width="300" height="220">' +
            (it.tag ? '<span class="tag">' + it.tag + "</span>" : "") +
          "</div>" +
          '<div class="card-body">' +
            '<h3 class="card-name">' + it.name + "</h3>" +
            '<p class="card-desc">' + it.desc + "</p>" +
            '<div class="card-foot">' +
              '<span class="price">' + money(it.price).replace(" ج.م", "<small>ج.م</small>") + "</span>" +
              '<button class="add-btn" data-add="' + it.id + '" aria-label="أضف ' + it.name + ' للسلة">' +
                '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' +
              "</button>" +
            "</div>" +
          "</div>" +
        "</article>";
    }).join("");

    $("#menuEmpty").hidden = list.length > 0;
    $("#menuCount").textContent = list.length ? list.length + " صنف" : "";
    $("#menuTitle").textContent = state.query ? "نتايج البحث" : (state.category === "all" ? "المنيو" : (CATEGORIES.filter(function (c) { return c.id === state.category; })[0] || {}).name);
  }

  /* ---------------- السلة ---------------- */
  function renderCart() {
    var lines = cartLines();
    var empty = lines.length === 0;
    $("#cartEmpty").hidden = !empty;
    $("#cartBody").hidden = empty;
    $("#clearCartBtn").hidden = empty;

    var list = $("#cartList");
    list.innerHTML = lines.map(function (l) {
      return '' +
        '<li class="cart-item" data-id="' + l.id + '">' +
          '<img src="' + l.img + '" alt="' + l.name + '" width="62" height="62">' +
          '<div class="ci-main">' +
            '<span class="ci-name">' + l.name + "</span>" +
            '<span class="ci-unit">' + money(l.price) + (l.qty > 1 ? " للقطعة" : "") + "</span>" +
            '<div class="stepper">' +
              '<button data-dec="' + l.id + '" aria-label="تقليل ' + l.name + '">−</button>' +
              "<span>" + l.qty + "</span>" +
              '<button data-inc="' + l.id + '" aria-label="زيادة ' + l.name + '">+</button>' +
            "</div>" +
          "</div>" +
          '<div class="ci-side">' +
            '<span class="ci-total">' + money(l.line) + "</span>" +
            '<button class="remove-btn" data-remove="' + l.id + '" aria-label="احذف ' + l.name + ' من السلة">' +
              '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/></svg>' +
            "</button>" +
          "</div>" +
        "</li>";
    }).join("");

    var t = totals();
    $("#sumSubtotal").textContent = money(t.subtotal);
    $("#sumDelivery").innerHTML = t.delivery === 0 ? '<span class="free">مجاني</span>' : money(t.delivery);
    $("#sumTotal").textContent = money(t.total);

    var below = t.subtotal < C.minOrder;
    var hint = $("#minOrderHint");
    hint.hidden = !below;
    hint.className = "hint warn";
    hint.textContent = below ? "أقل قيمة للطلب " + money(C.minOrder) + " — زوّد أصناف بقيمة " + money(C.minOrder - t.subtotal) + " كمان." : "";
    $("#goCheckoutBtn").disabled = below || empty;
  }

  function addToCart(id, qty) {
    if (!itemById(id)) return;
    state.cart[id] = (state.cart[id] || 0) + (qty || 1);
    saveCart();
    updateBadges();
    renderCart();
    toast("تمت إضافة " + itemById(id).name + " للسلة");
  }

  function setQty(id, qty) {
    if (qty <= 0) delete state.cart[id];
    else state.cart[id] = qty;
    saveCart();
    updateBadges();
    renderCart();
  }

  function updateBadges() {
    var n = cartCount();
    [["#cartBadge"], ["#tabCartBadge"]].forEach(function (pair) {
      var el = $(pair[0]);
      if (!el) return;
      el.textContent = n;
      el.hidden = n === 0;
    });
  }

  /* ---------------- إتمام الطلب ---------------- */
  function renderCheckout() {
    var lines = cartLines();
    var t = totals();
    $("#checkoutItems").innerHTML = lines.map(function (l) {
      return '<li><span>' + l.name + ' <span class="q">× ' + l.qty + "</span></span><span>" + money(l.line) + "</span></li>";
    }).join("") || '<li><span>السلة فاضية</span></li>';
    $("#coSubtotal").textContent = money(t.subtotal);
    $("#coDelivery").innerHTML = t.delivery === 0 ? '<span class="free">مجاني</span>' : money(t.delivery);
    $("#coTotal").textContent = money(t.total);
    $("#waNote").hidden = !C.isPlaceholderNumber;

    var cust = state.customer || {};
    if (cust.name && !$("#fName").value) $("#fName").value = cust.name;
    if (cust.phone && !$("#fPhone").value) $("#fPhone").value = cust.phone;
    if (cust.address && !$("#fAddress").value) $("#fAddress").value = cust.address;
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

  function buildOrderMessage(order) {
    var lines = [];
    lines.push("طلب جديد من " + C.brandName);
    lines.push("-----------------------------");
    lines.push("الاسم: " + order.name);
    lines.push("الموبايل: " + order.phone);
    lines.push("العنوان: " + order.address);
    if (order.notes) lines.push("ملاحظات: " + order.notes);
    lines.push("-----------------------------");
    order.items.forEach(function (l) {
      lines.push(l.qty + " × " + l.name + " = " + money(l.line));
    });
    lines.push("-----------------------------");
    lines.push("المجموع: " + money(order.subtotal));
    lines.push("التوصيل: " + (order.delivery === 0 ? "مجاني" : money(order.delivery)));
    lines.push("الإجمالي المطلوب: " + money(order.total));
    lines.push("وقت الطلب: " + order.dateLabel);
    lines.push("رقم الطلب: " + order.number);
    return lines.join("\n");
  }

  function whatsappNumber() { return String(C.whatsappNumber).replace(/[^\d]/g, ""); }

  function buildWaLink(text) {
    return "https://wa.me/" + whatsappNumber() + "?text=" + encodeURIComponent(text);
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
    if (!lines.length) { toast("السلة فاضية — اختار أكلك الأول"); go("cart"); return; }
    if (!validateForm()) { toast("كمّل البيانات الناقصة"); return; }

    var t = totals();
    var now = new Date();
    var order = {
      number: String(now.getTime()).slice(-5),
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
      status: "بانتظار التأكيد"
    };

    var message = buildOrderMessage(order);
    var link = buildWaLink(message);

    // نحفظ بيانات العميل عشان الطلب الجاي يتملى لوحده
    state.customer = { name: order.name, phone: order.phone, address: order.address };
    write(STORE.customer, state.customer);

    // نحفظ الطلب في "طلباتي" (على الجهاز بس)
    state.orders.unshift({
      number: order.number, iso: order.iso, dateLabel: order.dateLabel,
      items: order.items.map(function (l) { return { name: l.name, qty: l.qty, line: l.line }; }),
      total: order.total, status: order.status
    });
    state.orders = state.orders.slice(0, 10);
    write(STORE.orders, state.orders);

    // فتح واتساب بالرسالة الجاهزة
    $("#openWaBtn").href = link;
    var win = window.open(link, "_blank");
    $("#orderDone").hidden = false;
    $("#checkoutForm").hidden = true;
    hideToast();
    if (!win) toast("لو واتساب مفتحش، اضغط زرار فتح واتساب");

    // السلة بتتفضى بعد تجهيز الطلب
    state.cart = {};
    saveCart();
    updateBadges();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function copyOrder() {
    var lines = cartLines();
    if (!lines.length) { toast("السلة فاضية"); return; }
    var t = totals();
    var order = {
      name: $("#fName").value.trim() || "—",
      phone: $("#fPhone").value.trim() || "—",
      address: $("#fAddress").value.trim() || "—",
      notes: $("#fNotes").value.trim(),
      items: lines, subtotal: t.subtotal, delivery: t.delivery, total: t.total,
      dateLabel: orderDateLabel(new Date()),
      number: String(Date.now()).slice(-5)
    };
    var text = buildOrderMessage(order);
    function done() { toast("تم نسخ تفاصيل الطلب"); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (err) { toast("مقدرناش ننسخ — انسخ الرسالة يدوي"); }
      document.body.removeChild(ta);
    }
  }

  /* ---------------- طلباتي ---------------- */
  function renderOrders() {
    var list = state.orders || [];
    $("#ordersEmpty").hidden = list.length > 0;
    $("#ordersList").innerHTML = list.map(function (o) {
      return '' +
        '<li class="order-card">' +
          '<div class="order-top">' +
            '<span class="order-id">طلب رقم <span dir="ltr">' + o.number + "</span></span>" +
            '<span class="order-status">' + o.status + "</span>" +
          "</div>" +
          '<div class="order-meta">' + o.dateLabel + "</div>" +
          '<div class="order-items">' + o.items.map(function (i) { return i.qty + " × " + i.name; }).join(" · ") + "</div>" +
          '<div class="order-total">الإجمالي: ' + money(o.total) + "</div>" +
        "</li>";
    }).join("");
  }

  /* ---------------- حسابي ---------------- */
  function renderAccount() {
    var c = state.customer || {};
    $("#accName").textContent = c.name || "زائر";
    $("#accPhone").textContent = c.phone || "لسه مسجلتش بياناتك";
    $("#accAddress").textContent = c.address || "";
  }

  /* ---------------- نافذة الصنف ---------------- */
  function openSheet(id) {
    var it = itemById(id);
    if (!it) return;
    state.sheetItem = it;
    state.sheetQty = 1;
    $("#sheetImg").src = it.img;
    $("#sheetImg").alt = it.name;
    $("#sheetName").textContent = it.name;
    $("#sheetDesc").textContent = it.desc;
    $("#sheetQty").textContent = "1";
    $("#sheetPrice").textContent = money(it.price);
    $("#sheetBackdrop").hidden = false;
  }
  function closeSheet() { $("#sheetBackdrop").hidden = true; state.sheetItem = null; }

  function syncSheetPrice() {
    if (!state.sheetItem) return;
    $("#sheetQty").textContent = state.sheetQty;
    $("#sheetPrice").textContent = money(state.sheetItem.price * state.sheetQty);
  }

  /* ---------------- التهيئة ---------------- */
  function init() {
    // بيانات العلامة من ملف الإعدادات
    $$("[data-brand]").forEach(function (el) { el.textContent = C.brandName; });
    $$("[data-tagline]").forEach(function (el) { el.textContent = C.brandTagline; });
    document.title = C.brandName + " — اطلب أونلاين";
    $("#promoStripText").textContent = "توصيل مجاني للطلبات فوق " + money(C.freeDeliveryOver);
    $("#heroTime").textContent = C.deliveryTime;
    $("#addressValue").textContent = "البيت · " + C.address;
    $("#supportPhoneNum").textContent = C.phoneNumber;
    $("#supportPhone").href = "tel:" + String(C.phoneNumber).replace(/[^\d+]/g, "");
    $("#supportHours").textContent = C.workingHours;
    $("#supportAddress").textContent = C.address;
    $("#faqAreas").textContent = C.deliveryAreas.join("، ");
    $("#supportWa").href = buildWaLink("مرحبًا " + C.brandName + "، عندي سؤال بخصوص طلب.");
    $("#aboutBrand").textContent = C.brandName;
    $("#areasFee").textContent = money(C.deliveryFee);
    $("#areasFree").textContent = money(C.freeDeliveryOver);
    $("#areasList").innerHTML = C.deliveryAreas.map(function (a) { return "<li>" + a + "</li>"; }).join("");

    renderChips();
    renderMenu();
    updateBadges();
    renderCart();
    renderCheckout();
    renderOrders();
    renderAccount();
    renderView(currentView());

    // البحث
    var search = $("#searchInput");
    search.addEventListener("input", function () {
      state.query = search.value;
      $("#searchClear").hidden = !state.query;
      renderMenu();
    });
    $("#searchClear").addEventListener("click", function () {
      search.value = ""; state.query = ""; $("#searchClear").hidden = true; renderMenu(); search.focus();
    });

    // الأقسام
    $("#chips").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-cat]");
      if (!btn) return;
      state.category = btn.dataset.cat;
      renderChips();
      renderMenu();
      var chips = $("#chips");
      var active = $('[data-cat="' + state.category + '"]', chips);
      if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    });

    $("#resetFilters").addEventListener("click", function () {
      state.query = ""; state.category = "all"; $("#searchInput").value = ""; $("#searchClear").hidden = true;
      renderChips(); renderMenu();
    });

    // كروت المنيو: إضافة سريعة أو فتح التفاصيل
    $("#menuGrid").addEventListener("click", function (e) {
      var add = e.target.closest("[data-add]");
      if (add) { e.stopPropagation(); addToCart(add.dataset.add, 1); return; }
      var card = e.target.closest(".card");
      if (card) openSheet(card.dataset.id);
    });

    // السلة
    $("#cartList").addEventListener("click", function (e) {
      var inc = e.target.closest("[data-inc]");
      var dec = e.target.closest("[data-dec]");
      var rem = e.target.closest("[data-remove]");
      if (inc) setQty(inc.dataset.inc, (state.cart[inc.dataset.inc] || 0) + 1);
      else if (dec) setQty(dec.dataset.dec, (state.cart[dec.dataset.dec] || 0) - 1);
      else if (rem) { setQty(rem.dataset.remove, 0); toast("اتشال من السلة"); }
    });
    $("#clearCartBtn").addEventListener("click", function () {
      state.cart = {}; saveCart(); updateBadges(); renderCart(); toast("السلة اتفضّت");
    });
    $("#goMenuBtn").addEventListener("click", function () { go("home"); });
    $("#ordersGoMenu").addEventListener("click", function () { go("home"); });
    $("#goCheckoutBtn").addEventListener("click", function () { go("checkout"); });
    $("#checkoutBack").addEventListener("click", function () { go("cart"); });

    // شريط التنقل + أيقونة السلة
    $$(".tab").forEach(function (t) {
      t.addEventListener("click", function () { go(t.dataset.tab); });
    });
    $("#headerCartBtn").addEventListener("click", function () { go("cart"); });
    $("#heroCta").addEventListener("click", function () {
      $("#menuTitle").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("#addressRow").addEventListener("click", function () { $("#areasBackdrop").hidden = false; });
    $("#areasClose").addEventListener("click", function () { $("#areasBackdrop").hidden = true; });
    $("#areasBackdrop").addEventListener("click", function (e) {
      if (e.target === $("#areasBackdrop")) $("#areasBackdrop").hidden = true;
    });

    // نافذة الصنف
    $("#sheetClose").addEventListener("click", closeSheet);
    $("#sheetBackdrop").addEventListener("click", function (e) {
      if (e.target === $("#sheetBackdrop")) closeSheet();
    });
    $("#sheetPlus").addEventListener("click", function () { state.sheetQty += 1; syncSheetPrice(); });
    $("#sheetMinus").addEventListener("click", function () { state.sheetQty = Math.max(1, state.sheetQty - 1); syncSheetPrice(); });
    $("#sheetAdd").addEventListener("click", function () {
      if (!state.sheetItem) return;
      addToCart(state.sheetItem.id, state.sheetQty);
      closeSheet();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeSheet(); $("#areasBackdrop").hidden = true; }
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
    $("#copyOrderBtn").addEventListener("click", copyOrder);
    $("#newOrderBtn").addEventListener("click", function () {
      $("#orderDone").hidden = true;
      $("#checkoutForm").hidden = false;
      $("#checkoutForm").reset();
      renderCheckout();
      go("home");
    });

    // حسابي
    $("#accOrders").addEventListener("click", function () { go("orders"); });
    $("#accSupport").addEventListener("click", function () { go("support"); });
    $("#accAddressBtn").addEventListener("click", function () { $("#areasBackdrop").hidden = false; });
    $("#accClear").addEventListener("click", function () {
      state.cart = {}; state.customer = {}; state.orders = [];
      try {
        localStorage.removeItem(STORE.cart);
        localStorage.removeItem(STORE.customer);
        localStorage.removeItem(STORE.orders);
      } catch (e) {}
      updateBadges(); renderCart(); renderOrders(); renderAccount();
      toast("اتمسحت البيانات المحفوظة");
    });

    window.addEventListener("hashchange", function () { renderView(currentView()); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
