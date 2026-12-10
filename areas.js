/* ==========================================================================
   مناطق الإسكندرية — قائمة واحدة يستخدمها الموقع واللوحة
   مجمّعة على الأحياء، من شرق المدينة (المنتزه وأبو قير) لغربها (العجمية وبرج العرب).
   أسماء المناطق مكتوبة زي ما الناس بتقولها، مش أسماء الشياخات الإدارية.
   ========================================================================== */
(function () {
  "use strict";

  window.ALEX_AREAS = [
    {
      id: "montazah", name: "المنتزه وأبو قير", areas: [
        { id: "montazah", name: "المنتزه" },
        { id: "maamoura", name: "المعمورة" },
        { id: "maamoura-beach", name: "المعمورة الشاطئ" },
        { id: "abou-qir", name: "أبو قير" },
        { id: "asafra", name: "العصافرة" },
        { id: "asafra-west", name: "العصافرة غرب" },
        { id: "mandara", name: "المندرة" },
        { id: "sidi-bishr", name: "سيدي بشر" },
        { id: "miami", name: "ميامي" },
        { id: "awayed", name: "العوايد" },
        { id: "siouf", name: "السيوف" },
        { id: "khorshid", name: "خورشيد" },
        { id: "tosson", name: "مساكن طوسون" },
        { id: "nasseriya", name: "الناصرية" },
        { id: "mohagerin", name: "المهاجرين" }
      ]
    },
    {
      id: "east", name: "الرمل وشرق المدينة", areas: [
        { id: "raml", name: "محطة الرمل" },
        { id: "san-stefano", name: "سان ستيفانو" },
        { id: "cleopatra", name: "كليوباترا" },
        { id: "sporting", name: "سبورتنج" },
        { id: "smouha", name: "سموحة" },
        { id: "sidi-gaber", name: "سيدي جابر" },
        { id: "loran", name: "لوران" },
        { id: "gleem", name: "جليم" },
        { id: "camp-caesar", name: "كامب شيزار" },
        { id: "ibrahimiya", name: "الإبراهيمية" },
        { id: "azarita", name: "الأزاريطة" },
        { id: "shatby", name: "الشاطبي" },
        { id: "fleming", name: "فلمنج" },
        { id: "mostafa-kamel", name: "مصطفى كامل" },
        { id: "bolkly", name: "بولكلي" },
        { id: "stanley", name: "ستانلي" },
        { id: "zaheriya", name: "الظاهرية" },
        { id: "hadra", name: "الحضرة" }
      ]
    },
    {
      id: "wasat", name: "وسط البلد", areas: [
        { id: "attarin", name: "العطارين" },
        { id: "manshiya", name: "المنشية" },
        { id: "mahattat-misr", name: "محطة مصر" },
        { id: "bab-sharqi", name: "باب شرقي" },
        { id: "kom-el-dikka", name: "كوم الدكة" },
        { id: "masala", name: "المسلة" },
        { id: "marghany", name: "المرغني" },
        { id: "mahram-bek", name: "محرم بك" },
        { id: "karmouz", name: "كرموز" },
        { id: "gheit-el-enab", name: "غيط العنب" },
        { id: "bab-sadra", name: "باب سدرة" },
        { id: "nobar", name: "نوبار" },
        { id: "wardian", name: "الورديان" },
        { id: "qabbari", name: "القباري" },
        { id: "mina-el-basal", name: "مينا البصل" },
        { id: "labban", name: "اللبان" },
        { id: "kom-el-shoqafa", name: "كوم الشقافة" },
        { id: "matras", name: "المتراس" }
      ]
    },
    {
      id: "gomrok", name: "الجمرك وبحري", areas: [
        { id: "anfoushi", name: "الأنفوشي" },
        { id: "bahary", name: "بحري" },
        { id: "ras-el-tin", name: "رأس التين" },
        { id: "gomrok", name: "الجمرك" },
        { id: "el-mazar", name: "المزار" },
        { id: "sayadin", name: "الصيادين" },
        { id: "siyala", name: "السيالة" },
        { id: "el-baraka", name: "البركة" },
        { id: "abou-shousha", name: "أبو شوشة" },
        { id: "balaktariya", name: "البلقطرية" },
        { id: "qaitbay", name: "قايتباي" },
        { id: "shamarly", name: "الشمرلي" }
      ]
    },
    {
      id: "west", name: "غرب الإسكندرية والعجمي", areas: [
        { id: "agamy", name: "العجمي" },
        { id: "agamy-bahariya", name: "العجمي البحرية" },
        { id: "agamy-qabliya", name: "العجمي القبلية (أم زغبو)" },
        { id: "hanoville", name: "الهانوفيل" },
        { id: "bitash", name: "البيطاش" },
        { id: "dekhila", name: "الدخيلة" },
        { id: "max", name: "المكس" },
        { id: "king-mariout", name: "كينج مريوط" },
        { id: "wadi-el-qamar", name: "وادي القمر" },
        { id: "zwayda", name: "الزوايدة" },
        { id: "abis", name: "أبيس" },
        { id: "ezbet-mohsen", name: "عزبة محسن" },
        { id: "ezbet-sekina", name: "عزبة سكينة" },
        { id: "ezbet-el-qalaa", name: "عزبة القلعة" },
        { id: "maraghi", name: "المراغي وضواحيها" }
      ]
    },
    {
      id: "amreya", name: "العامرية", areas: [
        { id: "amreya", name: "العامرية" },
        { id: "kilo-21", name: "الكيلو 21" },
        { id: "margham", name: "مرغم" },
        { id: "zira", name: "الزيرة" },
        { id: "hurriya", name: "الحرية" },
        { id: "nahda", name: "قطاع النهضة" },
        { id: "zawya-abdel-qader", name: "زاوية عبد القادر" },
        { id: "bangar", name: "بنجر السكر" }
      ]
    },
    {
      id: "borg", name: "برج العرب", areas: [
        { id: "borg-el-arab", name: "برج العرب" },
        { id: "borg-new", name: "برج العرب الجديدة" },
        { id: "beheig", name: "بهيج" },
        { id: "abou-sir", name: "أبو صير" },
        { id: "gharbaniyat", name: "الغربانيات" },
        { id: "sanafra", name: "السنافرة" },
        { id: "gweira", name: "الجويرة" },
        { id: "hod-sokra", name: "حوض سكرة" }
      ]
    }
  ];

  // فهرس سريع: id -> { id, name, group, groupName }
  var index = {};
  window.ALEX_AREAS.forEach(function (g) {
    g.areas.forEach(function (a) {
      index[a.id] = { id: a.id, name: a.name, group: g.id, groupName: g.name };
    });
  });
  window.ALEX_AREA_INDEX = index;

  window.areaById = function (id) { return index[id] || null; };
  window.areaName = function (id) { return (index[id] || {}).name || ""; };
  window.areaGroupName = function (id) { return (index[id] || {}).groupName || ""; };

  // المنطقة متاحة للطلب؟ الحالة بتيجي من قاعدة البيانات (جدول area_status)
  // وبتتظبط من اللوحة. لو الحالة مش محمّلة (النت قطع) بنعتبر كل المناطق متاحة
  // عشان الموقع يفضل شغال — والسيرفر نفسه بيرفض الطلب لو المنطقة مش متاحة.
  window.isAreaActive = function (id) {
    var m = window.AREA_ACTIVE;
    if (!m) return true;
    return m[id] === true;
  };

  window.areaActiveCount = function () {
    var m = window.AREA_ACTIVE;
    if (!m) return 0;
    var n = 0;
    window.ALEX_AREA_FLAT.forEach(function (a) { if (m[a.id] === true) n += 1; });
    return n;
  };

  // كل المناطق مسطّحة، للبحث
  window.ALEX_AREA_FLAT = Object.keys(index).map(function (k) { return index[k]; });
})();
