/* ==========================================================================
   إعدادات لوحة التحكم
   عشان تشغّل Supabase: غيّر provider لـ "supabase" وحط الـ URL والـ anon key
   ========================================================================== */
window.ADMIN_CONFIG = {
  // "mock" = بيانات محلية على المتصفح (تجربة كاملة من غير سيرفر)
  // "supabase" = قاعدة بيانات حقيقية + تسجيل دخول حقيقي
  provider: "mock",

  supabaseUrl: "",        // مثال: https://xxxxxxxx.supabase.co
  supabaseAnonKey: "",    // الـ anon public key من إعدادات المشروع
  storageBucket: "food-images",

  // بيانات الدخول في وضع mock بس (مش حماية حقيقية — شوف README)
  mock: {
    email: "admin@alexfood.local",
    password: "alexfood-demo"
  }
};
