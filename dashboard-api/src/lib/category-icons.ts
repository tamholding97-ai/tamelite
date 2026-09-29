// Icons for main categories: line icons (24×24, drawn with `currentColor`, so the app and the
// dashboard can colour them), chosen automatically from the category's name in English or Arabic.
// Shapes from Lucide (ISC licence). The chosen SVG is stored on the category, so the app gets it
// in the category itself.

type IconDef = { label: string; body: string; en: string[]; ar: string[] };

const ICONS: Record<string, IconDef> = {
  dining: {
    label: "Food & dining",
    body: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    en: ["food", "dining", "dine", "restaurant", "beverage", "drink", "eat", "meal", "brunch", "breakfast", "lunch", "dinner", "buffet", "cuisine", "burger", "pizza", "sushi", "grill"],
    ar: ["طعام", "مطعم", "مطاعم", "مأكولات", "أكل", "مشروبات", "وجبات", "غداء", "عشاء", "فطور"],
  },
  cafe: {
    label: "Coffee & cafés",
    body: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
    en: ["coffee", "cafe", "café", "tea", "bakery", "bakeries", "dessert", "sweet", "pastry", "patisserie"],
    ar: ["قهوة", "مقهى", "مقاهي", "كافيه", "شاي", "حلويات", "مخبز", "مخابز"],
  },
  beauty: {
    label: "Beauty",
    body: '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/>',
    en: ["beauty", "cosmetic", "makeup", "make-up", "nail", "skin", "skincare", "perfume", "fragrance", "aesthetic"],
    ar: ["جمال", "تجميل", "مكياج", "أظافر", "بشرة", "عطور", "عطر"],
  },
  salon: {
    label: "Salon & barber",
    body: '<circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/>',
    en: ["salon", "barber", "hair", "haircut", "grooming"],
    ar: ["صالون", "حلاق", "حلاقة", "شعر"],
  },
  wellness: {
    label: "Spa & wellness",
    body: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    en: ["spa", "wellness", "massage", "relax", "yoga", "retreat", "organic"],
    ar: ["سبا", "عافية", "مساج", "تدليك", "استرخاء", "يوغا"],
  },
  health: {
    label: "Health & medical",
    body: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"/>',
    en: ["health", "medical", "clinic", "hospital", "doctor", "dental", "dentist", "pharmacy", "care", "optic"],
    ar: ["صحة", "صحي", "طبي", "طبية", "عيادة", "مستشفى", "طبيب", "أسنان", "صيدلية"],
  },
  fitness: {
    label: "Fitness & gym",
    body: '<path d="m6.5 6.5 11 11"/><path d="m21 21-1-1"/><path d="m3 3 1 1"/><path d="m18 22 4-4"/><path d="m2 6 4-4"/><path d="m3 10 7-7"/><path d="m14 21 7-7"/>',
    en: ["fitness", "gym", "workout", "training", "sport", "sports", "athletic", "pilates", "crossfit"],
    ar: ["لياقة", "رياضة", "رياضي", "نادي", "تمارين", "جيم"],
  },
  leisure: {
    label: "Fun & leisure",
    body: '<path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4"/><path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3"/><path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35z"/><path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14"/>',
    en: ["fun", "leisure", "entertainment", "beach", "pool", "resort", "park", "waterpark", "attraction", "amusement", "recreation"],
    ar: ["ترفيه", "متعة", "تسلية", "شاطئ", "مسبح", "منتجع", "حديقة", "ملاهي"],
  },
  games: {
    label: "Games",
    body: '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/>',
    en: ["game", "games", "gaming", "arcade", "bowling", "esports", "playstation"],
    ar: ["ألعاب", "لعب", "بولينغ"],
  },
  movies: {
    label: "Cinema & shows",
    body: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
    en: ["cinema", "movie", "movies", "film", "theatre", "theater", "show"],
    ar: ["سينما", "أفلام", "فيلم", "مسرح", "عروض"],
  },
  music: {
    label: "Music & nightlife",
    body: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    en: ["music", "concert", "nightlife", "lounge", "club", "karaoke"],
    ar: ["موسيقى", "حفلات", "حفلة", "سهرات"],
  },
  shopping: {
    label: "Shopping & retail",
    body: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
    en: ["retail", "shop", "shops", "shopping", "store", "stores", "mall", "boutique", "market", "supermarket", "grocery"],
    ar: ["تسوق", "متجر", "متاجر", "محلات", "بيع", "تجزئة", "مول", "سوق"],
  },
  fashion: {
    label: "Fashion",
    body: '<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>',
    en: ["fashion", "clothing", "clothes", "apparel", "wear", "shoes", "abaya", "tailor"],
    ar: ["أزياء", "ملابس", "أحذية", "عباءات", "خياط"],
  },
  jewelry: {
    label: "Jewellery & watches",
    body: '<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>',
    en: ["jewelry", "jewellery", "jewel", "gold", "diamond", "watch", "watches", "luxury", "accessories"],
    ar: ["مجوهرات", "ذهب", "ألماس", "ساعات", "فاخر", "إكسسوارات"],
  },
  electronics: {
    label: "Electronics",
    body: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
    en: ["electronic", "electronics", "mobile", "phone", "tech", "technology", "gadget", "computer"],
    ar: ["إلكترونيات", "الكترونيات", "جوال", "هواتف", "تقنية", "كمبيوتر"],
  },
  services: {
    label: "Services",
    body: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    en: ["service", "services", "repair", "maintenance", "laundry", "cleaning", "car wash"],
    ar: ["خدمات", "خدمة", "صيانة", "تصليح", "غسيل", "تنظيف"],
  },
  tours: {
    label: "Tours & activities",
    body: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
    en: ["tour", "tours", "activity", "activities", "experience", "experiences", "excursion", "safari", "adventure", "ticket", "tickets"],
    ar: ["جولات", "جولة", "أنشطة", "نشاطات", "تجارب", "مغامرة", "رحلات", "تذاكر"],
  },
  travel: {
    label: "Travel",
    body: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    en: ["travel", "flight", "flights", "airline", "airport", "holiday", "vacation", "trip"],
    ar: ["سفر", "طيران", "رحلة", "عطلة", "مطار"],
  },
  hotels: {
    label: "Hotels & stays",
    body: '<path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M12 4v6"/><path d="M2 18h20"/>',
    en: ["hotel", "hotels", "stay", "stays", "staycation", "accommodation", "room", "rooms", "suite"],
    ar: ["فندق", "فنادق", "إقامة", "غرف", "سويت"],
  },
  automotive: {
    label: "Cars",
    body: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    en: ["car", "cars", "auto", "automotive", "vehicle", "rental", "limousine", "limo", "chauffeur", "valet"],
    ar: ["سيارات", "سيارة", "تأجير", "ليموزين", "مركبات"],
  },
  kids: {
    label: "Kids & family",
    body: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
    en: ["kid", "kids", "child", "children", "family", "baby", "toys", "toy"],
    ar: ["أطفال", "طفل", "عائلة", "عائلي", "ألعاب أطفال"],
  },
  education: {
    label: "Education",
    body: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
    en: ["education", "school", "course", "courses", "learning", "training center", "academy", "university", "books"],
    ar: ["تعليم", "مدرسة", "دورات", "تدريب", "أكاديمية", "جامعة", "كتب"],
  },
  home: {
    label: "Home & living",
    body: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    en: ["home", "furniture", "living", "decor", "interior", "garden", "real estate"],
    ar: ["منزل", "بيت", "أثاث", "ديكور", "عقارات"],
  },
  pets: {
    label: "Pets",
    body: '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>',
    en: ["pet", "pets", "vet", "veterinary", "animal", "animals"],
    ar: ["حيوانات", "حيوان", "أليفة", "بيطري"],
  },
  events: {
    label: "Events",
    body: '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
    en: ["event", "events", "festival", "exhibition", "wedding", "celebration", "occasion"],
    ar: ["فعاليات", "فعالية", "مهرجان", "معرض", "زفاف", "مناسبات"],
  },
  sports: {
    label: "Sports & clubs",
    body: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    en: ["golf", "tennis", "padel", "football", "stadium", "club membership", "equestrian", "horse"],
    ar: ["جولف", "تنس", "بادل", "كرة", "ملعب", "فروسية"],
  },
  gifts: {
    label: "Gifts",
    body: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>',
    en: ["gift", "gifts", "flowers", "florist", "voucher", "vouchers", "rewards"],
    ar: ["هدايا", "هدية", "زهور", "ورد", "قسائم", "مكافآت"],
  },
  offers: {
    label: "Offers (general)",
    body: '<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/>',
    en: [],
    ar: [],
  },
};

/** Used when nothing in the name matches */
export const DEFAULT_ICON = "offers";

export const iconKeys = Object.keys(ICONS);

export const isIconKey = (key: string) => Object.hasOwn(ICONS, key);

/** The icon as a complete SVG (24×24, stroke = currentColor). */
export function iconSvg(key: string) {
  const icon = ICONS[key] ?? ICONS[DEFAULT_ICON];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon.body}</svg>`;
}

/** Every icon, for the picker in the dashboard. */
export function listIcons() {
  return iconKeys.map((key) => ({ key, label: ICONS[key].label, svg: iconSvg(key) }));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The best icon for a category name: the keyword found earliest in the name wins, so "Beauty &
 * Health" gets beauty and "Retail & Services" gets shopping. English words match whole words
 * (plural forms included); Arabic words match anywhere (they take prefixes such as ال).
 */
export function pickIcon(nameEn: string, nameAr = "") {
  const en = ` ${nameEn.toLowerCase().replace(/[^a-z0-9é\s-]/g, " ")} `;
  let best: { key: string; at: number } | null = null;
  for (const [key, icon] of Object.entries(ICONS)) {
    for (const word of icon.en) {
      const match = new RegExp(`(^|[\\s-])${escape(word)}(e?s)?(?=[\\s-])`).exec(en);
      if (match && (!best || match.index < best.at)) best = { key, at: match.index };
    }
  }
  if (best) return best.key;
  for (const [key, icon] of Object.entries(ICONS)) {
    for (const word of icon.ar) {
      const at = nameAr.indexOf(word);
      if (at >= 0 && (!best || at < best.at)) best = { key, at };
    }
  }
  return best?.key ?? DEFAULT_ICON;
}
