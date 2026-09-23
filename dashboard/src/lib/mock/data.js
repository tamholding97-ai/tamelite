// In-memory fixture data for mock mode. Shapes mirror what dashboard-api will return.
// Bilingual fields use the `_en` / `_ar` convention from the root README; the mock
// server resolves them from Accept-Language exactly like the real API will.

export const DEMO_CREDENTIALS = { email: "admin@temelite.com", password: "password123" };

export const roles = [
  { id: "r1", key: "super_admin", name_en: "Admin", name_ar: "مسؤول", description_en: "Full access to every module and setting.", description_ar: "صلاحية كاملة على جميع الوحدات والإعدادات." },
  { id: "r2", key: "manager", name_en: "Manager", name_ar: "مدير", description_en: "Manages admins and day-to-day operations.", description_ar: "يدير المسؤولين والعمليات اليومية." },
  { id: "r3", key: "editor", name_en: "Editor", name_ar: "محرر", description_en: "Creates and updates content.", description_ar: "ينشئ المحتوى ويحدّثه." },
  { id: "r4", key: "viewer", name_en: "Viewer", name_ar: "مشاهد", description_en: "Read-only access to reports.", description_ar: "صلاحية قراءة فقط للتقارير." },
];

export const permissions = [
  { key: "users.view", group: "users", name_en: "View admins", name_ar: "عرض المسؤولين" },
  { key: "users.create", group: "users", name_en: "Invite admins", name_ar: "دعوة المسؤولين" },
  { key: "users.edit", group: "users", name_en: "Change admin roles", name_ar: "تغيير أدوار المسؤولين" },
  { key: "users.suspend", group: "users", name_en: "Suspend admins", name_ar: "إيقاف المسؤولين" },
  { key: "roles.view", group: "roles", name_en: "View roles", name_ar: "عرض الأدوار" },
  { key: "roles.manage", group: "roles", name_en: "Manage roles and permissions", name_ar: "إدارة الأدوار والصلاحيات" },
  { key: "cardRequests.view", group: "cardRequests", name_en: "View card requests", name_ar: "عرض طلبات البطاقات" },
  { key: "cardRequests.create", group: "cardRequests", name_en: "Add card requests", name_ar: "إضافة طلبات البطاقات" },
  { key: "cardRequests.review", group: "cardRequests", name_en: "Approve or reject card requests", name_ar: "قبول أو رفض طلبات البطاقات" },
  { key: "notifications.send", group: "notifications", name_en: "Send notifications", name_ar: "إرسال الإشعارات" },
  { key: "settings.view", group: "settings", name_en: "View settings", name_ar: "عرض الإعدادات" },
  { key: "settings.manage", group: "settings", name_en: "Change settings", name_ar: "تغيير الإعدادات" },
];

export const rolePermissions = {
  r1: permissions.map((p) => p.key),
  r2: ["users.view", "users.create", "users.edit", "users.suspend", "roles.view", "cardRequests.view", "cardRequests.create", "cardRequests.review", "notifications.send", "settings.view"],
  r3: ["users.view", "cardRequests.view", "cardRequests.create", "notifications.send", "settings.view"],
  r4: ["users.view", "roles.view", "cardRequests.view", "settings.view"],
};

const people = [
  ["Mohammed Al-Kuwari", "r1"], ["Omar Haddad", "r2"], ["Sara Nasser", "r3"], ["Yousef Rahman", "r2"],
  ["Layla Mansour", "r4"], ["Hamad Al-Sulaiti", "r3"], ["Noor Aziz", "r4"], ["Faisal Qureshi", "r3"],
  ["Aisha Karim", "r2"], ["Tariq Saleh", "r4"], ["Dana Farouk", "r3"], ["Khalid Jaber", "r4"],
  ["Reem Al-Mohannadi", "r2"], ["Ahmed Bakr", "r3"], ["Huda Sayed", "r4"], ["Ibrahim Nour", "r4"],
  ["Lina Haddad", "r3"], ["Majid Hassan", "r4"], ["Salma Idris", "r3"], ["Ziad Khoury", "r4"],
  ["Fatima Al-Marri", "r2"], ["Rami Aboud", "r4"], ["Jana Yassin", "r3"], ["Bilal Osman", "r4"],
];

const statuses = ["active", "active", "active", "active", "invited", "active", "suspended", "active"];
const DAY = 24 * 60 * 60 * 1000;

export const users = people.map(([name, roleId], i) => {
  const status = i === 0 ? "active" : statuses[i % statuses.length];
  const handle = name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
  return {
    id: `u${i + 1}`,
    name,
    email: i === 0 ? DEMO_CREDENTIALS.email : `${handle}@temelite.com`,
    roleId,
    status,
    createdAt: new Date(Date.now() - (180 - i * 6) * DAY).toISOString(),
    lastLoginAt: status === "invited" ? null : new Date(Date.now() - ((i * 7) % 30) * 3.3 * 60 * 60 * 1000).toISOString(),
  };
});

export const settings = {
  organizationName: "Urban Point",
  supportEmail: "support@temelite.com",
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
    { plan: "vip", count: 3240 },
    { plan: "premium", count: 4994 },
    { plan: "basic", count: 4613 },
  ],
};

export const cardRequests = [
  { id: "cr1", name: "Sarah Al-Mansouri", email: "sarah@example.com", cardType: "vip", status: "pending", requestedAt: "2026-09-15T09:12:00Z" },
  { id: "cr2", name: "Ahmed Hassan", email: "ahmed@example.com", cardType: "premium", status: "approved", requestedAt: "2026-09-14T14:40:00Z" },
  { id: "cr3", name: "Layla Khalid", email: "layla@example.com", cardType: "vip", status: "pending", requestedAt: "2026-09-14T08:05:00Z" },
  { id: "cr4", name: "Omar Farouk", email: "omar@example.com", cardType: "basic", status: "rejected", requestedAt: "2026-09-13T16:22:00Z" },
  { id: "cr5", name: "Fatima Nasser", email: "fatima@example.com", cardType: "premium", status: "approved", requestedAt: "2026-09-12T11:30:00Z" },
  { id: "cr6", name: "Khalid Ibrahim", email: "khalid@example.com", cardType: "basic", status: "pending", requestedAt: "2026-09-12T10:02:00Z" },
  { id: "cr7", name: "Mona Saeed", email: "mona@example.com", cardType: "vip", status: "approved", requestedAt: "2026-09-11T13:45:00Z" },
  { id: "cr8", name: "Yousef Karim", email: "yousef@example.com", cardType: "premium", status: "pending", requestedAt: "2026-09-10T09:50:00Z" },
];
