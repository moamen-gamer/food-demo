/* ==========================================================================
   لوحة تحكم Alex Food — منطق الواجهة
   ========================================================================== */
(function () {
  "use strict";

  var cfg = window.ADMIN_CONFIG || {};
  var provider = null;
  var providerError = null;
  try { provider = window.AdminData.create(cfg); } catch (e) { providerError = e.message; }

  var state = { restos: [], dishes: [], restoId: null, dishesCache: {} };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function money(n) { return Number(n || 0).toLocaleString("en-US") + " ج.م"; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function assetUrl(u) {
    var v = String(u == null ? "" : u).trim();
    if (!v) return "../assets/img/koshari.svg";
    if (/^(https?:|data:|blob:|\/\/|\.\.?\/|\/)/i.test(v)) return v;
    return "../" + v;
  }
  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2200);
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
    if (provider.currentUser()) openApp();
  }

  function openApp() {
    $("#loginView").hidden = true;
    $("#appView").hidden = false;
    var user = provider.currentUser();
    $("#adminUser").textContent = user ? user.email : "";
    $("#modePill").textContent = provider.mode === "mock" ? "وضع تجريبي" : "Supabase";
    $("#mockBanner").hidden = provider.mode !== "mock";
    loadAll();
  }

  /* ---------------- تحميل ---------------- */
  function loadAll() {
    return Promise.all([provider.listRestaurants(), provider.listAllDishes()])
      .then(function (res) {
        state.restos = res[0] || [];
        state.dishes = res[1] || [];
        renderRestos();
        if (state.restoId) renderDishes();
      })
      .catch(function (e) {
        toast("مشكلة في التحميل: " + e.message);
      });
  }

  /* ---------------- قائمة المطاعم ---------------- */
  function dishesOf(restoId) {
    return state.dishes.filter(function (d) { return d.restaurantId === restoId; });
  }

  function renderRestos() {
    var list = state.restos.slice().sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.name).localeCompare(String(b.name), "ar");
    });
    $("#restoCount").textContent = list.length ? list.length + " مطعم" : "";
    $("#restoListEmpty").hidden = list.length > 0;
    $("#restoList").innerHTML = list.map(function (r) {
      var count = dishesOf(r.id).length;
      return '' +
        '<li class="admin-item' + (r.isOpen === false ? " closed" : "") + '" data-resto="' + esc(r.id) + '">' +
          '<img class="ai-thumb" src="' + esc(assetUrl(r.cover)) + '" alt="">' +
          '<div class="ai-main">' +
            '<span class="ai-title">' + esc(r.name) + "</span>" +
            '<span class="ai-sub">' + esc(r.area || "—") + " · " + esc(r.cuisineLabel || r.cuisine || "") + " · " + count + " صنف</span>" +
            '<span class="ai-sub">توصيل ' + money(r.deliveryFee) + " · أقل طلب " + money(r.minOrder) + "</span>" +
          "</div>" +
          '<span class="pill' + (r.isOpen === false ? " off" : "") + '">' + (r.isOpen === false ? "مقفول" : "مفتوح") + "</span>" +
          '<div class="ai-actions">' +
            '<button class="link-btn" data-act="dishes">الأصناف</button>' +
            '<button class="link-btn" data-act="edit">تعديل</button>' +
            '<button class="link-btn danger" data-act="delete">حذف</button>' +
          "</div>" +
        "</li>";
    }).join("");
  }

  /* ---------------- محرر المطعم ---------------- */
  function blankResto() {
    return {
      id: "", name: "", cuisine: "egyptian", cuisineLabel: "", area: "", cover: "",
      rating: 4.5, deliveryTime: "٢٥–٣٥ دقيقة", deliveryFee: 15, minOrder: 50,
      freeDeliveryOver: 200, whatsappNumber: "", phoneNumber: "", tag: "",
      isOpen: true, sortOrder: state.restos.length
    };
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
    $("#rCoverState").textContent = "";
    showError($("#restoErr"), "");
    $$("#restoForm .field").forEach(function (f) { f.classList.remove("invalid"); });
    $$("#restoForm .err").forEach(function (e) { e.textContent = ""; });
    showSection("restoForm");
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
      sortOrder: Number($("#rSort").value || 0)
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
    var list = dishesOf(state.restoId).sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.name).localeCompare(String(b.name), "ar");
    });
    $("#dishesCount").textContent = list.length ? list.length + " صنف" : "";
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
            '<button class="link-btn" data-act="edit">تعديل</button>' +
            '<button class="link-btn danger" data-act="delete">حذف</button>' +
          "</div>" +
        "</li>";
    }).join("");
  }

  function openDishForm(dish) {
    var d = dish || { id: "", name: "", cat: "", desc: "", price: "", img: "", isAvailable: true, sortOrder: dishesOf(state.restoId).length };
    $("#dishFormTitle").textContent = dish ? "تعديل: " + d.name : "صنف جديد";
    $("#dId").value = d.id || "";
    $("#dName").value = d.name || "";
    $("#dCat").value = d.cat || "";
    $("#dPrice").value = d.price != null ? d.price : "";
    $("#dDesc").value = d.desc || "";
    $("#dImg").value = d.img || "";
    $("#dSort").value = d.sortOrder || 0;
    $("#dAvail").value = d.isAvailable === false ? "0" : "1";
    $("#dImgState").textContent = "";
    showError($("#dishErr"), "");
    $$("#dishForm .err").forEach(function (e) { e.textContent = ""; });
    $$("#dishForm .field").forEach(function (f) { f.classList.remove("invalid"); });
    $("#dishBackdrop").hidden = false;
  }

  /* ---------------- الأقسام ---------------- */
  function showSection(name) {
    $("#restoListView").hidden = name !== "restos";
    $("#restoFormView").hidden = name !== "restoForm";
    $("#dishesView").hidden = name !== "dishes";
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------------- الأحداث ---------------- */
  function wire() {
    $("#loginForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("#loginBtn");
      btn.disabled = true;
      showError($("#loginErr"), "");
      provider.signIn($("#loginEmail").value.trim(), $("#loginPass").value)
        .then(function () { btn.disabled = false; openApp(); })
        .catch(function (err) { btn.disabled = false; showError($("#loginErr"), err.message || "الدخول فشل"); });
    });

    $("#logoutBtn").addEventListener("click", function () {
      provider.signOut().then(function () {
        $("#appView").hidden = true;
        $("#loginView").hidden = false;
        $("#loginPass").value = "";
        state.restos = []; state.dishes = []; state.restoId = null;
      });
    });

    $("#newRestoBtn").addEventListener("click", function () { openRestoForm(null); });
    $("#restoFormBack").addEventListener("click", function () { showSection("restos"); });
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
      if (action === "edit") { openRestoForm(resto); return; }
      if (action === "delete") {
        if (!window.confirm("حذف " + resto.name + " وكل أصنافه؟")) return;
        provider.deleteRestaurant(id).then(function () { toast("اتحذف المطعم"); loadAll(); })
          .catch(function (err) { toast("الحذف فشل: " + err.message); });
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

    $("#dishList").addEventListener("click", function (e) {
      var li = e.target.closest("[data-dish]");
      if (!li) return;
      var id = li.dataset.dish;
      var dish = state.dishes.filter(function (d) { return d.id === id; })[0];
      var act = e.target.closest("[data-act]");
      var action = act ? act.dataset.act : "edit";
      if (action === "edit") { openDishForm(dish); return; }
      if (action === "delete") {
        if (!window.confirm("حذف صنف " + dish.name + "؟")) return;
        provider.deleteDish(id).then(function () { toast("اتحذف الصنف"); loadAll(); })
          .catch(function (err) { toast("الحذف فشل: " + err.message); });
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
      if (!ok) return;

      var dish = {
        id: $("#dId").value || "",
        restaurantId: state.restoId,
        name: name,
        cat: $("#dCat").value.trim() || "منيو",
        price: price,
        desc: $("#dDesc").value.trim(),
        img: $("#dImg").value.trim(),
        sortOrder: Number($("#dSort").value || 0),
        isAvailable: $("#dAvail").value === "1"
      };
      var btn = $("#dishSaveBtn");
      btn.disabled = true;
      provider.saveDish(dish)
        .then(function () {
          btn.disabled = false;
          $("#dishBackdrop").hidden = true;
          toast("اتحفظ الصنف");
          return loadAll();
        })
        .catch(function (err) { btn.disabled = false; showError($("#dishErr"), "الحفظ فشل: " + err.message); });
    });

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
    wireUpload("#rCoverFile", "#rCover", "#rCoverState");
    wireUpload("#dImgFile", "#dImg", "#dImgState");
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
