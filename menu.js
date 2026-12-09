/* قائمة الأكل — 10 أصناف للتجربة. غيّر الأسماء والأسعار والصور من هنا */
window.CATEGORIES = [
  { id: "all", name: "الكل" },
  { id: "meals", name: "وجبات" },
  { id: "sandwich", name: "ساندويتش" },
  { id: "grill", name: "مشويات" },
  { id: "pizza", name: "بيتزا" },
  { id: "sides", name: "مقبلات" },
  { id: "drinks", name: "مشروبات" },
  { id: "dessert", name: "حلويات" }
];

window.MENU = [
  {
    id: "koshari",
    name: "كشري",
    desc: "أرز ومكرونة وعدس بصلصة طماطم حارة وبصل مقرمش",
    price: 65,
    cat: "meals",
    img: "assets/img/koshari.svg",
    tag: "الأكثر طلبًا"
  },
  {
    id: "shawarma",
    name: "شاورما دجاج",
    desc: "دجاج متبّل مشوي على الفحم مع تومية ومخلل",
    price: 75,
    cat: "sandwich",
    img: "assets/img/shawarma.svg",
    tag: ""
  },
  {
    id: "mixed-grill",
    name: "مشاوي مشكلة",
    desc: "كباب وكفتة وريش بتتبيلة البيت مع أرز وسلطة",
    price: 180,
    cat: "grill",
    img: "assets/img/grill.svg",
    tag: "جديد"
  },
  {
    id: "margherita",
    name: "بيتزا مارجريتا",
    desc: "عجينة رقيقة، صوص طماطم وجبنة موتزاريلا سايحة",
    price: 120,
    cat: "pizza",
    img: "assets/img/pizza.svg",
    tag: ""
  },
  {
    id: "burger",
    name: "برجر لحم",
    desc: "قرص لحم مشوي مع جبنة شيدر وخس وطماطم وصوص خاص",
    price: 95,
    cat: "sandwich",
    img: "assets/img/burger.svg",
    tag: ""
  },
  {
    id: "falafel",
    name: "ساندويتش فلافل",
    desc: "فلافل سخنة مع طحينة وطماطم وخيار مخلل",
    price: 25,
    cat: "sandwich",
    img: "assets/img/falafel.svg",
    tag: ""
  },
  {
    id: "fries",
    name: "بطاطس مقلية",
    desc: "بطاطس مقرمشة بتوابل البيت مع صوص ثوم",
    price: 35,
    cat: "sides",
    img: "assets/img/fries.svg",
    tag: ""
  },
  {
    id: "salad",
    name: "سلطة بلدي",
    desc: "خضار طازة مقطّعة مع ليمون وزيت زيتون",
    price: 30,
    cat: "sides",
    img: "assets/img/salad.svg",
    tag: ""
  },
  {
    id: "mango",
    name: "عصير مانجو",
    desc: "مانجو طبيعي باللبن، كوب كبير مثلج",
    price: 40,
    cat: "drinks",
    img: "assets/img/juice.svg",
    tag: ""
  },
  {
    id: "basbousa",
    name: "بسبوسة بالمكسرات",
    desc: "قطعتين بسبوسة سايحة بالسمن البلدي وعليها مكسرات",
    price: 45,
    cat: "dessert",
    img: "assets/img/basbousa.svg",
    tag: ""
  }
];
