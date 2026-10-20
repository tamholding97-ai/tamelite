// In-memory fixture data for mock mode. Shapes mirror what dashboard-api will return.
// Bilingual fields use the `_en` / `_ar` convention (README: English and Arabic); the mock
// server resolves them from Accept-Language exactly like the real API will.

export const DEMO_CREDENTIALS = { email: "superadmin@tamelite.com", password: "password123" };

// Same roles as database/seeds/001_roles_permissions.sql
export const roles = [
  { id: "r1", key: "super_admin", name_en: "Super Admin", name_ar: "المسؤول العام", description_en: "Full access to every module and setting.", description_ar: "صلاحية كاملة على جميع الوحدات والإعدادات." },
  { id: "r2", key: "admin", name_en: "Admin", name_ar: "مسؤول", description_en: "Runs day-to-day operations and adds card requests for the super admin to approve.", description_ar: "يدير العمليات اليومية ويضيف طلبات البطاقات ليوافق عليها المسؤول العام." },
];

// Same starting card types as database/migrations/009_card_types
export const cardTypes = [
  { id: "ct1", key: "free", name_en: "Free", name_ar: "مجانية", tagline_en: "Start saving today", tagline_ar: "ابدأ التوفير اليوم", description_en: "The essentials of the TAM Elite network, free.", description_ar: "أساسيات شبكة TAM Elite مجانًا.", isFree: true, icon: "🎟️", cardColor: "#5B6B7A", isPopular: false, isActive: true, sortOrder: 10 },
  { id: "ct2", key: "premium", name_en: "Premium", name_ar: "بريميوم", tagline_en: "Full access, smarter savings", tagline_ar: "وصول كامل وتوفير أذكى", description_en: "Access the complete partner network with generous discounts across dining, wellness, entertainment and retail.", description_ar: "استمتع بشبكة الشركاء الكاملة مع خصومات سخية في المطاعم والعافية والترفيه والتسوق.", isFree: false, icon: "⭐", cardColor: "#11718C", isPopular: true, isActive: true, sortOrder: 20 },
  { id: "ct3", key: "vip", name_en: "VIP", name_ar: "VIP", tagline_en: "The ultimate TAM Elite experience", tagline_ar: "تجربة TAM Elite المتكاملة", description_en: "Everything in Premium plus priority support and exclusive offers.", description_ar: "كل ما في بريميوم مع دعم ذي أولوية وعروض حصرية.", isFree: false, icon: "👑", cardColor: "#1F2937", isPopular: false, isActive: true, sortOrder: 30 },
];

// Registered members (mobile app sign-ups and approved card requests)
// Membership periods (Administration -> Periods); "none" = free cards
export const periods = [
  { key: "1_month", name_en: "1 month", name_ar: "شهر واحد", months: 1, sortOrder: 10, isActive: true, isSystem: false },
  { key: "3_months", name_en: "3 months", name_ar: "3 أشهر", months: 3, sortOrder: 20, isActive: true, isSystem: false },
  { key: "6_months", name_en: "6 months", name_ar: "6 أشهر", months: 6, sortOrder: 30, isActive: true, isSystem: false },
  { key: "1_year", name_en: "1 year", name_ar: "سنة واحدة", months: 12, sortOrder: 40, isActive: true, isSystem: false },
  { key: "lifetime", name_en: "Lifetime", name_ar: "مدى الحياة", months: null, sortOrder: 50, isActive: false, isSystem: false },
  { key: "none", name_en: "No period", name_ar: "بدون مدة", months: null, sortOrder: 0, isActive: true, isSystem: true },
];

// A card type's price per period: actual price and discount %
export const prices = [
  { cardTypeKey: "premium", periodKey: "1_month", price: 99, discountPercent: 0, isActive: true },
  { cardTypeKey: "premium", periodKey: "3_months", price: 297, discountPercent: 0, isActive: true },
  { cardTypeKey: "premium", periodKey: "6_months", price: 594, discountPercent: 5, isActive: true },
  { cardTypeKey: "premium", periodKey: "1_year", price: 1188, discountPercent: 10, isActive: true },
  { cardTypeKey: "vip", periodKey: "1_month", price: 199, discountPercent: 0, isActive: true },
  { cardTypeKey: "vip", periodKey: "3_months", price: 597, discountPercent: 0, isActive: true },
  { cardTypeKey: "vip", periodKey: "6_months", price: 1194, discountPercent: 5, isActive: true },
  { cardTypeKey: "vip", periodKey: "1_year", price: 2388, discountPercent: 10, isActive: true },
];

export const members = [
  { id: "m1", name: "Mona Saeed", email: "mona@example.com", phone: "+974 5512 3344", status: "active", source: "mobile_app", cardType: "vip", cardActivatedAt: "2026-09-11T14:00:00Z", mustChangePassword: false, createdAt: "2026-08-02T10:00:00Z", cardNumber: "901000000017", membershipPeriod: "1_month", membershipStart: "2026-09-11", membershipEnd: "2026-10-10", lastActiveAt: new Date(Date.now() - 2 * 60_000).toISOString(), timeOnAppSeconds: 19_560 },
  { id: "m2", name: "Ahmed Hassan", email: "ahmed@example.com", phone: "+974 5533 7788", status: "active", source: "admin_request", cardType: "premium", cardActivatedAt: "2026-09-14T15:00:00Z", mustChangePassword: true, createdAt: "2026-09-14T15:00:00Z", cardNumber: "901000000025", membershipPeriod: "1_year", membershipStart: "2026-09-14", membershipEnd: "2027-09-13", lastActiveAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), timeOnAppSeconds: 2_700 },
  { id: "m3", name: "Khalid Ibrahim", email: "khalid@example.com", phone: "+974 5566 1122", status: "waiting", source: "mobile_app", cardType: null, cardActivatedAt: null, mustChangePassword: false, createdAt: "2026-09-12T09:00:00Z", lastActiveAt: null, timeOnAppSeconds: 0 },
];

export const permissions = [
  { key: "users.view", group: "users", name_en: "View admins", name_ar: "عرض المسؤولين" },
  { key: "users.create", group: "users", name_en: "Invite admins", name_ar: "دعوة المسؤولين" },
  { key: "users.addDirect", group: "users", name_en: "Add admins and set their passwords", name_ar: "إضافة المسؤولين وتعيين كلمات مرورهم" },
  { key: "users.edit", group: "users", name_en: "Change admin roles", name_ar: "تغيير أدوار المسؤولين" },
  { key: "users.suspend", group: "users", name_en: "Suspend admins", name_ar: "إيقاف المسؤولين" },
  { key: "roles.view", group: "roles", name_en: "View roles", name_ar: "عرض الأدوار" },
  { key: "roles.manage", group: "roles", name_en: "Manage roles and permissions", name_ar: "إدارة الأدوار والصلاحيات" },
  { key: "cardRequests.view", group: "cardRequests", name_en: "View card requests", name_ar: "عرض طلبات البطاقات" },
  { key: "cardRequests.create", group: "cardRequests", name_en: "Add card requests", name_ar: "إضافة طلبات البطاقات" },
  { key: "cardRequests.review", group: "cardRequests", name_en: "Approve or reject card requests", name_ar: "قبول أو رفض طلبات البطاقات" },
  { key: "cardRequests.manage", group: "cardRequests", name_en: "Edit and delete card requests", name_ar: "تعديل طلبات البطاقات وحذفها" },
  { key: "members.view", group: "members", name_en: "View members", name_ar: "عرض الأعضاء" },
  { key: "members.manage", group: "members", name_en: "Edit, suspend and deactivate members", name_ar: "تعديل الأعضاء وإيقافهم وإلغاء تفعيلهم" },
  { key: "cardTypes.manage", group: "cardTypes", name_en: "Add, edit and delete card types", name_ar: "إضافة أنواع البطاقات وتعديلها وحذفها" },
  { key: "notifications.send", group: "notifications", name_en: "Send notifications", name_ar: "إرسال الإشعارات" },
  { key: "settings.view", group: "settings", name_en: "View settings", name_ar: "عرض الإعدادات" },
  { key: "settings.manage", group: "settings", name_en: "Change settings", name_ar: "تغيير الإعدادات" },
  { key: "errorLogs.view", group: "errorLogs", name_en: "View error logs", name_ar: "عرض سجل الأخطاء" },
  { key: "reports.view", group: "reports", name_en: "View reports", name_ar: "عرض التقارير" },
  { key: "partners.manage", group: "partners", name_en: "Add, edit and deactivate partners", name_ar: "إضافة الشركاء وتعديلهم وإلغاء تفعيلهم" },
  { key: "offers.manage", group: "offers", name_en: "Add, edit and deactivate offers", name_ar: "إضافة العروض وتعديلها وإلغاء تفعيلها" },
  { key: "categories.manage", group: "categories", name_en: "Add, edit and deactivate categories", name_ar: "إضافة الفئات وتعديلها وإلغاء تفعيلها" },
];

export const rolePermissions = {
  r1: permissions.map((p) => p.key),
  r2: ["users.view", "users.create", "users.edit", "users.suspend", "roles.view", "cardRequests.view", "cardRequests.create", "members.view", "notifications.send", "settings.view"],
};

const people = [
  ["Super Admin", "r1"], ["Admin", "r2"], ["Omar Haddad", "r2"], ["Sara Nasser", "r2"],
  ["Yousef Rahman", "r2"], ["Layla Mansour", "r2"], ["Hamad Al-Sulaiti", "r2"], ["Noor Aziz", "r2"],
  ["Faisal Qureshi", "r2"], ["Aisha Karim", "r2"], ["Tariq Saleh", "r2"], ["Dana Farouk", "r2"],
];

const statuses = ["active", "active", "active", "active", "invited", "active", "suspended", "active"];
const DAY = 24 * 60 * 60 * 1000;

export const users = people.map(([name, roleId], i) => {
  const status = i < 2 ? "active" : statuses[i % statuses.length];
  const handle = name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
  return {
    id: `u${i + 1}`,
    name,
    email: i === 0 ? DEMO_CREDENTIALS.email : i === 1 ? "admin@tamelite.com" : `${handle}@tamelite.com`,
    roleId,
    status,
    createdAt: new Date(Date.now() - (180 - i * 6) * DAY).toISOString(),
    lastLoginAt: status === "invited" ? null : new Date(Date.now() - ((i * 7) % 30) * 3.3 * 60 * 60 * 1000).toISOString(),
  };
});

export const settings = {
  organizationName: "TAM Elite",
  supportEmail: "hello@tamelite.com",
  defaultLocale: "en",
  sessionTimeoutMinutes: 480,
};

// ----- Overview (numbers from the Figma design) -----
export const overview = {
  activeMembers: 8234,
  monthlyRevenue: 48320,
  kpis: {
    totalUsers: { value: 12847, changePct: 0.062, delta: 746 },
    activatedCards: { value: 8234, activationRate: 0.64, delta: 312 },
    partners: { value: 342, delta: 18 },
    waitingList: { value: 1205, converted: -87 },
    monthlyRevenue: { value: 48320, changePct: 0.011 },
  },
  growth: [
    { month: "2026-01", users: 8120, revenue: 31200 },
    { month: "2026-02", users: 8840, revenue: 33050 },
    { month: "2026-03", users: 9380, revenue: 35400 },
    { month: "2026-04", users: 10010, revenue: 37900 },
    { month: "2026-05", users: 10720, revenue: 40150 },
    { month: "2026-06", users: 11180, revenue: 42600 },
    { month: "2026-07", users: 11650, revenue: 44800 },
    { month: "2026-08", users: 12101, revenue: 47790 },
    { month: "2026-09", users: 12847, revenue: 48320 },
  ],
  subscriptions: [
    { plan: "vip", name: "VIP", count: 3240 },
    { plan: "premium", name: "Premium", count: 4994 },
    { plan: "free", name: "Free", count: 4613 },
  ],
};

export const cardRequests = [
  { id: "cr1", name: "Sarah Al-Mansouri", email: "sarah@example.com", cardType: "vip", status: "pending", requestedAt: "2026-09-15T09:12:00Z" },
  { id: "cr2", name: "Ahmed Hassan", email: "ahmed@example.com", cardType: "premium", status: "approved", requestedAt: "2026-09-14T14:40:00Z" },
  { id: "cr3", name: "Layla Khalid", email: "layla@example.com", cardType: "vip", status: "pending", requestedAt: "2026-09-14T08:05:00Z" },
  { id: "cr4", name: "Omar Farouk", email: "omar@example.com", cardType: "free", status: "rejected", requestedAt: "2026-09-13T16:22:00Z" },
  { id: "cr5", name: "Fatima Nasser", email: "fatima@example.com", cardType: "premium", status: "approved", requestedAt: "2026-09-12T11:30:00Z" },
  { id: "cr6", name: "Khalid Ibrahim", email: "khalid@example.com", cardType: "free", status: "pending", requestedAt: "2026-09-12T10:02:00Z" },
  { id: "cr7", name: "Mona Saeed", email: "mona@example.com", cardType: "vip", status: "approved", requestedAt: "2026-09-11T13:45:00Z" },
  { id: "cr8", name: "Yousef Karim", email: "yousef@example.com", cardType: "premium", status: "pending", requestedAt: "2026-09-10T09:50:00Z" },
];

// Subscription plan benefits (by card type key); never deleted, only made inactive
export const benefits = [
  { id: "b1", cardTypeKey: "premium", icon: "🍽️", title_en: "Full Network Access", title_ar: "وصول كامل للشبكة", detail_en: "All 200+ partner locations", detail_ar: "أكثر من 200 موقع شريك", sortOrder: 10, isActive: true },
  { id: "b2", cardTypeKey: "premium", icon: "💰", title_en: "Up to 30% Off", title_ar: "خصم حتى 30%", detail_en: "Premium discounts on all categories", detail_ar: "خصومات مميزة في جميع الفئات", sortOrder: 20, isActive: true },
  { id: "b3", cardTypeKey: "vip", icon: "📞", title_en: "Priority Support", title_ar: "دعم ذو أولوية", detail_en: "1h response customer service", detail_ar: "استجابة خلال ساعة", sortOrder: 10, isActive: true },
  { id: "b4", cardTypeKey: "free", icon: "✨", title_en: "Monthly Highlights", title_ar: "أبرز العروض الشهرية", detail_en: "Curated monthly partner picks", detail_ar: "مختارات شهرية من الشركاء", sortOrder: 10, isActive: true },
];
