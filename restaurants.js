/* ==========================================================================
   Egypt Mart — بيانات المطاعم والأصناف (نسخة تجريبية)
   كل حاجة بتتغيّر من الملف ده وبس. لما نيجي نربط قاعدة بيانات أو لوحة تحكم،
   الشكل اللي تحت هو اللي هيتحول لجدول restaurants + جدول dishes.
   ========================================================================== */

/* أقسام المطاعم (شرائح الفلترة في الرئيسية) */
window.CUISINES = [
  { id: "all", name: "الكل" },
  { id: "veg", name: "خضروات" },
  { id: "supermarket", name: "سوبر ماركت" },
  { id: "sandwich", name: "ساندويتش" },
  { id: "grill", name: "مشويات" },
  { id: "pizza", name: "بيتزا" },
  { id: "burger", name: "برجر" },
  { id: "pharmacy", name: "صيدليات" },
  { id: "cleaning", name: "منظفات" },
  { id: "herbs", name: "عطارة" },
  { id: "butcher", name: "جزارة" }
];

/* الأرقام اللي تحت كلها تجريبية (بتبدأ بـ 2010000000) */
window.RESTAURANTS = [
  {
    id: "koshari-tahrir",
    name: "كشري التحرير",
    cuisine: "egyptian",
    cuisineLabel: "مصري · كشري",
    area: "محطة الرمل",
    cover: "assets/img/cover-koshari.svg",
    rating: 4.6,
    deliveryTime: "٢٥–٣٥ دقيقة",
    deliveryFee: 12,
    minOrder: 40,
    freeDeliveryOver: 180,
    whatsappNumber: "201000000001",
    phoneNumber: "01000000001",
    tag: "الأكثر طلبًا",
    dishes: [
      { id: "koshari-tahrir-koshari-med", name: "كشري وسط", desc: "أرز ومكرونة وعدس بصلصة حارة وبصل مقرمش", price: 45, cat: "كشري", img: "assets/img/koshari.svg", tag: "الأكثر طلبًا" },
      { id: "koshari-tahrir-koshari-big", name: "كشري كبير", desc: "نفس الطبقات بكمية أكبر تكفي واحد جعان", price: 60, cat: "كشري", img: "assets/img/koshari.svg", tag: "" },
      { id: "koshari-tahrir-pasta", name: "مكرونة بالصلصة", desc: "مكرونة مسلوقة بصلصة طماطم وشطة", price: 35, cat: "كشري", img: "assets/img/koshari.svg", tag: "" },
      { id: "koshari-tahrir-tagen", name: "طاجن بطاطس باللحمة", desc: "بطاطس وقطع لحمة في طاجن فخار من الفرن", price: 75, cat: "أطباق الشيف", img: "assets/img/grill.svg", tag: "" },
      { id: "koshari-tahrir-salad", name: "سلطة بلدي", desc: "خضار طازة مقطّعة مع ليمون وزيت زيتون", price: 20, cat: "مقبلات", img: "assets/img/salad.svg", tag: "" },
      { id: "koshari-tahrir-basbousa", name: "بسبوسة بالمكسرات", desc: "قطعتين بسبوسة سايحة بالسمن البلدي", price: 25, cat: "حلويات", img: "assets/img/basbousa.svg", tag: "" },
      { id: "koshari-tahrir-mango", name: "عصير مانجو", desc: "مانجو طبيعي باللبن، كوب كبير مثلج", price: 30, cat: "مشروبات", img: "assets/img/juice.svg", tag: "" }
    ]
  },
  {
    id: "shawarma-shatby",
    name: "شاورما الشاطبي",
    cuisine: "sandwich",
    cuisineLabel: "ساندويتش · شاورما",
    area: "الشاطبي",
    cover: "assets/img/cover-shawarma.svg",
    rating: 4.4,
    deliveryTime: "٢٠–٣٠ دقيقة",
    deliveryFee: 10,
    minOrder: 30,
    freeDeliveryOver: 150,
    whatsappNumber: "201000000002",
    phoneNumber: "01000000002",
    tag: "",
    dishes: [
      { id: "shawarma-shatby-chicken", name: "شاورما دجاج", desc: "دجاج متبّل مشوي مع تومية ومخلل في خبز صاج", price: 70, cat: "شاورما", img: "assets/img/shawarma.svg", tag: "الأكثر طلبًا" },
      { id: "shawarma-shatby-meat", name: "شاورما لحمة", desc: "لحمة شاورما بالتتبيلة مع طحينة وبصل", price: 85, cat: "شاورما", img: "assets/img/shawarma.svg", tag: "" },
      { id: "shawarma-shatby-plate", name: "صحن شاورما", desc: "شاورما دجاج مع بطاطس وتومية وخبز", price: 130, cat: "أطباق", img: "assets/img/shawarma.svg", tag: "" },
      { id: "shawarma-shatby-falafel", name: "ساندويتش فلافل", desc: "فلافل سخنة مع طحينة وطماطم وخيار مخلل", price: 20, cat: "ساندويتش", img: "assets/img/falafel.svg", tag: "" },
      { id: "shawarma-shatby-cheese-fries", name: "بطاطس بالجبنة", desc: "بطاطس مقرمشة عليها صوص جبنة سايح", price: 40, cat: "مقبلات", img: "assets/img/fries.svg", tag: "" },
      { id: "shawarma-shatby-lemon", name: "عصير ليمون بالنعناع", desc: "ليمون طازة مخفوق مع نعناع وثلج", price: 25, cat: "مشروبات", img: "assets/img/juice.svg", tag: "" }
    ]
  },
  {
    id: "grill-anfoushi",
    name: "مشاوي الأنفوشي",
    cuisine: "grill",
    cuisineLabel: "مشويات · بحري",
    area: "الأنفوشي",
    cover: "assets/img/cover-grill.svg",
    rating: 4.8,
    deliveryTime: "٤٠–٥٥ دقيقة",
    deliveryFee: 25,
    minOrder: 120,
    freeDeliveryOver: 400,
    whatsappNumber: "201000000003",
    phoneNumber: "01000000003",
    tag: "أعلى تقييم",
    dishes: [
      { id: "grill-anfoushi-mixed", name: "مشاوي مشكلة", desc: "كباب وكفتة وريش وفراخ مع أرز وسلطة", price: 260, cat: "مشاوي", img: "assets/img/grill.svg", tag: "الأكثر طلبًا" },
      { id: "grill-anfoushi-kebab", name: "كباب لحم", desc: "كباب مشوي على الفحم بتتبيلة البيت", price: 180, cat: "مشاوي", img: "assets/img/grill.svg", tag: "" },
      { id: "grill-anfoushi-kofta", name: "كفتة", desc: "كفتة لحمة مفرومة بالبقدونس والبصل", price: 150, cat: "مشاوي", img: "assets/img/grill.svg", tag: "" },
      { id: "grill-anfoushi-riyash", name: "ريش ضاني", desc: "ريش مشوية على الفحم مع ملح وفلفل", price: 220, cat: "مشاوي", img: "assets/img/grill.svg", tag: "" },
      { id: "grill-anfoushi-chicken", name: "فراخ مشوية", desc: "نص فرخة متبّلة ومشوية على الفحم", price: 140, cat: "مشاوي", img: "assets/img/grill.svg", tag: "" },
      { id: "grill-anfoushi-rice", name: "أرز بالشعرية", desc: "أرز بالشعرية بالطريقة المصرية", price: 35, cat: "معجنات وأرز", img: "assets/img/koshari.svg", tag: "" },
      { id: "grill-anfoushi-salad", name: "سلطة خضراء", desc: "خس وطماطم وخيار مع دقة الليمون", price: 30, cat: "مقبلات", img: "assets/img/salad.svg", tag: "" },
      { id: "grill-anfoushi-basbousa", name: "بسبوسة", desc: "قطعة بسبوسة بالسمن البلدي والمكسرات", price: 30, cat: "حلويات", img: "assets/img/basbousa.svg", tag: "" }
    ]
  },
  {
    id: "pizza-stanley",
    name: "بيتزا ستانلي",
    cuisine: "pizza",
    cuisineLabel: "بيتزا · إيطالي",
    area: "ستانلي",
    cover: "assets/img/cover-pizza.svg",
    rating: 4.3,
    deliveryTime: "٣٠–٤٥ دقيقة",
    deliveryFee: 18,
    minOrder: 60,
    freeDeliveryOver: 250,
    whatsappNumber: "201000000004",
    phoneNumber: "01000000004",
    tag: "",
    dishes: [
      { id: "pizza-stanley-margherita", name: "بيتزا مارجريتا", desc: "عجينة رقيقة، صوص طماطم وجبنة موتزاريلا", price: 110, cat: "بيتزا", img: "assets/img/pizza.svg", tag: "الأكثر طلبًا" },
      { id: "pizza-stanley-veggie", name: "بيتزا خضار", desc: "فلفل وزيتون ومشروم وذرة وجبنة", price: 130, cat: "بيتزا", img: "assets/img/pizza.svg", tag: "" },
      { id: "pizza-stanley-bbq", name: "بيتزا فراخ باربكيو", desc: "فراخ مشوية وصوص باربكيو وجبنة موتزاريلا", price: 165, cat: "بيتزا", img: "assets/img/pizza.svg", tag: "" },
      { id: "pizza-stanley-mix", name: "بيتزا ميكس", desc: "سجق وفراخ ولحمة مفرومة وجبنة", price: 175, cat: "بيتزا", img: "assets/img/pizza.svg", tag: "" },
      { id: "pizza-stanley-wedges", name: "بطاطس ودجز", desc: "ودجز بالتوابل مع صوص ثوم", price: 45, cat: "مقبلات", img: "assets/img/fries.svg", tag: "" },
      { id: "pizza-stanley-caesar", name: "سلطة سيزر", desc: "خس وجبنة بارميزان ودجاج مشوي وصوص سيزر", price: 60, cat: "مقبلات", img: "assets/img/salad.svg", tag: "" },
      { id: "pizza-stanley-orange", name: "عصير برتقال", desc: "برتقال طازة معصور، كوب كبير", price: 35, cat: "مشروبات", img: "assets/img/juice.svg", tag: "" }
    ]
  },
  {
    id: "burger-smouha",
    name: "برجر سموحة",
    cuisine: "burger",
    cuisineLabel: "برجر · أمريكي",
    area: "سموحة",
    cover: "assets/img/cover-burger.svg",
    rating: 4.5,
    deliveryTime: "٢٥–٣٥ دقيقة",
    deliveryFee: 15,
    minOrder: 50,
    freeDeliveryOver: 200,
    whatsappNumber: "201000000005",
    phoneNumber: "01000000005",
    tag: "",
    dishes: [
      { id: "burger-smouha-classic", name: "برجر كلاسيك", desc: "قرص لحم مشوي مع خس وطماطم وصوص خاص", price: 85, cat: "برجر", img: "assets/img/burger.svg", tag: "الأكثر طلبًا" },
      { id: "burger-smouha-double", name: "دبل شيز برجر", desc: "قرصين لحم وجبنة شيدر مزدوجة", price: 130, cat: "برجر", img: "assets/img/burger.svg", tag: "" },
      { id: "burger-smouha-chicken", name: "برجر فراخ مقرمش", desc: "فراخ بانيه مقرمشة مع مايونيز وخس", price: 95, cat: "برجر", img: "assets/img/burger.svg", tag: "" },
      { id: "burger-smouha-fries", name: "بطاطس مقلية", desc: "بطاطس مقرمشة بتوابل البيت مع صوص ثوم", price: 30, cat: "مقبلات", img: "assets/img/fries.svg", tag: "" },
      { id: "burger-smouha-shake", name: "ميلك شيك شوكولاتة", desc: "لبن ومثلج شوكولاتة وكريمة", price: 45, cat: "مشروبات", img: "assets/img/juice.svg", tag: "" },
      { id: "burger-smouha-brownie", name: "بسبوسة بالشوكولاتة", desc: "قطعة بسبوسة مغطاة شوكولاتة سايحة", price: 35, cat: "حلويات", img: "assets/img/basbousa.svg", tag: "" }
    ]
  },
  {
    id: "fatar-sidi-bishr",
    name: "فطار سيدي بشر",
    cuisine: "breakfast",
    cuisineLabel: "فطار · فول وطعمية",
    area: "سيدي بشر",
    cover: "assets/img/cover-breakfast.svg",
    rating: 4.2,
    deliveryTime: "٢٠–٣٠ دقيقة",
    deliveryFee: 10,
    minOrder: 30,
    freeDeliveryOver: 120,
    whatsappNumber: "201000000006",
    phoneNumber: "01000000006",
    tag: "يفتح بدري",
    dishes: [
      { id: "fatar-sidi-bishr-foul", name: "فول مدمس", desc: "فول بالزيت الحار والليمون والطحينة", price: 25, cat: "فطار", img: "assets/img/falafel.svg", tag: "الأكثر طلبًا" },
      { id: "fatar-sidi-bishr-taameya", name: "طعمية ٦ قطع", desc: "طعمية سخنة مقرمشة من برّه طرية من جوّه", price: 20, cat: "فطار", img: "assets/img/falafel.svg", tag: "" },
      { id: "fatar-sidi-bishr-sandwich", name: "ساندويتش فلافل", desc: "فلافل مع طحينة وطماطم وخيار مخلل", price: 18, cat: "ساندويتش", img: "assets/img/falafel.svg", tag: "" },
      { id: "fatar-sidi-bishr-eggs", name: "بيض بالبسطرمة", desc: "بيض مقلي بالبسطرمة في طاسة", price: 55, cat: "فطار", img: "assets/img/grill.svg", tag: "" },
      { id: "fatar-sidi-bishr-cheese", name: "جبنة مشللة", desc: "طاسة جبنة رومي وبراميلي مشللة", price: 45, cat: "فطار", img: "assets/img/salad.svg", tag: "" },
      { id: "fatar-sidi-bishr-fries", name: "بطاطس محمرة", desc: "بطاطس مقلية بملح وكمون", price: 25, cat: "مقبلات", img: "assets/img/fries.svg", tag: "" },
      { id: "fatar-sidi-bishr-tea", name: "شاي بالنعناع", desc: "شاي مصري تقيل مع نعناع طازة", price: 10, cat: "مشروبات", img: "assets/img/juice.svg", tag: "" }
    ]
  }
];
