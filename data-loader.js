/* ==========================================================================
   تحميل المطاعم من قاعدة البيانات لو DATA_CONFIG.provider = "supabase"
   بيسيب شكل البيانات زي restaurants.js بالظبط، فباقي الموقع مش بيتغير.
   لو الإعدادات مش مظبوطة أو النت قطع، الموقع بيكمّل من restaurants.js.
   ========================================================================== */
(function () {
  "use strict";
  var cfg = window.DATA_CONFIG || {};

  if (cfg.provider !== "supabase" || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    window.DATA_READY = Promise.resolve();
    return;
  }

  var url = String(cfg.supabaseUrl).replace(/\/+$/, "");
  var headers = { "apikey": cfg.supabaseAnonKey, "Authorization": "Bearer " + cfg.supabaseAnonKey };

  window.DATA_READY = fetch(url + "/rest/v1/restaurants?select=*,dishes(*)&order=sort_order.asc,name.asc", { headers: headers })
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) return; // قاعدة فاضية؟ نكمّل بالبيانات المحلية
      window.RESTAURANTS = rows
        .map(function (w) {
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
            isOpen: w.is_open !== false,
            openTime: w.open_time ? String(w.open_time).slice(0, 5) : "",
            closeTime: w.close_time ? String(w.close_time).slice(0, 5) : "",
            closedDays: Array.isArray(w.closed_days) ? w.closed_days.map(Number) : [],
            tag: w.tag || "",
            areas: Array.isArray(w.delivery_areas) ? w.delivery_areas : [],
            areaFees: (w.area_fees && typeof w.area_fees === "object") ? w.area_fees : {},
            createdAt: w.created_at || "",
            sortOrder: w.sort_order || 0,
            dishes: (w.dishes || [])
              .filter(function (d) { return d.is_available !== false; })
              .sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); })
              .map(function (d) {
                return {
                  id: d.id, name: d.name, desc: d.description, price: d.price,
                  cat: d.category, img: d.image, tag: "",
                  options: Array.isArray(d.option_groups) ? d.option_groups : []
                };
              })
          };
        });
    })
    .then(function () {
      // إعدادات المنصة من اللوحة (اسم، أرقام، مواعيد، عنوان) — لو فشلت نكمّل باللي في config.js
      return fetch(url + "/rest/v1/platform_settings?select=*&id=eq.1", { headers: headers })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (rows) {
          var s = Array.isArray(rows) ? rows[0] : rows;
          if (!s) return;
          var C = window.SITE_CONFIG || (window.SITE_CONFIG = {});
          if (s.brand_name) C.brandName = s.brand_name;
          if (s.brand_tagline) C.brandTagline = s.brand_tagline;
          if (s.support_phone) C.phoneNumber = s.support_phone;
          if (s.whatsapp_number) C.whatsappNumber = s.whatsapp_number;
          if (s.working_hours) C.workingHours = s.working_hours;
          if (s.address) C.address = s.address;
          C.supportEmail = s.support_email || "";
        })
        .catch(function () {});
    })
    .then(function () {
      // المناطق المتاحة للتوصيل (بتتظبط من اللوحة) — اللي مش متاح بيظهر «قريبًا»
      return fetch(url + "/rest/v1/area_status?select=area_id,active", { headers: headers })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (rows) {
          if (!Array.isArray(rows)) return;
          var map = {};
          rows.forEach(function (x) { if (x && x.area_id) map[x.area_id] = !!x.active; });
          window.AREA_ACTIVE = map;
        })
        .catch(function () {});
    })
    .then(function () {
      // تقييمات حقيقية: لو فيه مراجعات، المتوسط بيحل محل الرقم التجريبي
      return fetch(url + "/rest/v1/rpc/restaurant_ratings", {
        method: "POST",
        headers: { "apikey": cfg.supabaseAnonKey, "Authorization": "Bearer " + cfg.supabaseAnonKey, "Content-Type": "application/json" },
        body: "{}"
      }).then(function (r) { return r.ok ? r.json() : null; }).then(function (map) {
        if (!map) return;
        (window.RESTAURANTS || []).forEach(function (rest) {
          var m = map[rest.id];
          if (m && Number(m.count) > 0) {
            rest.rating = Number(m.rating);
            rest.reviewCount = Number(m.count);
          }
        });
      }).catch(function () {});
    })
    .catch(function () { /* نسيب البيانات المحلية زي ما هي */ });
})();
