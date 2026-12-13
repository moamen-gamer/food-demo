/* ==========================================================================
   طبقة الوصول للبيانات — نسختين ورا نفس الشكل:
   - mock: كل حاجة على المتصفح (localStorage)، بتتبدأ من restaurants.js
   - supabase: PostgREST + Supabase Auth + Storage
   الواجهة اللي اللوحة بتستخدمها واحدة، فتبديل المزوّد تغيير إعداد وبس.

   شكل البيانات اللي برّه = نفس شكل restaurants.js بالظبط:
   مطعم: { id, name, cuisine, cuisineLabel, area, cover, rating, deliveryTime,
           deliveryFee, minOrder, freeDeliveryOver, whatsappNumber, phoneNumber,
           tag, isOpen, sortOrder }
   صنف:  { id, restaurantId, name, desc, price, cat, img, isAvailable, sortOrder }
   ========================================================================== */
(function () {
  "use strict";

  var MOCK_KEY = "af_admin_data_v1";
  var SESSION_KEY = "af_admin_session_v1";
  var MOCK_PASS_KEY = "af_admin_mock_pass_v1";

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function uid(prefix) {
    return (prefix || "id") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  }

  /* ---------- تحويل بين شكل الموقع وشكل جدول Supabase ---------- */
  function restoToRow(r) {
    return {
      id: r.id,
      name: r.name,
      cuisine: r.cuisine || "other",
      cuisine_label: r.cuisineLabel || r.cuisine || "",
      area: r.area || "",
      cover: r.cover || "",
      rating: Number(r.rating || 0),
      delivery_time: r.deliveryTime || "",
      delivery_fee: Number(r.deliveryFee || 0),
      min_order: Number(r.minOrder || 0),
      free_delivery_over: Number(r.freeDeliveryOver || 0),
      whatsapp_number: String(r.whatsappNumber || ""),
      phone_number: r.phoneNumber || "",
      tag: r.tag || "",
      is_open: r.isOpen !== false,
      sort_order: Number(r.sortOrder || 0),
      owner_id: r.ownerId || null,
      delivery_areas: Array.isArray(r.areas) ? r.areas : [],
      area_fees: (r.areaFees && typeof r.areaFees === "object") ? r.areaFees : {},
      open_time: r.openTime ? r.openTime : null,
      close_time: r.closeTime ? r.closeTime : null,
      closed_days: Array.isArray(r.closedDays) ? r.closedDays : [],
      commission_rate: (r.commissionRate != null && r.commissionRate !== "") ? Number(r.commissionRate) : undefined
    };
  }
  function restoFromRow(w) {
    return {
      id: w.id,
      name: w.name,
      cuisine: w.cuisine,
      cuisineLabel: w.cuisine_label || w.cuisine,
      area: w.area,
      cover: w.cover,
      rating: w.rating,
      deliveryTime: w.delivery_time,
      deliveryFee: w.delivery_fee,
      minOrder: w.min_order,
      freeDeliveryOver: w.free_delivery_over,
      whatsappNumber: w.whatsapp_number,
      phoneNumber: w.phone_number,
      tag: w.tag || "",
      isOpen: w.is_open !== false,
      hasOwnCourier: !!w.has_own_courier,
      openTime: w.open_time ? String(w.open_time).slice(0,5) : "",
      closeTime: w.close_time ? String(w.close_time).slice(0,5) : "",
      closedDays: Array.isArray(w.closed_days) ? w.closed_days.map(Number) : [],
      sortOrder: w.sort_order || 0,
      ownerId: w.owner_id || "",
      ownerEmail: w.owner_email || "",
      areas: Array.isArray(w.delivery_areas) ? w.delivery_areas : [],
      areaFees: (w.area_fees && typeof w.area_fees === "object") ? w.area_fees : {}
    };
  }
  function dishToRow(d) {
    return {
      id: d.id,
      restaurant_id: d.restaurantId,
      name: d.name,
      description: d.desc || "",
      price: Number(d.price || 0),
      category: d.cat || "",
      image: d.img || "",
      is_available: d.isAvailable !== false,
      sort_order: Number(d.sortOrder || 0),
      option_groups: Array.isArray(d.options) ? d.options : []
    };
  }
  function dishFromRow(w) {
    return {
      id: w.id,
      restaurantId: w.restaurant_id,
      name: w.name,
      desc: w.description || "",
      price: w.price,
      cat: w.category,
      img: w.image,
      isAvailable: w.is_available !== false,
      sortOrder: w.sort_order || 0,
      options: Array.isArray(w.option_groups) ? w.option_groups : []
    };
  }

  function orderFromRow(o) {
    return {
      id: o.id,
      code: o.code || "",
      restaurantId: o.restaurant_id,
      customerName: o.customer_name || "",
      customerPhone: o.customer_phone || "",
      customerId: o.customer_id || null,
      address: o.address || "",
      notes: o.notes || "",
      subtotal: Number(o.subtotal || 0),
      deliveryFee: Number(o.delivery_fee || 0),
      total: Number(o.total || 0),
      discount: Number(o.discount || 0),
      pointsUsed: Number(o.points_used || 0),
      status: o.status || "new",
      scheduledFor: o.scheduled_for || null,
      createdAt: o.created_at,
      acceptedAt: o.accepted_at,
      onTheWayAt: o.on_the_way_at,
      rejectedAt: o.rejected_at,
      deliveredAt: o.delivered_at,
      needsCourier: !!o.needs_courier,
      courierId: o.courier_id || null,
      items: (o.order_items || []).map(function (i) {
        return {
          name: i.name, price: Number(i.price || 0), qty: Number(i.qty || 1),
          options: i.options || "", note: i.note || ""
        };
      })
    };
  }

  /* ======================= mock ======================= */
  function createMockProvider(cfg) {
    function load() {
      var raw = null;
      try { raw = localStorage.getItem(MOCK_KEY); } catch (e) {}
      if (raw) {
        try { return JSON.parse(raw); } catch (e) {}
      }
      // أول مرة: نبدأ من بيانات الموقع الحالية
      var seed = { restaurants: [], dishes: [] };
      var src = window.RESTAURANTS || [];
      src.forEach(function (r, ri) {
        seed.restaurants.push({
          id: r.id, name: r.name, cuisine: r.cuisine, cuisineLabel: r.cuisineLabel,
          area: r.area, cover: r.cover, rating: r.rating, deliveryTime: r.deliveryTime,
          deliveryFee: r.deliveryFee, minOrder: r.minOrder, freeDeliveryOver: r.freeDeliveryOver,
          whatsappNumber: r.whatsappNumber, phoneNumber: r.phoneNumber, tag: r.tag || "",
          isOpen: true, sortOrder: ri
        });
        (r.dishes || []).forEach(function (d, di) {
          seed.dishes.push({
            id: d.id, restaurantId: r.id, name: d.name, desc: d.desc, price: d.price,
            cat: d.cat, img: d.img, isAvailable: true, sortOrder: di
          });
        });
      });
      save(seed);
      return seed;
    }
    function save(data) {
      try { localStorage.setItem(MOCK_KEY, JSON.stringify(data)); } catch (e) { throw new Error("مساحة التخزين على المتصفح اتملّت — قلّل عدد الصور المرفوعة."); }
    }

    return {
      mode: "mock",
      supportsUpload: true, // data URL على المتصفح

      signIn: function (email, password) {
        var m = (cfg && cfg.mock) || {};
        if (String(email).trim().toLowerCase() !== String(m.email).toLowerCase() || password !== m.password) {
          return Promise.reject(new Error("الإيميل أو الباسورد غلط"));
        }
        try { localStorage.setItem(SESSION_KEY, String(m.email)); } catch (e) {}
        return Promise.resolve({ email: m.email });
      },
      signOut: function () {
        try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
        return Promise.resolve();
      },
      changePassword: function (oldPass, newPass) {
        var m = (cfg && cfg.mock) || {};
        var cur = m.password;
        try { cur = localStorage.getItem(MOCK_PASS_KEY) || m.password; } catch (e) {}
        if (String(oldPass) !== String(cur)) return Promise.reject(new Error("invalid credentials"));
        if (String(newPass || "").length < 6) return Promise.reject(new Error("password too short"));
        try { localStorage.setItem(MOCK_PASS_KEY, String(newPass)); } catch (e) {}
        return Promise.resolve({ ok: true });
      },
      currentUser: function () {
        var v = null;
        try { v = localStorage.getItem(SESSION_KEY); } catch (e) {}
        return v ? { email: v } : null;
      },

      listRestaurants: function () {
        var d = load();
        return Promise.resolve(clone(d.restaurants).sort(function (a, b) {
          return (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.name).localeCompare(String(b.name), "ar");
        }));
      },
      listDishes: function (restaurantId) {
        var d = load();
        return Promise.resolve(clone(d.dishes.filter(function (x) { return x.restaurantId === restaurantId; }))
          .sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); }));
      },
      listAllDishes: function () {
        var d = load();
        return Promise.resolve(clone(d.dishes));
      },
      saveRestaurant: function (r) {
        var d = load();
        var row = clone(r);
        if (!row.id) row.id = uid("resto");
        var i = d.restaurants.findIndex(function (x) { return x.id === row.id; });
        if (i > -1) d.restaurants[i] = row; else d.restaurants.push(row);
        save(d);
        return Promise.resolve(clone(row));
      },
      deleteRestaurant: function (id) {
        var d = load();
        d.restaurants = d.restaurants.filter(function (x) { return x.id !== id; });
        d.dishes = d.dishes.filter(function (x) { return x.restaurantId !== id; });
        save(d);
        return Promise.resolve();
      },
      saveDish: function (dish) {
        var d = load();
        var row = clone(dish);
        if (!row.id) row.id = uid("dish");
        var i = d.dishes.findIndex(function (x) { return x.id === row.id; });
        if (i > -1) d.dishes[i] = row; else d.dishes.push(row);
        save(d);
        return Promise.resolve(clone(row));
      },
      deleteDish: function (id) {
        var d = load();
        d.dishes = d.dishes.filter(function (x) { return x.id !== id; });
        save(d);
        return Promise.resolve();
      },
      uploadImage: function (file) {
        return new Promise(function (resolve, reject) {
          if (file.size > 400 * 1024) { reject(new Error("الصورة كبيرة — خليها أقل من 400 كيلوبايت في الوضع التجريبي.")); return; }
          var fr = new FileReader();
          fr.onload = function () { resolve(String(fr.result)); };
          fr.onerror = function () { reject(new Error("مقدرناش نقرا الصورة")); };
          fr.readAsDataURL(file);
        });
      },
      me: function () { return { id: "mock-admin", email: (cfg.mock || {}).email || "" }; },
      listReviews: function () { return Promise.resolve([]); },
      panelStats: function (from, to) {
        return Promise.resolve({ from: from, to: to, sales: 0, count: 0, avg: 0, top: [], hours: [], restaurants: [] });
      },
      ownerStats: function (from, to) { return Promise.resolve({ from: from, to: to, sales: 0, count: 0, avg: 0, top: [], hours: [], restaurants: [] }); },
      ownerCustomers: function () { return Promise.resolve({ total: 0, today: 0, month: 0, list: [] }); },
      ownerReviews: function () { return Promise.resolve([]); },
      ownerActivity: function () { return Promise.resolve([]); },
      ownerCommissions: function (from, to) { return Promise.resolve({ from: from, to: to, totals: { orders: 0, sales: 0, commission: 0 }, restaurants: [] }); },
      panelCustomers: function () {
        return Promise.resolve({ total: 0, today: 0, month: 0, list: [] });
      },
      panelCustomerFind: function () { return Promise.resolve({ list: [] }); },
      panelCustomerMove: function () { return Promise.resolve({ ok: true }); },
      panelCommissions: function () {
        return Promise.resolve({ totals: { orders: 0, sales: 0, commission: 0 }, restaurants: [] });
      },
      setCommissionRate: function () { return Promise.resolve({ ok: true }); },
      panelSettings: function () {
        return Promise.resolve({ brand_name: "Egypt Mart", brand_tagline: "اطلب من مطاعم إسكندرية", support_phone: "01000000000", whatsapp_number: "201000000000", support_email: "", working_hours: "", address: "", default_delivery_fee: 15, default_min_order: 50, default_commission_rate: 10, updated_at: "" });
      },
      saveSettings: function (patch) { return Promise.resolve(patch); },
      panelAreaStatus: function () { return Promise.resolve([]); },
      setAreaActive: function (id, active) { return Promise.resolve({ area_id: id, active: !!active }); },
      setReviewStatus: function () { return Promise.resolve(null); },
      panelActivity: function () { return Promise.resolve([]); },
      panelRestaurantDetail: function () { return Promise.resolve(null); },
      logSession: function () { return Promise.resolve({ ok: true }); },
      panelScheduledCount: function () { return Promise.resolve({ upcoming: 0, next_at: null }); },
      listOrders: function () {
        var raw = [];
        try { raw = JSON.parse(localStorage.getItem("af_admin_orders_v1") || "[]"); } catch (e) {}
        return Promise.resolve(clone(raw));
      },
      updateOrderStatus: function (id, status) {
        var raw = [];
        try { raw = JSON.parse(localStorage.getItem("af_admin_orders_v1") || "[]"); } catch (e) {}
        var o = null;
        raw.forEach(function (x) { if (x.id === id) { x.status = status; o = x; } });
        try { localStorage.setItem("af_admin_orders_v1", JSON.stringify(raw)); } catch (e) {}
        return Promise.resolve(o ? clone(o) : null);
      },
      courierBoard: function () {
        return Promise.resolve({ has_own_courier: false, eligible: [], waiting: [], assigned: [] });
      },
      callFunction: function () { return Promise.reject(new Error("مش متاح في الوضع التجريبي.")); },
      flagEnabled: function () { return Promise.resolve(true); },
      panelFlag: function (name) { return Promise.resolve({ name: name, enabled: true }); },
      setFlag: function () { return Promise.reject(new Error("السويتشات بتشتغل على السيرفر الحقيقي بس.")); },
      panelCouriers: function () { return Promise.resolve([]); },
      panelCourierApprove: function () { return Promise.reject(new Error("موافقة المناديب بتشتغل على السيرفر الحقيقي بس.")); },
      requestCourier: function () { return Promise.reject(new Error("طلب المندوب بيشتغل على السيرفر الحقيقي بس.")); },
      cancelCourierRequest: function () { return Promise.reject(new Error("طلب المندوب بيشتغل على السيرفر الحقيقي بس.")); },
      setOwnCourier: function () { return Promise.resolve(null); },
      setRestaurantOwner: function (restaurantId, ownerId) {
        var d = load();
        var r = d.restaurants.find(function (x) { return x.id === restaurantId; });
        if (r) { r.ownerId = ownerId; save(d); }
        return Promise.resolve(clone(r || null));
      },
      /* حسابات المطاعم: مش متاحة في الوضع التجريبي */
      signUp: function () { return Promise.reject(new Error("تعمل حساب صاحب مطعم في الوضع الحقيقي بس (مش التجريبي).")); },
      claimOwner: function () { return Promise.reject(new Error("الكودات مش متاحة في الوضع التجريبي.")); },
      setOwnerEmail: function () { return Promise.reject(new Error("مش متاح في الوضع التجريبي.")); },
      createOwner: function () { return Promise.reject(new Error("مش متاح في الوضع التجريبي.")); },
      ownerUnlink: function () { return Promise.reject(new Error("مش متاح في الوضع التجريبي.")); },
      ownerCreateAuto: function () { return Promise.reject(new Error("إنشاء حساب المالك بيشتغل على السيرفر الحقيقي بس.")); },
      ownerResetPassword: function () { return Promise.reject(new Error("مش متاح في الوضع التجريبي.")); },
      myRestaurant: function () { return Promise.resolve(null); },
      rxFeed: function () { return Promise.resolve([]); },
      rxSetStatus: function () { return Promise.resolve(null); },
      resetMock: function () {
        try { localStorage.removeItem(MOCK_KEY); } catch (e) {}
        return Promise.resolve();
      }
    };
  }

  /* ======================= supabase ======================= */
  function createSupabaseProvider(cfg) {
    var url = String(cfg.supabaseUrl || "").replace(/\/+$/, "");
    var anon = cfg.supabaseAnonKey || "";
    /* كل تطبيق ليه مفتاح جلسة خاص بيه، عشان جلسة تطبيق ماتتسرّبش لتطبيق تاني */
    var APP_ID = window.AF_APP_ID || (window.AF_ADMIN_APP ? "admin" : "restaurant");
    var TOKEN_KEY = "af_panel_session_v3_" + APP_ID;
    var LEGACY_KEY = "af_admin_supabase_session_v2";
    var session = null;
    // الجلسة محفوظة على الجهاز عشان ميكتبش الباسورد كل مرة
    try { session = JSON.parse(localStorage.getItem(TOKEN_KEY) || "null"); } catch (e) {}
    if (!session && APP_ID === "admin") {
      // ترقية لمرة واحدة لتطبيق الإدارة من المفتاح القديم المشترك
      try { session = JSON.parse(localStorage.getItem(LEGACY_KEY) || "null"); } catch (e) {}
      if (!session) {
        try { session = JSON.parse(sessionStorage.getItem("af_admin_supabase_session") || "null"); } catch (e) {}
      }
      if (session) { try { localStorage.removeItem(LEGACY_KEY); } catch (e) {} }
      try { sessionStorage.removeItem("af_admin_supabase_session"); } catch (e) {}
    }
    /* تطبيق المطاعم مابيقراش المفتاح القديم المشترك خالص، ومابيمسحوش كمان
       عشان تطبيق الإدارة يلاقي جلسة صاحبه ويتنقل منها للمفتاح الجديد بتاعه */

    function persist() {
      try {
        if (session) localStorage.setItem(TOKEN_KEY, JSON.stringify(session));
        else localStorage.removeItem(TOKEN_KEY);
      } catch (e) {}
    }
    persist();

    // بيجدّد التوكن لو خلص وقته، عشان الجلسة تفضل شغالة
    var refreshing = null;
    function ensureToken() {
      if (!session || !session.access_token) return Promise.resolve(null);
      if (!session.expires_at || session.expires_at - Date.now() > 60000) return Promise.resolve(session);
      if (!session.refresh_token) { session = null; persist(); return Promise.resolve(null); }
      if (refreshing) return refreshing;
      refreshing = fetch(url + "/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        headers: { "apikey": anon, "Authorization": "Bearer " + anon, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token })
      }).then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
          if (!res.ok || !data || !data.access_token) { session = null; persist(); return null; }
          session = {
            access_token: data.access_token,
            refresh_token: data.refresh_token || (session && session.refresh_token) || "",
            expires_at: Date.now() + (data.expires_in || 3600) * 1000,
            email: (data.user && data.user.email) || (session && session.email) || "",
            userId: (data.user && data.user.id) || (session && session.userId) || ""
          };
          persist();
          return session;
        });
      }).catch(function () { return session; }).then(function (r) { refreshing = null; return r; });
      return refreshing;
    }

    function api(path, opts) {
      opts = opts || {};
      return ensureToken().then(function () {
        var headers = Object.assign({
          "apikey": anon,
          "Content-Type": "application/json"
        }, opts.headers || {});
        var token = (session && session.access_token) || anon;
        headers["Authorization"] = "Bearer " + token;
        return fetch(url + path, Object.assign({}, opts, { headers: headers })).then(function (res) {
          if (res.status === 204) return null;
          return res.text().then(function (text) {
            var body = null;
            try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
            if (!res.ok) {
              if (res.status === 401 && session) { session = null; persist(); }
              var msg = (body && (body.message || body.msg || body.error_description || body.hint || body.error)) || ("HTTP " + res.status);
              throw new Error(msg);
            }
            return body;
          });
        });
      });
    }

    var MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

    function uploadErrorText(msg) {
      var m = String(msg || "");
      if (/row-level security|permission|unauthorized|403/i.test(m)) return "مش مسموح ترفع الصورة دلوقتي — اطلع وادخل تاني وجرب";
      if (/exceeded the maximum allowed size|too large/i.test(m)) return "الصورة كبيرة أوي — جرّب صورة أصغر";
      if (/bucket not found/i.test(m)) return "مخزن الصور مش متظبط — كلّم صاحب المنصة";
      return m || "مقدرناش نرفع الصورة";
    }

    // صورة الموبايل بتطلع ٣-٦ ميجا؛ بنصغرها قبل الرفع عشان تفتح بسرعة عند العميل
    function shrinkImage(file) {
      var ext0 = (String(file.name || "").split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      if (file.size > MAX_UPLOAD_BYTES) return Promise.reject(new Error("الصورة كبيرة أوي — خليها أقل من ١٢ ميجا"));
      if (file.size <= 700 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type || "")) {
        return Promise.resolve({ file: file, ext: ext0 });
      }
      return new Promise(function (resolve) {
        var img = new Image();
        var obj = URL.createObjectURL(file);
        img.onload = function () {
          try {
            var max = 1400;
            var w = img.naturalWidth || max;
            var h = img.naturalHeight || max;
            var scale = Math.min(1, max / Math.max(w, h));
            var c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(w * scale));
            c.height = Math.max(1, Math.round(h * scale));
            c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
            c.toBlob(function (blob) {
              URL.revokeObjectURL(obj);
              if (!blob) { resolve({ file: file, ext: ext0 }); return; }
              resolve({ file: new File([blob], "photo.jpg", { type: "image/jpeg" }), ext: "jpg" });
            }, "image/jpeg", 0.82);
          } catch (e) {
            URL.revokeObjectURL(obj);
            resolve({ file: file, ext: ext0 });
          }
        };
        img.onerror = function () { URL.revokeObjectURL(obj); resolve({ file: file, ext: ext0 }); };
        img.src = obj;
      });
    }

    var provider = {
      mode: "supabase",
      supportsUpload: true,

      signIn: function (email, password) {
        return api("/auth/v1/token?grant_type=password", {
          method: "POST",
          headers: { Authorization: "Bearer " + anon },
          body: JSON.stringify({ email: email, password: password })
        }).then(function (data) {
          session = {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: Date.now() + (data.expires_in || 3600) * 1000,
            email: (data.user && data.user.email) || email,
            userId: (data.user && data.user.id) || ""
          };
          persist();
          return { email: session.email };
        });
      },
      signOut: function () {
        var had = session && session.access_token;
        session = null;
        persist();
        if (!had) return Promise.resolve();
        return api("/auth/v1/logout", { method: "POST" }).catch(function () {});
      },
      /* تغيير كلمة السر: بنعيد الدخول بالكلمة الحالية الأول (يتأكد إنها صح)،
         وبعدين بنغيّرها بالتوكن الجديد — التحقق كله عند Supabase. */
      changePassword: function (oldPass, newPass) {
        var email = (session && session.email) || ((provider.me() || {}).email) || "";
        if (!email) return Promise.reject(new Error("no session"));
        if (String(newPass || "").length < 6) return Promise.reject(new Error("password too short"));
        return api("/auth/v1/token?grant_type=password", {
          method: "POST",
          headers: { Authorization: "Bearer " + anon },
          body: JSON.stringify({ email: email, password: oldPass })
        }).then(function (data) {
          session = {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: Date.now() + (data.expires_in || 3600) * 1000,
            email: (data.user && data.user.email) || email,
            userId: (data.user && data.user.id) || (session && session.userId) || ""
          };
          persist();
          return api("/auth/v1/user", { method: "PUT", body: JSON.stringify({ password: newPass }) });
        }).then(function () { return { ok: true }; });
      },
      /* خروج محلي بس: بيمسح جلسة التطبيق ده من غير ما يلغي التوكن على السيرفر */
      dropSession: function () {
        session = null;
        persist();
        return Promise.resolve();
      },
      currentUser: function () {
        if (!session || !session.access_token) return null;
        return { email: session.email, id: session.userId || "" };
      },
      restore: function () {
        // بترجّع المستخدم لو الجلسة المحفوظة لسه صالحة (أو اتجددت)
        return ensureToken().then(function (s) {
          if (!s) return null;
          return { email: s.email || "", id: s.userId || "" };
        }).catch(function () { return null; });
      },
      me: function () {
        return { id: (session && session.userId) || "", email: (session && session.email) || "" };
      },

      listRestaurants: function () {
        return api("/rest/v1/restaurants?select=*&order=sort_order.asc,name.asc").then(function (rows) {
          return (rows || []).map(restoFromRow);
        });
      },
      listDishes: function (restaurantId) {
        return api("/rest/v1/dishes?select=*&restaurant_id=eq." + encodeURIComponent(restaurantId) + "&order=sort_order.asc,name.asc")
          .then(function (rows) { return (rows || []).map(dishFromRow); });
      },
      listAllDishes: function () {
        return api("/rest/v1/dishes?select=*&order=sort_order.asc,name.asc").then(function (rows) {
          return (rows || []).map(dishFromRow);
        });
      },
      saveRestaurantState: function (st) {
        var body = {
          is_open: st.isOpen !== false,
          open_time: st.openTime ? st.openTime : null,
          close_time: st.closeTime ? st.closeTime : null,
          closed_days: Array.isArray(st.closedDays) ? st.closedDays : []
        };
        return api("/rest/v1/restaurants?id=eq." + encodeURIComponent(st.id), {
          method: "PATCH",
          headers: { "Prefer": "return=representation" },
          body: JSON.stringify(body)
        }).then(function (rows) {
          return rows && rows[0] ? restoFromRow(rows[0]) : null;
        });
      },
      saveRestaurant: function (r) {
        var row = restoToRow(r);
        if (!row.id) row.id = uid("resto");
        var exists = !!r.id;
        var path = exists ? ("/rest/v1/restaurants?id=eq." + encodeURIComponent(row.id)) : "/rest/v1/restaurants";
        return api(path, {
          method: exists ? "PATCH" : "POST",
          headers: { "Prefer": "return=representation" },
          body: JSON.stringify(row)
        }).then(function (rows) {
          return rows && rows[0] ? restoFromRow(rows[0]) : r;
        });
      },
      deleteRestaurant: function (id) {
        return api("/rest/v1/restaurants?id=eq." + encodeURIComponent(id), { method: "DELETE" });
      },
      saveDish: function (d) {
        var row = dishToRow(d);
        if (!row.id) row.id = uid("dish");
        var exists = !!d.id;
        var path = exists ? ("/rest/v1/dishes?id=eq." + encodeURIComponent(row.id)) : "/rest/v1/dishes";
        return api(path, {
          method: exists ? "PATCH" : "POST",
          headers: { "Prefer": "return=representation" },
          body: JSON.stringify(row)
        }).then(function (rows) {
          return rows && rows[0] ? dishFromRow(rows[0]) : d;
        });
      },
      deleteDish: function (id) {
        return api("/rest/v1/dishes?id=eq." + encodeURIComponent(id), { method: "DELETE" });
      },

      listOrders: function () {
        return api("/rest/v1/orders?select=*,order_items(*)&order=created_at.desc&limit=200").then(function (rows) {
          var orders = (rows || []).map(orderFromRow);
          var ids = [];
          orders.forEach(function (o) {
            if (o.customerId && ids.indexOf(o.customerId) === -1) ids.push(o.customerId);
          });
          if (!ids.length) return orders;
          // عناوين العملاء المحفوظة (البيت/الشغل) عشان المطعم يشوف الطلب رايح فين
          return api("/rest/v1/rpc/panel_customer_addresses", {
            method: "POST",
            body: JSON.stringify({ p_customer_ids: ids })
          }).then(function (rows2) {
            var byCust = {};
            (rows2 || []).forEach(function (a) {
              (byCust[a.customer_id] = byCust[a.customer_id] || []).push(a);
            });
            orders.forEach(function (o) { o.customerAddresses = byCust[o.customerId] || []; });
            return orders;
          }).catch(function () {
            orders.forEach(function (o) { o.customerAddresses = []; });
            return orders;
          });
        });
      },
      listReviews: function () {
        return api("/rest/v1/rpc/panel_reviews", { method: "POST", body: "{}" });
      },
      panelStats: function (from, to) {
        return api("/rest/v1/rpc/panel_stats", { method: "POST", body: JSON.stringify({ p_from: from, p_to: to }) });
      },
      ownerStats: function (from, to) {
        return api("/rest/v1/rpc/owner_stats", { method: "POST", body: JSON.stringify({ p_from: from || null, p_to: to || null }) });
      },
      ownerCustomers: function () {
        return api("/rest/v1/rpc/owner_customers", { method: "POST", body: "{}" });
      },
      ownerReviews: function () {
        return api("/rest/v1/rpc/owner_reviews", { method: "POST", body: "{}" });
      },
      ownerActivity: function (kind, limit) {
        return api("/rest/v1/rpc/owner_activity", { method: "POST", body: JSON.stringify({ p_kind: kind || null, p_limit: limit || 200 }) });
      },
      ownerCommissions: function (from, to) {
        return api("/rest/v1/rpc/owner_commissions", { method: "POST", body: JSON.stringify({ p_from: from, p_to: to }) });
      },
      panelCustomers: function () {
        return api("/rest/v1/rpc/panel_customers", { method: "POST", body: "{}" });
      },
      supportThreads: function () {
        return api("/rest/v1/rpc/panel_support_threads", { method: "POST", body: "{}" });
      },
      supportThread: function (cid) {
        return api("/rest/v1/rpc/panel_support_thread", { method: "POST", body: JSON.stringify({ p_customer_id: cid }) });
      },
      supportReply: function (cid, body) {
        return api("/rest/v1/rpc/panel_support_reply", { method: "POST", body: JSON.stringify({ p_customer_id: cid, p_body: body }) });
      },
      panelCustomerFind: function (q) {
        return api("/rest/v1/rpc/panel_customer_find", { method: "POST", body: JSON.stringify({ p_query: q }) });
      },
      ownerCustomerMove: function (from, code) {
        return api("/rest/v1/rpc/owner_customer_move", { method: "POST", body: JSON.stringify({ p_from: from, p_code: code }) });
      },
      panelCustomerMove: function (from, code) {
        return api("/rest/v1/rpc/panel_customer_move", { method: "POST", body: JSON.stringify({ p_from: from, p_code: code }) });
      },
      panelCommissions: function (from, to) {
        return api("/rest/v1/rpc/panel_commissions", { method: "POST", body: JSON.stringify({ p_from: from, p_to: to }) });
      },
      setCommissionRate: function (id, rate) {
        return api("/rest/v1/rpc/panel_set_commission_rate", { method: "POST", body: JSON.stringify({ p_id: id, p_rate: Number(rate) }) });
      },
      panelSettings: function () {
        return api("/rest/v1/rpc/panel_settings", { method: "POST", body: "{}" });
      },
      saveSettings: function (patch) {
        return api("/rest/v1/rpc/panel_save_settings", { method: "POST", body: JSON.stringify({ p_patch: patch }) });
      },
      panelAreaStatus: function () {
        return api("/rest/v1/area_status?select=area_id,active,updated_at&order=area_id.asc");
      },
      setAreaActive: function (id, active) {
        return api("/rest/v1/rpc/panel_set_area_active", {
          method: "POST",
          body: JSON.stringify({ p_area: id, p_active: !!active })
        });
      },
      setReviewStatus: function (id, status) {
        return api("/rest/v1/rpc/panel_review_status", { method: "POST", body: JSON.stringify({ p_id: id, p_status: status }) });
      },
      panelActivity: function (opts) {
        opts = opts || {};
        return api("/rest/v1/rpc/panel_activity", {
          method: "POST",
          body: JSON.stringify({
            p_restaurant: opts.restaurant || null,
            p_kind: opts.kind || null,
            p_from: opts.from || null,
            p_to: opts.to || null,
            p_limit: opts.limit || 200
          })
        });
      },
      panelRestaurantDetail: function (id) {
        return api("/rest/v1/rpc/panel_restaurant_detail", { method: "POST", body: JSON.stringify({ p_id: id }) });
      },
      panelScheduledCount: function () {
        return api("/rest/v1/rpc/panel_scheduled_count", { method: "POST", body: "{}" });
      },
      logSession: function (app) {
        return api("/rest/v1/rpc/panel_log_session", { method: "POST", body: JSON.stringify({ p_app: app || "admin" }) })
          .catch(function () { return { ok: false }; });
      },
      updateOrderStatus: function (id, status) {
        var stamp = {};
        if (status === "accepted") stamp.accepted_at = new Date().toISOString();
        if (status === "on_the_way") stamp.on_the_way_at = new Date().toISOString();
        if (status === "rejected") stamp.rejected_at = new Date().toISOString();
        if (status === "delivered") stamp.delivered_at = new Date().toISOString();
        stamp.status = status;
        return api("/rest/v1/orders?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Prefer": "return=representation" },
          body: JSON.stringify(stamp)
        }).then(function (rows) { return rows && rows[0] ? orderFromRow(rows[0]) : null; });
      },
      /* ---- طلب مندوب ---- */
      courierBoard: function () {
        return api("/rest/v1/rpc/restaurant_courier_orders", { method: "POST", body: "{}" });
      },
      requestCourier: function (orderId) {
        return api("/rest/v1/rpc/request_courier", { method: "POST", body: JSON.stringify({ p_order: orderId }) });
      },
      cancelCourierRequest: function (orderId) {
        return api("/rest/v1/rpc/cancel_courier_request", { method: "POST", body: JSON.stringify({ p_order: orderId }) });
      },
      setOwnCourier: function (restaurantId, flag) {
        return api("/rest/v1/restaurants?id=eq." + encodeURIComponent(restaurantId), {
          method: "PATCH",
          headers: { "Prefer": "return=representation" },
          body: JSON.stringify({ has_own_courier: !!flag })
        }).then(function (rows) { return rows && rows[0] ? restoFromRow(rows[0]) : null; });
      },
      setRestaurantOwner: function (restaurantId, ownerId) {
        return api("/rest/v1/restaurants?id=eq." + encodeURIComponent(restaurantId), {
          method: "PATCH",
          headers: { "Prefer": "return=representation" },
          body: JSON.stringify({ owner_id: ownerId || null })
        }).then(function (rows) { return rows && rows[0] ? restoFromRow(rows[0]) : null; });
      },
      /* ---- نداء Edge Function ---- */
      callFunction: function (name, body) {
        var headers = { "apikey": anon, "Content-Type": "application/json" };
        if (session && session.access_token) headers["Authorization"] = "Bearer " + session.access_token;
        return fetch(url + "/functions/v1/" + name, {
          method: "POST",
          headers: headers,
          body: JSON.stringify(body || {})
        }).then(function (r) {
          return r.text().then(function (t) {
            var d = null;
            try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
            if (!r.ok) {
              var msg = (d && (d.error || d.message)) || ("HTTP " + r.status);
              var err = new Error(msg);
              err.status = r.status;
              err.detail = d;
              throw err;
            }
            return d;
          });
        });
      },

      /* ---- سويتشات المنصة ---- */
      flagEnabled: function (name) {
        return api("/rest/v1/rpc/flag_enabled", {
          method: "POST",
          body: JSON.stringify({ p_name: name })
        }).then(function (v) { return v === true; }).catch(function () { return false; });
      },
      panelFlag: function (name) {
        return api("/rest/v1/rpc/panel_flag", { method: "POST", body: JSON.stringify({ p_name: name }) });
      },
      setFlag: function (name, enabled) {
        return api("/rest/v1/rpc/panel_set_flag", {
          method: "POST",
          body: JSON.stringify({ p_name: name, p_enabled: !!enabled })
        });
      },

      /* ---- المناديب (لوحة المنصة) ---- */
      panelCouriers: function () {
        return api("/rest/v1/rpc/panel_couriers", { method: "POST", body: "{}" });
      },
      panelCourierApprove: function (id, approved) {
        return api("/rest/v1/rpc/panel_courier_set_approved", {
          method: "POST",
          body: JSON.stringify({ p_id: id, p_approved: !!approved })
        });
      },

      /* ---- حسابات أصحاب المطاعم ---- */
      signUp: function (email, password) {
        return api("/auth/v1/signup", {
          method: "POST",
          headers: { Authorization: "Bearer " + anon },
          body: JSON.stringify({ email: email, password: password })
        }).then(function (data) {
          if (!data || !data.access_token) {
            throw new Error("الحساب اتعمل بس محتاج تأكيد من الإيميل. أكد الإيميل وبعدين ادخل بالكود.");
          }
          session = {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: Date.now() + (data.expires_in || 3600) * 1000,
            email: (data.user && data.user.email) || email,
            userId: (data.user && data.user.id) || ""
          };
          persist();
          return { email: session.email };
        }).catch(function (err) {
          var msg = String((err && err.message) || "");
          if (/already|registered|exists|been registered/i.test(msg)) {
            return provider.signIn(email, password);
          }
          throw err;
        });
      },
      claimOwner: function (code) {
        return api("/rest/v1/rpc/owner_claim", {
          method: "POST",
          body: JSON.stringify({ p_code: code })
        });
      },
      setOwnerEmail: function (restaurantId, email) {
        return api("/rest/v1/rpc/panel_set_owner_email", {
          method: "POST",
          body: JSON.stringify({ p_restaurant: restaurantId, p_email: email || "" })
        });
      },
      createOwner: function (restaurantId, email, password) {
        return api("/rest/v1/rpc/panel_create_owner", {
          method: "POST",
          body: JSON.stringify({ p_restaurant: restaurantId, p_email: email || "", p_password: password || "" })
        });
      },
      ownerUnlink: function (restaurantId) {
        return api("/rest/v1/rpc/panel_owner_unlink", {
          method: "POST",
          body: JSON.stringify({ p_restaurant: restaurantId })
        });
      },
      ownerResetPassword: function (restaurantId, password) {
        return api("/rest/v1/rpc/panel_owner_reset_password", {
          method: "POST",
          body: JSON.stringify({ p_restaurant: restaurantId, p_password: password || null })
        });
      },
      ownerCreateAuto: function (restaurantId) {
        return api("/rest/v1/rpc/panel_owner_create_auto", {
          method: "POST",
          body: JSON.stringify({ p_restaurant: restaurantId })
        });
      },
      myRestaurant: function () {
        return api("/rest/v1/rpc/owner_my_restaurant", { method: "POST", body: "{}" })
          .then(function (res) { return res || null; });
      },

      /* صندوق الروشتات: قراءة الطلبات وتحديد إنها اترد عليها */
      rxFeed: function (limit) {
        return api("/rest/v1/rpc/rx_feed", { method: "POST", body: JSON.stringify({ p_limit: limit || 50 }) })
          .then(function (res) { return res || []; });
      },
      rxSetStatus: function (id, status) {
        return api("/rest/v1/rpc/rx_set_status", { method: "POST", body: JSON.stringify({ p_id: id, p_status: status || "handled" }) });
      },

      uploadImage: function (file) {
        var bucket = cfg.storageBucket || "food-images";
        return shrinkImage(file).then(function (out) {
          var f = out.file;
          var ext = out.ext;
          var path = bucket + "/" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7) + "." + ext;
          return api("/storage/v1/object/" + path, {
            method: "POST",
            headers: { "Content-Type": f.type || "image/jpeg", "x-upsert": "true" },
            body: f
          }).then(function () {
            return url + "/storage/v1/object/public/" + path;
          }, function (e) {
            throw new Error(uploadErrorText(e && e.message));
          });
        });
      }
    };
    return provider;
  }

  window.AdminData = {
    create: function (cfg) {
      cfg = cfg || {};
      if (cfg.provider === "supabase") {
        if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
          throw new Error("إعدادات Supabase ناقصة: حط supabaseUrl و supabaseAnonKey في admin-config.js");
        }
        return createSupabaseProvider(cfg);
      }
      return createMockProvider(cfg);
    },
    uid: uid,
    restoToRow: restoToRow,
    dishToRow: dishToRow
  };
})();
