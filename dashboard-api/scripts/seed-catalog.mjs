// Empties the catalog (categories, sub-categories, partners, their branches, offers, liked offers, partner applications,
// category usage and their pictures) and fills it with a small, clean sample: 5 main categories
// with sub-categories, 12 partners with their branches in Doha, and their offers.
//
//   node --experimental-strip-types scripts/seed-catalog.mjs          shows what would be emptied
//   node --experimental-strip-types scripts/seed-catalog.mjs --yes    empties and fills it
//
// Reads DATABASE_URL like db.mjs (.env.production with NODE_ENV=production, else .env.local).
// Take a backup first on a real server. Members, admins, card types and settings aren't touched.
import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { iconSvg, pickIcon } from "../src/lib/category-icons.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const envFile = process.env.NODE_ENV === "production" ? ".env.production" : ".env.local";
for (const file of [envFile, ".env"]) {
  const path = join(root, file);
  if (existsSync(path)) process.loadEnvFile(path);
}
if (!process.env.DATABASE_URL) {
  console.error(`DATABASE_URL is not set (${envFile}).`);
  process.exit(1);
}
const confirmed = process.argv.includes("--yes");

// ---------------------------------------------------------------- the sample
// Main categories and their sub-categories (emoji icon; `plans` = only these plans may open it)
const CATEGORIES = [
  {
    en: "Food & Beverages",
    ar: "المأكولات والمشروبات",
    descEn: "Restaurants, cafés and fine dining across Qatar",
    descAr: "مطاعم ومقاهٍ ومطاعم فاخرة في أنحاء قطر",
    subs: [
      { key: "restaurants", en: "Restaurants", ar: "مطاعم", icon: "🍽️" },
      { key: "cafes", en: "Cafés & Bakeries", ar: "مقاهٍ ومخابز", icon: "☕" },
      { key: "fine", en: "Fine Dining", ar: "مطاعم فاخرة", icon: "🍷", plans: ["premium", "vip"] },
    ],
  },
  {
    en: "Beauty & Health",
    ar: "الجمال والصحة",
    descEn: "Spas, salons and fitness clubs",
    descAr: "منتجعات صحية وصالونات ونوادٍ رياضية",
    subs: [
      { key: "spa", en: "Spas & Massage", ar: "سبا ومساج", icon: "💆" },
      { key: "salon", en: "Salons", ar: "صالونات", icon: "💇" },
      { key: "fitness", en: "Fitness", ar: "اللياقة البدنية", icon: "🏋️" },
    ],
  },
  {
    en: "Fun & Leisure",
    ar: "الترفيه والتسلية",
    descEn: "Family fun, cinemas and beach clubs",
    descAr: "ترفيه عائلي وسينما ونوادٍ شاطئية",
    subs: [
      { key: "family", en: "Family Entertainment", ar: "ترفيه عائلي", icon: "🎡" },
      { key: "cinema", en: "Cinemas", ar: "سينما", icon: "🎬" },
      { key: "beach", en: "Beach Clubs", ar: "نوادٍ شاطئية", icon: "🏖️", plans: ["premium", "vip"] },
    ],
  },
  {
    en: "Retail & Services",
    ar: "التسوق والخدمات",
    descEn: "Fashion, electronics and car care",
    descAr: "أزياء وإلكترونيات والعناية بالسيارات",
    subs: [
      { key: "fashion", en: "Fashion", ar: "أزياء", icon: "👗" },
      { key: "electronics", en: "Electronics", ar: "إلكترونيات", icon: "📱" },
      { key: "car", en: "Car Services", ar: "خدمات السيارات", icon: "🚗" },
    ],
  },
  {
    en: "Tours & Activities",
    ar: "الجولات والأنشطة",
    descEn: "Desert safaris and trips at sea",
    descAr: "رحلات سفاري في الصحراء ورحلات بحرية",
    subs: [
      { key: "desert", en: "Desert Safari", ar: "رحلات السفاري", icon: "🐪" },
      { key: "sea", en: "Sea Trips", ar: "رحلات بحرية", icon: "⛵" },
    ],
  },
];

// Places in Doha (lat, lng)
const AT = {
  pearl: ["The Pearl – Porto Arabia", "اللؤلؤة – بورتو أرابيا", "Porto Arabia, The Pearl-Qatar", "بورتو أرابيا، اللؤلؤة", 25.3701, 51.5507],
  westBay: ["West Bay", "الخليج الغربي", "Diplomatic Area, West Bay", "المنطقة الدبلوماسية، الخليج الغربي", 25.3241, 51.5268],
  souq: ["Souq Waqif", "سوق واقف", "Souq Waqif, Old Doha", "سوق واقف، الدوحة القديمة", 25.2867, 51.5333],
  lusail: ["Lusail Boulevard", "بوليفارد لوسيل", "Al Saad Plaza, Lusail", "ساحة السعد، لوسيل", 25.4178, 51.4981],
  katara: ["Katara", "كتارا", "Katara Cultural Village", "الحي الثقافي كتارا", 25.3593, 51.5262],
  msheireb: ["Msheireb Downtown", "مشيرب قلب الدوحة", "Msheireb Downtown Doha", "مشيرب قلب الدوحة", 25.2869, 51.5262],
  wakrah: ["Al Wakrah", "الوكرة", "Al Wakrah Souq", "سوق الوكرة", 25.1716, 51.6034],
  aspire: ["Aspire Zone", "أسباير زون", "Aspire Zone, Al Waab", "أسباير زون، الوعب", 25.2641, 51.4431],
  festival: ["Doha Festival City", "دوحة فستيفال سيتي", "Doha Festival City, Umm Salal", "دوحة فستيفال سيتي، أم صلال", 25.3961, 51.4412],
  villaggio: ["Villaggio", "فيلاجيو", "Villaggio Mall, Al Waab", "فيلاجيو مول، الوعب", 25.2601, 51.4381],
  sealine: ["Sealine", "سيلين", "Sealine Beach, Mesaieed", "شاطئ سيلين، مسيعيد", 24.9043, 51.5681],
  oldPort: ["Old Doha Port", "ميناء الدوحة القديم", "Mina District, Old Doha Port", "حي الميناء، ميناء الدوحة القديم", 25.2951, 51.5501],
};

// Partners: main category, branches (place + sub-category), offers
const PARTNERS = [
  {
    en: "Pearl Sushi House", ar: "بيرل سوشي هاوس", main: 0, phone: "+974 4400 1101", email: "hello@pearlsushi.qa",
    branches: [["pearl", "restaurants"], ["lusail", "restaurants"]],
    offers: [
      { en: "Buy 1 All-You-Can-Eat Sushi, Get 1 Free", ar: "اشترِ بوفيه سوشي مفتوح واحصل على الثاني مجانًا", was: 199, now: 99.5, terms: ["Dine-in only. Valid Saturday to Thursday.", "داخل المطعم فقط. صالح من السبت إلى الخميس."] },
      { en: "20% off the total bill", ar: "خصم 20% على إجمالي الفاتورة", terms: ["Up to 6 guests. Not with other offers.", "حتى 6 أشخاص. لا يجمع مع عروض أخرى."] },
    ],
  },
  {
    en: "Al Bidda Café", ar: "مقهى البدع", main: 0, phone: "+974 4400 1202", email: "hello@albiddacafe.qa",
    branches: [["souq", "cafes"], ["msheireb", "cafes"], ["katara", "cafes"]],
    offers: [
      { en: "Buy 3 Specialty Drinks, Get 1 Free", ar: "اشترِ 3 مشروبات مختصة واحصل على الرابع مجانًا", was: 112, now: 84, terms: ["Equal or lesser value drink is free.", "المشروب المجاني بقيمة مساوية أو أقل."] },
      { en: "Breakfast for Two", ar: "فطور لشخصين", was: 150, now: 99, only: ["souq"], terms: ["Served until 11:30 am.", "يقدم حتى الساعة 11:30 صباحًا."] },
    ],
  },
  {
    en: "Lusail Grill & Terrace", ar: "لوسيل جريل آند تيراس", main: 0, phone: "+974 4400 1303", email: "reservations@lusailgrill.qa",
    branches: [["lusail", "fine"]],
    offers: [{ en: "Chef's Tasting Menu for Two", ar: "قائمة تذوق الشيف لشخصين", was: 780, now: 520, terms: ["Book 24 hours ahead.", "يلزم الحجز قبل 24 ساعة."] }],
  },
  {
    en: "Serenity Spa", ar: "سيرينيتي سبا", main: 1, phone: "+974 4400 2101", email: "relax@serenityspa.qa",
    branches: [["westBay", "spa"], ["pearl", "spa"]],
    offers: [
      { en: "60-Minute Massage + Free Steam Session", ar: "مساج 60 دقيقة مع جلسة بخار مجانية", was: 450, now: 315, terms: ["By appointment.", "بموعد مسبق."] },
      { en: "Couples Spa Day", ar: "يوم سبا للأزواج", was: 1200, now: 840, only: ["westBay"], starts: 7, terms: ["Weekdays only.", "أيام الأسبوع فقط."] },
    ],
  },
  {
    en: "Glow Beauty Lounge", ar: "جلو بيوتي لاونج", main: 1, phone: "+974 4400 2202", email: "book@glowbeauty.qa",
    branches: [["villaggio", "salon"], ["festival", "salon"]],
    offers: [{ en: "Haircut & Blow-Dry at 30% Off", ar: "قص وتصفيف الشعر بخصم 30%", was: 260, now: 182, terms: ["Ladies' salon.", "صالون نسائي."] }],
  },
  {
    en: "Aspire Fitness Club", ar: "نادي أسباير للياقة", main: 1, phone: "+974 4400 2303", email: "join@aspirefitness.qa",
    branches: [["aspire", "fitness"]],
    offers: [{ en: "3-Month Membership: Pay for 2", ar: "اشتراك 3 أشهر: ادفع شهرين", was: 1350, now: 900, terms: ["New members only.", "للأعضاء الجدد فقط."] }],
  },
  {
    en: "FunZone Family Park", ar: "فن زون فاميلي بارك", main: 2, phone: "+974 4400 3101", email: "fun@funzone.qa",
    branches: [["festival", "family"], ["villaggio", "family"]],
    offers: [{ en: "Family Pass for 4 at 25% Off", ar: "تذكرة عائلية لأربعة أشخاص بخصم 25%", was: 400, now: 300, terms: ["Children under 3 go free.", "الأطفال دون 3 سنوات مجانًا."] }],
  },
  {
    en: "Starlight Cinemas", ar: "ستارلايت سينما", main: 2, phone: "+974 4400 3202", email: "tickets@starlight.qa",
    branches: [["lusail", "cinema"], ["festival", "cinema"]],
    offers: [{ en: "2 Movie Tickets + Popcorn Combo", ar: "تذكرتا سينما مع وجبة فشار", was: 150, now: 95, terms: ["Standard screens.", "القاعات العادية."] }],
  },
  {
    en: "Blue Lagoon Beach Club", ar: "نادي بلو لاجون الشاطئي", main: 2, phone: "+974 4400 3303", email: "club@bluelagoon.qa",
    branches: [["pearl", "beach"]],
    offers: [{ en: "Day Pass with Lunch", ar: "دخول يومي مع الغداء", was: 350, now: 245, terms: ["Towel and sunbed included.", "يشمل المنشفة والكرسي الشاطئي."] }],
  },
  {
    en: "Urban Threads", ar: "أربن ثريدز", main: 3, phone: "+974 4400 4101", email: "shop@urbanthreads.qa",
    branches: [["villaggio", "fashion"], ["msheireb", "fashion"]],
    offers: [{ en: "15% off new arrivals", ar: "خصم 15% على التشكيلة الجديدة", terms: ["Show your TAM Elite card at the till.", "أظهر بطاقة TAM Elite عند الدفع."] }],
  },
  {
    en: "AutoCare Express", ar: "أوتو كير إكسبريس", main: 3, phone: "+974 4400 4202", email: "service@autocare.qa",
    branches: [["wakrah", "car"], ["aspire", "car"]],
    offers: [{ en: "Full Car Detailing at 40% Off", ar: "تنظيف شامل للسيارة بخصم 40%", was: 500, now: 300, terms: ["Saloon cars; SUVs add QR 50.", "سيارات السيدان؛ الدفع الرباعي بإضافة 50 ريالًا."] }],
  },
  {
    en: "Doha Desert Adventures", ar: "مغامرات صحراء الدوحة", main: 4, phone: "+974 4400 5101", email: "trips@dohadesert.qa",
    branches: [["sealine", "desert"], ["oldPort", "sea"]],
    offers: [
      { en: "Half-Day Desert Safari & Dune Bashing", ar: "رحلة سفاري نصف يوم وتطعيس", was: 600, now: 420, only: ["sealine"], terms: ["Hotel pick-up included.", "يشمل التوصيل من الفندق."] },
      { en: "Sunset Dhow Cruise for Two", ar: "رحلة داو عند الغروب لشخصين", was: 380, now: 266, only: ["oldPort"], terms: ["Drinks and snacks on board.", "مشروبات ووجبات خفيفة على متن القارب."] },
    ],
  },
];

// ---------------------------------------------------------------- run
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
await client.connect();
const q = async (text, values) => (await client.query(text, values)).rows;
const one = async (text, values) => (await q(text, values))[0];

const counts = await one(`SELECT
  (SELECT count(*) FROM categories)::int AS categories, (SELECT count(*) FROM partners)::int AS partners,
  (SELECT count(*) FROM partner_branches)::int AS branches, (SELECT count(*) FROM offers)::int AS offers,
  (SELECT count(*) FROM member_favorite_offers)::int AS liked,
  (SELECT count(*) FROM member_favorite_partners)::int + (SELECT count(*) FROM member_favorite_branches)::int AS liked_places, (SELECT count(*) FROM offer_redemptions)::int AS redemptions, (SELECT count(*) FROM qr_scans)::int AS scans, (SELECT count(*) FROM partner_users)::int AS partner_app_accounts, (SELECT count(*) FROM partner_promotions)::int AS promotions, (SELECT count(*) FROM popular_locations)::int AS popular_locations, (SELECT count(*) FROM member_usage_events WHERE kind = 'category')::int AS usage,
  (SELECT count(*) FROM attachments WHERE owner_type IN ('category', 'offer', 'partner', 'branch'))::int AS pictures,
  (SELECT count(*) FROM partner_applications)::int AS applications`);
console.log("Now in the database:", counts);
if (!confirmed) {
  console.log("Nothing changed. Run again with --yes to empty these and load the sample.");
  await client.end();
  process.exit(0);
}

const admin = await one(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.key = 'super_admin' ORDER BY u.created_at LIMIT 1`);
const by = admin?.id ?? null;
const plans = (await q(`SELECT key FROM card_types WHERE is_active`)).map((r) => r.key);

await client.query("BEGIN");
try {
  // Empty: things that point at the catalog first
  await client.query(`DELETE FROM member_favorite_offers`);
  await client.query(`DELETE FROM member_favorite_branches`);
  await client.query(`DELETE FROM member_favorite_partners`);
  // Partner applications point at the categories (a fresh catalog has none)
  await client.query(`DELETE FROM partner_applications`);
  // Test redemptions point at the sample offers (shown in the counts above before anything is emptied)
  // Scans and partner app accounts belong to the sample partners too
  await client.query(`DELETE FROM qr_scans`);
  await client.query(`DELETE FROM offer_redemptions`);
  await client.query(`DELETE FROM partner_user_sign_ins`);
  await client.query(`DELETE FROM partner_user_sessions`);
  await client.query(`DELETE FROM partner_users`);
  // Partner promotions (and their pictures) belong to the sample partners too
  await client.query(`DELETE FROM attachments WHERE owner_type = 'promotion'`);
  await client.query(`DELETE FROM partner_promotions`);
  await client.query(`DELETE FROM offer_branches`);
  await client.query(`DELETE FROM attachments WHERE owner_type IN ('category', 'offer', 'partner', 'branch')`);
  await client.query(`DELETE FROM offers`);
  await client.query(`DELETE FROM partner_branches`);
  await client.query(`DELETE FROM partners`);
  // Popular locations (and their pictures): the sample branches were in them
  await client.query(`DELETE FROM attachments WHERE owner_type = 'location'`);
  await client.query(`DELETE FROM popular_locations`);
  await client.query(`DELETE FROM member_usage_events WHERE kind = 'category'`);
  await client.query(`DELETE FROM categories WHERE parent_id IS NOT NULL`);
  await client.query(`DELETE FROM categories`);

  // Categories
  const subId = {};
  const mainId = [];
  for (const [i, c] of CATEGORIES.entries()) {
    const key = pickIcon(c.en, c.ar);
    const { id } = await one(
      `INSERT INTO categories (name_en, name_ar, description_en, description_ar, sort_order, allows_children, icon_key, icon_auto, icon_svg, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, true, $6, true, $7, $8, $8) RETURNING id`,
      [c.en, c.ar, c.descEn, c.descAr, (i + 1) * 10, key, iconSvg(key), by],
    );
    mainId.push(id);
    for (const [j, s] of c.subs.entries()) {
      const restricted = Boolean(s.plans);
      const sub = await one(
        `INSERT INTO categories (parent_id, name_en, name_ar, icon, sort_order, restricted, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
        [id, s.en, s.ar, s.icon, (j + 1) * 10, restricted, by],
      );
      subId[s.key] = sub.id;
      if (restricted) {
        await client.query(`INSERT INTO category_card_types (category_id, card_type_key) SELECT $1, unnest($2::text[])`, [
          sub.id,
          s.plans.filter((p) => plans.includes(p)),
        ]);
      }
    }
  }

  // Opening hours by sub-category: 7 days (1 = Monday), each with its time ranges; [] = closed
  const week = (every, changes = {}) => [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots: changes[day] ?? every }));
  const r = (opens, closes) => ({ opens, closes });
  const HOURS = {
    restaurants: week([r("12:00", "15:30"), r("18:30", "23:30")], { 4: [r("12:00", "15:30"), r("18:30", "01:00")], 5: [r("13:00", "01:00")] }),
    cafes: week([r("07:00", "23:00")], { 5: [r("13:00", "23:59")] }),
    fine: week([r("18:00", "23:30")], { 1: [] }),
    spa: week([r("10:00", "22:00")], { 5: [r("14:00", "22:00")] }),
    salon: week([r("10:00", "22:00")], { 5: [] }),
    fitness: week([r("00:00", "24:00")]),
    family: week([r("10:00", "22:00")], { 4: [r("10:00", "24:00")], 5: [r("14:00", "24:00")], 6: [r("10:00", "24:00")] }),
    cinema: week([r("11:00", "02:00")]),
    beach: week([r("08:00", "20:00")]),
    fashion: week([r("10:00", "22:00")], { 5: [r("14:00", "22:00")] }),
    car: week([r("07:30", "12:30"), r("16:00", "21:00")], { 5: [] }),
    desert: week([r("06:00", "18:00")]),
    sea: week([r("08:00", "17:00")], { 2: [] }),
  };

  const points = (text) => text.split(/(?<=\.)\s+/).filter(Boolean);

  // About each place (the "Description" on its page in the app)
  const ABOUT = {
    "Pearl Sushi House": [
      "Fresh sushi, sashimi and Japanese hot dishes, made to order by our chefs with fish flown in every week.",
      "سوشي وساشيمي وأطباق يابانية ساخنة يحضرها طهاتنا عند الطلب، مع أسماك طازجة تصل كل أسبوع.",
    ],
    "Al Bidda Café": [
      "A cosy neighbourhood café for specialty coffee, fresh pastries and all-day breakfast.",
      "مقهى دافئ في الحي للقهوة المختصة والمعجنات الطازجة والفطور طوال اليوم.",
    ],
    "Lusail Grill & Terrace": [
      "Prime steaks and seafood from the charcoal grill, served on a terrace overlooking Lusail Boulevard.",
      "شرائح لحم فاخرة ومأكولات بحرية مشوية على الفحم، تقدم على تراس يطل على بوليفارد لوسيل.",
    ],
    "Serenity Spa": [
      "Massages, facials and hammam rituals in a calm, private setting.",
      "جلسات مساج وعناية بالبشرة وطقوس الحمام في أجواء هادئة وخاصة.",
    ],
    "Glow Beauty Lounge": [
      "Hair, nails and make-up by experienced stylists, in a relaxed ladies' salon.",
      "الشعر والأظافر والمكياج على أيدي خبيرات، في صالون نسائي مريح.",
    ],
    "Aspire Fitness Club": [
      "A 24-hour gym with modern equipment, group classes and personal trainers.",
      "نادٍ رياضي يعمل على مدار 24 ساعة بأجهزة حديثة وحصص جماعية ومدربين شخصيين.",
    ],
    "FunZone Family Park": [
      "Indoor rides, games and play areas for children of every age.",
      "ألعاب ومناطق لعب داخلية للأطفال من جميع الأعمار.",
    ],
    "Starlight Cinemas": [
      "The latest films on big screens with Dolby sound and comfortable seats.",
      "أحدث الأفلام على شاشات كبيرة بصوت دولبي ومقاعد مريحة.",
    ],
    "Blue Lagoon Beach Club": [
      "A private beach with a pool, sunbeds and a beachside restaurant.",
      "شاطئ خاص مع مسبح وكراسي استلقاء ومطعم على الشاطئ.",
    ],
    "Urban Threads": [
      "Everyday and occasion fashion for men and women, with new arrivals every month.",
      "أزياء يومية وللمناسبات للرجال والنساء، مع تشكيلات جديدة كل شهر.",
    ],
    "AutoCare Express": [
      "Car washing, detailing and quick servicing while you wait.",
      "غسيل السيارات وتنظيفها الشامل وصيانة سريعة أثناء انتظارك.",
    ],
    "Doha Desert Adventures": [
      "Desert safaris, dune bashing and dhow cruises with experienced local guides.",
      "رحلات سفاري في الصحراء وتطعيس ورحلات بالقوارب التقليدية مع مرشدين محليين ذوي خبرة.",
    ],
  };

  // Partners, branches, offers
  let branchCount = 0;
  let offerCount = 0;
  for (const p of PARTNERS) {
    const partner = await one(
      `INSERT INTO partners (name_en, name_ar, category_id, phone, email, status, created_by, updated_by, description_en, description_ar, joined_at)
       VALUES ($1, $2, $3, $4, $5, 'active', $6, $6, $7, $8, now() - make_interval(days => $9)) RETURNING id`,
      [p.en, p.ar, mainId[p.main], p.phone, p.email, by, ...(ABOUT[p.en] ?? ["", ""]), PARTNERS.indexOf(p) * 5],
    );
    const branchId = {};
    for (const [k, [place, sub]] of p.branches.entries()) {
      const [nameEn, nameAr, addressEn, addressAr, lat, lng] = AT[place];
      const b = await one(
        `INSERT INTO partner_branches (partner_id, name_en, name_ar, address_en, address_ar, latitude, longitude, category_id, sort_order, created_by, updated_by,
                                       phones, opening_hours)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12) RETURNING id`,
        [
          partner.id,
          nameEn,
          nameAr,
          addressEn,
          addressAr,
          lat,
          lng,
          subId[sub],
          (k + 1) * 10,
          by,
          // Each branch its own landline (the partner's number, last digit = branch); the first also a mobile
          [p.phone.slice(0, -1) + (k + 1), ...(k === 0 ? [`+974 5500 ${p.phone.slice(-4)}`] : [])],
          HOURS[sub] ? JSON.stringify(HOURS[sub]) : null,
        ],
      );
      branchId[place] = b.id;
      branchCount++;
    }
    for (const [k, o] of p.offers.entries()) {
      const offer = await one(
        `INSERT INTO offers (partner_id, title_en, title_ar, description_en, description_ar, terms_en, terms_ar, original_price, offer_price,
                             valid_from, valid_to, all_branches, sort_order, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_DATE + $10::int, '2026-12-31', $11, $12, $13, $13) RETURNING id`,
        [
          partner.id,
          o.en,
          o.ar,
          `${o.en} at ${p.en}, for TAM Elite members.`,
          `${o.ar} في ${p.ar}، لأعضاء TAM Elite.`,
          // Terms are points: one per sentence
          points(o.terms[0]),
          points(o.terms[1]),
          o.was ?? null,
          o.now ?? null,
          o.starts ?? 0,
          !o.only,
          (k + 1) * 10,
          by,
        ],
      );
      if (o.only) {
        await client.query(`INSERT INTO offer_branches (offer_id, branch_id) SELECT $1, unnest($2::uuid[])`, [offer.id, o.only.map((pl) => branchId[pl])]);
      }
      offerCount++;
    }
  }
  // Branches follow their offers, partners their branches (as the API keeps them)
  await client.query(`SELECT * FROM sync_live_status()`);
  await client.query("COMMIT");
  console.log(`Loaded: ${CATEGORIES.length} main categories, ${Object.keys(subId).length} sub-categories, ${PARTNERS.length} partners, ${branchCount} branches, ${offerCount} offers.`);
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Nothing changed:", error.message);
  process.exitCode = 1;
}
await client.end();

// The pictures' files (their rows are gone): categories, offers and partners folders
if (confirmed && !process.exitCode) {
  const uploads = resolve(process.env.UPLOADS_DIR || join(root, "..", "uploads"));
  for (const folder of ["categories", "offers", "partners", "branches"]) {
    const dir = join(uploads, folder);
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
      console.log("Removed picture files in", dir);
    }
  }
}
