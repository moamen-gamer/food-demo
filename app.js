/* ==========================================================================
   Alex Food — منطق الموقع (منصة مطاعم)
   كل البيانات في restaurants.js. السلة والطلبات بتتحفظ في localStorage.
   السلة بتشتغل مع مطعم واحد في المرة: { restaurantId, items: { dishId: qty } }
   ========================================================================== */
(function () {
  "use strict";

  var C = window.SITE_CONFIG;
  var RESTO = window.RESTAURANTS || [];
  var CUISINES = window.CUISINES || [{ id: "all", name: "الكل" }];

  var VIEWS = ["home", "restaurant", "cart", "checkout", "orders", "support", "account"];
  var STORE = { cart: "af_cart_v2", customer: "af_customer_v1", orders: "af_orders_v2" };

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
    orders: read(STORE.orders, []),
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
      .map(function (id) {
        var dish = null;
        for (var i = 0; i < r.dishes.length; i++) if (r.dishes[i].id === id) dish = r.dishes[i];
        if (!dish) return null;
        var qty = state.cart.items[id];
        return { id: id, name: dish.name, price: dish.price, img: dish.img, qty: qty, line: dish.price * qty };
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
    var delivery = (freeOver && subtotal >= freeOver) ? 0 : Number(r.deliveryFee || 0);
    return {
      subtotal: subtotal, delivery: delivery, total: subtotal + delivery,
      fee: Number(r.deliveryFee || 0), freeOver: freeOver, minOrder: Number(r.minOrder || 0)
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

    var tabFor = (route.view === "checkout") ? "cart" : (route.view === "restaurant" ? "home" : route.view);
    $$(".tab").forEach(function (t) {
      if (t.dataset.tab === tabFor) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    });

    if (route.view === "home") renderHome();
    if (route.view === "restaurant") renderRestaurant(route.param);
    if (route.view === "cart") renderCart();
    if (route.view === "checkout") renderCheckout();
    if (route.view === "orders") renderOrders();
    if (route.view === "account") renderAccount();

    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------------- الرئيسية: المطاعم ---------------- */
  function renderChips() {
    $("#chips").innerHTML = CUISINES.map(function (c) {
      var on = c.id === state.cuisine;
      return '<button class="chip" role="tab" data-cuisine="' + c.id + '" aria-selected="' + on + '">' + c.name + "</button>";
    }).join("");
  }

  function dishMatches(resto, q) {
    var hits = [];
    resto.dishes.forEach(function (d) {
      if (norm(d.name + " " + d.desc + " " + d.cat).indexOf(q) > -1) hits.push(d);
    });
    return hits;
  }

  function filteredRestaurants() {
    var q = norm(state.query);
    var out = [];
    RESTO.forEach(function (r) {
      if (state.cuisine !== "all" && r.cuisine !== state.cuisine) return;
      if (!q) { out.push({ resto: r, dishes: [] }); return; }
      var selfMatch = norm(r.name + " " + r.cuisineLabel + " " + r.area).indexOf(q) > -1;
      var hits = dishMatches(r, q);
      if (selfMatch || hits.length) out.push({ resto: r, dishes: hits.slice(0, 3) });
    });
    return out;
  }

  function restoCard(entry) {
    var r = entry.resto;
    var chips = entry.dishes.map(function (d) {
      return '<button class="dish-hit" data-open-dish="' + d.id + '">' + d.name + " · " + money(d.price) + "</button>";
    }).join("");
    return '' +
      '<article class="resto-card" data-resto="' + r.id + '">' +
        '<div class="resto-cover">' +
          '<img src="' + r.cover + '" alt="' + r.name + '" loading="lazy" width="800" height="420">' +
          '<span class="resto-rating">' + Number(r.rating).toFixed(1) + " ★</span>" +
          (r.tag ? '<span class="resto-tag">' + r.tag + "</span>" : "") +
        "</div>" +
        '<div class="resto-body">' +
          '<h3 class="resto-name">' + r.name + "</h3>" +
          '<p class="resto-cuisine">' + r.cuisineLabel + " · " + r.area + "</p>" +
          '<div class="resto-meta">' +
            "<span>" + r.deliveryTime + "</span>" +
            "<span>توصيل " + money(r.deliveryFee) + "</span>" +
            "<span>أقل طلب " + money(r.minOrder) + "</span>" +
          "</div>" +
          (chips ? '<div class="dish-hits">' + chips + "</div>" : "") +
        "</div>" +
      "</article>";
  }

  function renderHome() {
    var list = filteredRestaurants();
    $("#restoList").innerHTML = list.map(restoCard).join("");
    $("#restoEmpty").hidden = list.length > 0;
    $("#restoCount").textContent = list.length ? list.length + " مطعم" : "";
    $("#restoTitle").textContent = state.query
      ? "نتايج البحث"
      : (state.cuisine === "all" ? "المطاعم" : ((CUISINES.filter(function (c) { return c.id === state.cuisine; })[0] || {}).name || "المطاعم"));
  }

  /* ---------------- صفحة المطعم ---------------- */
  function renderRestaurant(id) {
    var r = restaurantById(id);
    if (!r) return;
    state.openResto = id;

    $("#restoCover").src = r.cover;
    $("#restoCover").alt = r.name;
    $("#restoName").textContent = r.name;
    $("#restoCuisine").textContent = r.cuisineLabel + " · " + r.area;
    $("#restoStats").innerHTML =
      '<span class="stat"><strong>' + Number(r.rating).toFixed(1) + " ★</strong><small>التقييم</small></span>" +
      '<span class="stat"><strong>' + r.deliveryTime + "</strong><small>وقت التوصيل</small></span>" +
      '<span class="stat"><strong>' + money(r.deliveryFee) + "</strong><small>التوصيل</small></span>" +
      '<span class="stat"><strong>' + money(r.minOrder) + "</strong><small>أقل طلب</small></span>";

    var note = $("#restoPlaceholder");
    if (isPlaceholderNumber(r.whatsappNumber)) {
      note.hidden = false;
      note.textContent = "لسه مفيش رقم واتساب للمطعم ده، فالطلبات مش هتوصله لحد ما الرقم يتحدد.";
    } else {
      note.hidden = true;
    }

    // تجميع الأصناف تحت أقسامها بترتيب ظهورها في البيانات
    var groups = [];
    r.dishes.forEach(function (d) {
      var g = groups.filter(function (x) { return x.cat === d.cat; })[0];
      if (!g) { g = { cat: d.cat, dishes: [] }; groups.push(g); }
      g.dishes.push(d);
    });

    $("#restoMenu").innerHTML = groups.map(function (g) {
      return '' +
        '<div class="menu-group">' +
          '<div class="section-head"><h2>' + g.cat + '</h2><span class="count">' + g.dishes.length + " صنف</span></div>" +
          '<div class="grid">' + g.dishes.map(dishCard).join("") + "</div>" +
        "</div>";
    }).join("");
  }

  function dishCard(d) {
    return '' +
      '<article class="card" data-dish="' + d.id + '" id="dish-' + d.id + '">' +
        '<div class="card-media">' +
          '<img src="' + d.img + '" alt="' + d.name + '" loading="lazy" width="300" height="220">' +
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

    var below = t.subtotal < t.minOrder;
    var hint = $("#minOrderHint");
    hint.hidden = !below;
    hint.className = "hint warn";
    hint.textContent = below
      ? "أقل قيمة للطلب من " + r.name + " هي " + money(t.minOrder) + " — زوّد بقيمة " + money(t.minOrder - t.subtotal) + " كمان."
      : "";
    $("#goCheckoutBtn").disabled = below || empty;
  }

  function addToCart(dishId, qty) {
    var hit = findDish(dishId);
    if (!hit) return;
    var r = hit.resto;
    var n = qty || 1;

    // مطعم مختلف والسلة فيها حاجة؟ نسأل الأول
    if (state.cart.restaurantId && state.cart.restaurantId !== r.id && cartLines().length) {
      openSwitch(hit.resto, dishId, n);
      return;
    }

    if (state.cart.restaurantId !== r.id) {
      state.cart = { restaurantId: r.id, items: {} };
    }
    state.cart.items[dishId] = (state.cart.items[dishId] || 0) + n;
    saveCart();
    updateBadges();
    if (parseHash().view === "cart") renderCart();
    toast("تمت إضافة " + hit.dish.name + " من " + r.name);
  }

  function setQty(dishId, qty) {
    if (!state.cart.restaurantId) return;
    if (qty <= 0) delete state.cart.items[dishId];
    else state.cart.items[dishId] = qty;
    if (!Object.keys(state.cart.items).length) {
      state.cart = { restaurantId: null, items: {} };
    }
    saveCart();
    updateBadges();
    renderCart();
  }

  function updateBadges() {
    var n = cartCount();
    ["#cartBadge", "#tabCartBadge"].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      el.textContent = n;
      el.hidden = n === 0;
    });
  }

  /* ---------------- نافذة تغيير المطعم ---------------- */
  function openSwitch(newResto, dishId, qty) {
    var old = cartResto();
    state.pendingAdd = { dishId: dishId, qty: qty };
    $("#switchDesc").textContent =
      "السلة فيها أصناف من " + (old ? old.name : "مطعم تاني") + ". لو كمّلت هتمسحها وتضيف من " + newResto.name + ".";
    $("#switchBackdrop").hidden = false;
  }
  function closeSwitch() {
    $("#switchBackdrop").hidden = true;
    state.pendingAdd = null;
  }

  /* ---------------- إتمام الطلب ---------------- */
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
    $("#waNote").hidden = !(r && isPlaceholderNumber(r.whatsappNumber));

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
    lines.push("طلب جديد من " + C.brandName + " — " + order.restaurantName);
    lines.push("-----------------------------");
    lines.push("المطعم: " + order.restaurantName);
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
      total: order.total
    };
    var items = order.items.map(function (l) {
      return {
        order_id: orderId,
        dish_id: l.id || null,
        name: l.name,
        price: Number(l.price || 0),
        qty: Number(l.qty || 1)
      };
    });
    function post(path, payload) {
      return fetch(base + path, {
        method: "POST",
        headers: {
          "apikey": cfg.supabaseAnonKey,
          "Authorization": "Bearer " + cfg.supabaseAnonKey,
          "Content-Type": "application/json",
          "Prefer": "return=minimal"
        },
        body: JSON.stringify(payload)
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return true;
      });
    }
    var req = post("/rest/v1/orders", head)
      .then(function () { return post("/rest/v1/order_items", items); })
      .then(function () { return "saved"; });
    var timeout = new Promise(function (resolve) {
      setTimeout(function () { resolve("timeout"); }, 7000);
    });
    return Promise.race([req, timeout]).catch(function () { return "failed"; });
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

    var t = totals();
    if (t.subtotal < t.minOrder) {
      toast("أقل قيمة للطلب من " + r.name + " هي " + money(t.minOrder));
      go("cart");
      return;
    }
    if (!validateForm()) { toast("كمّل البيانات الناقصة"); return; }

    var now = new Date();
    var order = {
      number: String(now.getTime()).slice(-5),
      restaurantId: r.id,
      restaurantName: r.name,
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
    // كل مطعم له رقم واتساب خاص بيه
    var link = buildWaLink(r.whatsappNumber, message);

    state.customer = { name: order.name, phone: order.phone, address: order.address };
    write(STORE.customer, state.customer);

    state.orders.unshift({
      number: order.number, iso: order.iso, dateLabel: order.dateLabel,
      restaurantName: order.restaurantName,
      items: order.items.map(function (l) { return { name: l.name, qty: l.qty, line: l.line }; }),
      total: order.total, status: order.status
    });
    state.orders = state.orders.slice(0, 10);
    write(STORE.orders, state.orders);

    $("#openWaBtn").href = link;
    $("#orderDone").hidden = false;
    $("#checkoutForm").hidden = true;
    hideToast();
    var savedNote = $("#orderSavedNote");
    if (savedNote) { savedNote.textContent = "بنسجل طلبك..."; savedNote.hidden = false; }
    saveOrderToDb(order).then(function (result) {
      if (savedNote) {
        if (result === "saved") { savedNote.textContent = "تم تسجيل الطلب رقم #" + order.number + " عند المطعم."; }
        else if (result === "local") { savedNote.hidden = true; }
        else { savedNote.textContent = "مقدرناش نسجل الطلب في النظام، بس تقدر تبعته على واتساب عادي."; }
      }
      var win = window.open(link, "_blank");
      if (!win) toast("لو واتساب مفتحش، اضغط زرار فتح واتساب");
    });

    state.cart = { restaurantId: null, items: {} };
    saveCart();
    updateBadges();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function copyOrder() {
    var lines = cartLines();
    var r = cartResto();
    if (!lines.length || !r) { toast("السلة فاضية"); return; }
    var t = totals();
    var order = {
      restaurantName: r.name,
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
          (o.restaurantName ? '<div class="order-resto">' + o.restaurantName + "</div>" : "") +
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
  function openSheet(dishId) {
    var hit = findDish(dishId);
    if (!hit) return;
    state.sheet = hit;
    state.sheetQty = 1;
    $("#sheetImg").src = hit.dish.img;
    $("#sheetImg").alt = hit.dish.name;
    $("#sheetName").textContent = hit.dish.name;
    $("#sheetDesc").textContent = hit.dish.desc + " — من " + hit.resto.name;
    $("#sheetQty").textContent = "1";
    $("#sheetPrice").textContent = money(hit.dish.price);
    $("#sheetBackdrop").hidden = false;
  }
  function closeSheet() { $("#sheetBackdrop").hidden = true; state.sheet = null; }

  function syncSheetPrice() {
    if (!state.sheet) return;
    $("#sheetQty").textContent = state.sheetQty;
    $("#sheetPrice").textContent = money(state.sheet.dish.price * state.sheetQty);
  }

  /* ---------------- التهيئة ---------------- */
  function init() {
    $$("[data-brand]").forEach(function (el) { el.textContent = C.brandName; });
    $$("[data-tagline]").forEach(function (el) { el.textContent = C.brandTagline; });
    document.title = C.brandName + " — اطلب من مطاعم إسكندرية";

    $("#promoStripText").textContent = RESTO.length + " مطاعم في إسكندرية — توصيل للبيت";
    $("#addressValue").textContent = "البيت · " + C.address;
    $("#supportPhoneNum").textContent = C.phoneNumber;
    $("#supportPhone").href = "tel:" + String(C.phoneNumber).replace(/[^\d+]/g, "");
    $("#supportHours").textContent = C.workingHours;
    $("#supportAddress").textContent = C.deliveryAreas.join("، ");
    $("#faqAreas").textContent = C.deliveryAreas.join("، ");
    $("#supportWa").href = buildWaLink(C.whatsappNumber, "مرحبًا " + C.brandName + "، عندي سؤال بخصوص طلب.");
    $("#aboutBrand").textContent = C.brandName;
    $("#areasList").innerHTML = C.deliveryAreas.map(function (a) { return "<li>" + a + "</li>"; }).join("");

    renderChips();
    updateBadges();
    render();
    renderCart();
    renderCheckout();
    renderOrders();
    renderAccount();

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

    // شرائح الأقسام
    $("#chips").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-cuisine]");
      if (!btn) return;
      state.cuisine = btn.dataset.cuisine;
      renderChips();
      renderHome();
      var active = $('[data-cuisine="' + state.cuisine + '"]', $("#chips"));
      if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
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
      var card = e.target.closest("[data-resto]");
      if (card) go("restaurant", card.dataset.resto);
    });

    // صفحة المطعم
    $("#restoBack").addEventListener("click", function () { go("home"); });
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
    $("#heroCta").addEventListener("click", function () {
      $("#restoTitle").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("#addressRow").addEventListener("click", function () { $("#areasBackdrop").hidden = false; });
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
      if (pending) addToCart(pending.dishId, pending.qty);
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
      closeSheet();
      addToCart(dishId, qty);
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
    var adminEntry = $("#adminEntry");
    if (adminEntry) adminEntry.addEventListener("click", function () { location.href = "admin/"; });
    $("#accAddressBtn").addEventListener("click", function () { $("#areasBackdrop").hidden = false; });
    $("#accClear").addEventListener("click", function () {
      state.cart = { restaurantId: null, items: {} };
      state.customer = {};
      state.orders = [];
      try {
        localStorage.removeItem(STORE.cart);
        localStorage.removeItem(STORE.customer);
        localStorage.removeItem(STORE.orders);
      } catch (e) {}
      updateBadges(); renderCart(); renderOrders(); renderAccount();
      toast("اتمسحت البيانات المحفوظة");
    });

    window.addEventListener("hashchange", render);
  }

  function start() {
    // لو فيه تحميل بيانات من قاعدة البيانات، نستناه الأول
    if (window.DATA_READY && typeof window.DATA_READY.then === "function") {
      window.DATA_READY.then(function () { RESTO = window.RESTAURANTS || []; init(); },
                             function () { init(); });
    } else {
      init();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
