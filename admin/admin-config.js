/* ==========================================================================
   إعدادات لوحة التحكم
   عشان تشغّل Supabase: غيّر provider لـ "supabase" وحط الـ URL والـ anon key
   ========================================================================== */
window.ADMIN_CONFIG = {
  // "mock" = بيانات محلية على المتصفح (تجربة كاملة من غير سيرفر)
  // "supabase" = قاعدة بيانات حقيقية + تسجيل دخول حقيقي
  provider: "supabase",

  supabaseUrl: "https://fpbekhovhyivnwioximc.supabase.co",
  supabaseAnonKey: "sb_publishable_gIoGtSamiHU9qWJb__uWCQ_5BUY6XY1",
  storageBucket: "food-images",

  // حساب صاحب المنصة (بيدير كل المطاعم). أي حساب تاني مربوط بمطعم بيشوف طلبات مطعمه بس.
  adminUserId: "10a0af9b-6fe5-4446-93ce-16f2322533ff",

  // بيانات الدخول في وضع mock بس (مش حماية حقيقية — شوف README)
  mock: {
    email: "admin@alexfood.local",
    password: "alexfood-demo"
  }
};
