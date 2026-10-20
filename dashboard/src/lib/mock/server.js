// A tiny in-browser stand-in for dashboard-api. It follows the API contract (docs/api-standard.md):
//   200/201 -> { success: true, data }
//   400     -> { success: false, message, code }   (all normal errors)
//   401     -> { success: false, message, code }   (token problems only)
import * as db from "./data";
import { nextPeriod, todayIso } from "@/lib/membership";

const LATENCY_MS = 350;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ok = (data, status = 200) => ({ status, body: { success: true, data } });
const fail = (code, message, status = 400) => ({ status, body: { success: false, message, code } });

const pick = (item, field, locale) => item[`${field}_${locale}`] ?? item[`${field}_en`];

const localizeRole = (role, locale) => ({
  id: role.id,
  key: role.key,
  name: pick(role, "name", locale),
  description: pick(role, "description", locale),
  nameEn: role.name_en,
  nameAr: role.name_ar,
  descriptionEn: role.description_en ?? "",
  descriptionAr: role.description_ar ?? "",
  status: role.status ?? "active",
  isActive: (role.status ?? "active") === "active",
  isSystem: role.key === "super_admin",
});

function presentUser(user, locale) {
  const role = db.roles.find((r) => r.id === user.roleId);
  return { ...user, role: role ? localizeRole(role, locale) : null };
}

function requireAuth(token) {
  if (!token) return fail("AUTH_REQUIRED", "Authentication required", 401);
  if (!token.startsWith("mock.")) return fail("TOKEN_INVALID", "Access token invalid", 401);
  return null;
}

const currentUser = (token) => db.users.find((u) => u.id === token.split(".")[1]);
const permissionsOf = (user) => db.rolePermissions[user?.roleId] ?? [];

// Authorization is the API's job (README: Sign-in and permissions); a missing permission is a normal 400 error.
function requirePermission(token, permission) {
  const needed = Array.isArray(permission) ? permission : [permission];
  const granted = permissionsOf(currentUser(token));
  if (needed.every((key) => granted.includes(key))) return null;
  return fail("PERMISSION_DENIED", "You don't have permission to do this");
}

const discounted = (price, percent) => Math.round(price * (100 - percent)) / 100;
const periodOf = (key) => db.periods.find((p) => p.key === key);

// Active prices of a card type, in the periods' order (only active periods)
const pricesOf = (ct, locale) =>
  ct.isFree
    ? []
    : db.prices
        .filter((p) => p.cardTypeKey === ct.key && p.isActive && periodOf(p.periodKey)?.isActive)
        .sort((a, b) => periodOf(a.periodKey).sortOrder - periodOf(b.periodKey).sortOrder)
        .map((p) => ({
          periodKey: p.periodKey,
          periodName: pick(periodOf(p.periodKey), "name", locale),
          months: periodOf(p.periodKey).months,
          price: p.price,
          discountPercent: p.discountPercent,
          finalPrice: discounted(p.price, p.discountPercent),
        }));

const presentPeriod = (p, locale) => ({
  key: p.key,
  name: pick(p, "name", locale),
  nameEn: p.name_en,
  nameAr: p.name_ar,
  months: p.months,
  sortOrder: p.sortOrder,
  isActive: p.isActive,
  isSystem: p.isSystem,
  planCount: db.prices.filter((x) => x.periodKey === p.key && x.isActive).length,
  memberCount: db.members.filter((m) => m.membershipPeriod === p.key).length,
});

// Sets a card type's whole offer (others made inactive, never removed)
function setPrices(ct, list) {
  db.prices.forEach((p) => {
    if (p.cardTypeKey === ct.key) p.isActive = false;
  });
  for (const item of list) {
    const row = db.prices.find((p) => p.cardTypeKey === ct.key && p.periodKey === item.periodKey);
    const values = { price: Number(item.price), discountPercent: Number(item.discountPercent) || 0, isActive: true };
    if (row) Object.assign(row, values);
    else db.prices.push({ cardTypeKey: ct.key, periodKey: item.periodKey, ...values });
  }
}

const badOffer = (isFree, list) => {
  if (isFree) return null;
  if (!list?.length) return fail("PRICE_REQUIRED", "Add a price for at least one period, or make the card free");
  if (list.some((p) => !periodOf(p.periodKey)?.isActive || periodOf(p.periodKey).isSystem)) return fail("PERIOD_NOT_FOUND", "Period not found");
  return null;
};

const presentCardType = (ct, locale) => ({
  id: ct.id,
  key: ct.key,
  name: pick(ct, "name", locale),
  tagline: pick(ct, "tagline", locale),
  description: pick(ct, "description", locale),
  nameEn: ct.name_en,
  nameAr: ct.name_ar,
  taglineEn: ct.tagline_en ?? "",
  taglineAr: ct.tagline_ar ?? "",
  descriptionEn: ct.description_en,
  descriptionAr: ct.description_ar,
  isFree: Boolean(ct.isFree),
  prices: pricesOf(ct, locale),
  fromPrice: pricesOf(ct, locale).reduce((min, p) => (min === 0 || p.finalPrice < min ? p.finalPrice : min), 0),
  icon: ct.icon ?? "",
  cardColor: ct.cardColor ?? "#11718C",
  isPopular: Boolean(ct.isPopular),
  isActive: ct.isActive,
  sortOrder: ct.sortOrder,
  memberCount: db.members.filter((m) => m.cardType === ct.key).length,
  requestCount: db.cardRequests.filter((r) => r.cardType === ct.key).length,
});

const presentBenefit = (b, locale) => ({
  id: b.id,
  icon: b.icon,
  title: pick(b, "title", locale),
  detail: pick(b, "detail", locale),
  titleEn: b.title_en,
  titleAr: b.title_ar,
  detailEn: b.detail_en,
  detailAr: b.detail_ar,
  sortOrder: b.sortOrder,
  isActive: b.isActive,
});

const cardTypeName = (key, locale) => {
  const ct = db.cardTypes.find((c) => c.key === key);
  return ct ? pick(ct, "name", locale) : key;
};

// "+974 5555 1234" -> "+97455551234": phones compare on digits, like the database
const phoneKey = (phone) => (phone ? String(phone).replace(/[^\d+]/g, "") : null);

// Per-field list filters, like dashboard-api: name / email contain, phone matches on digits,
// dateFrom / dateTo (YYYY-MM-DD, inclusive) against `dateField`
function matchesFilters(item, query, dateField) {
  const has = (value, needle) => !needle || (value ?? "").toLowerCase().includes(needle.trim().toLowerCase());
  const digits = (query.get("phone") || "").replace(/\D/g, "");
  const day = (item[dateField] || "").slice(0, 10);
  return (
    has(item.name, query.get("name")) &&
    has(item.email, query.get("email")) &&
    (!digits || (item.phone ?? "").replace(/\D/g, "").includes(digits)) &&
    (!query.get("dateFrom") || day >= query.get("dateFrom")) &&
    (!query.get("dateTo") || day <= query.get("dateTo"))
  );
}

// Approved, and the member it registered still has their temporary password
const canResendPassword = (request) => {
  const member = request.memberId && db.members.find((m) => m.id === request.memberId);
  return request.status === "approved" && Boolean(member?.mustChangePassword) && member.status !== "deactivated";
};

// Membership, like dashboard-api: start a period (after the current end if still running, else
// today), give a card number on first card, expired / waiting -> active
let cardSeq = 100;
// Free card types have no period ("none"); paid ones keep the chosen period (same as dashboard-api)
const periodFor = (cardType, period) => (db.cardTypes.find((c) => c.key === cardType)?.isFree ? "none" : period);
const isOffered = (cardType, period) =>
  db.prices.some((p) => p.cardTypeKey === cardType && p.periodKey === period && p.isActive && periodOf(period)?.isActive);

function startPeriod(member, period) {
  const { start, end } = nextPeriod(periodOf(period)?.months ?? null, { today: todayIso(), currentEnd: member.membershipEnd });
  Object.assign(member, {
    membershipPeriod: period,
    membershipStart: start,
    membershipEnd: end,
    cardNumber: member.cardNumber ?? `TE${String(++cardSeq).padStart(8, "0")}0`,
    status: ["expired", "waiting"].includes(member.status) ? "active" : member.status,
  });
}
const withDaysLeft = (m) => ({
  ...m,
  daysLeft: m.membershipEnd ? Math.round((Date.parse(m.membershipEnd) - Date.parse(todayIso())) / 86_400_000) : null,
});

const TEMP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const tempPassword = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(11)), (n) => TEMP_ALPHABET[n % TEMP_ALPHABET.length]).join("") + "7";

const routes = [
  {
    method: "POST",
    pattern: /^\/api\/v1\/auth\/login$/,
    public: true,
    handler: ({ body }) => {
      const email = String(body?.email || "").trim().toLowerCase();
      const password = String(body?.password || "");
      if (!email || !password) return fail("VALIDATION_ERROR", "Invalid input");
      const user = db.users.find((u) => u.email === email);
      if (!user || password !== db.DEMO_CREDENTIALS.password) {
        return fail("INVALID_CREDENTIALS", "Invalid email or password");
      }
      if (user.status === "suspended") return fail("ACCOUNT_SUSPENDED", "Account is suspended");
      return ok({ accessToken: `mock.${user.id}.${Date.now()}`, user: { id: user.id, name: user.name, email: user.email } });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/auth\/change-password$/,
    handler: ({ token, body }) => {
      if (!currentUser(token)) return fail("TOKEN_INVALID", "Access token invalid", 401);
      if (body?.currentPassword !== db.DEMO_CREDENTIALS.password) return fail("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
      if (body.newPassword === body.currentPassword) return fail("PASSWORD_UNCHANGED", "The new password must be different");
      db.DEMO_CREDENTIALS.password = body.newPassword; // demo accounts share one password
      return ok({ passwordChanged: true, accessToken: token, tokenType: "Bearer", expiresIn: 28800 });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/auth\/forgot-password$/,
    public: true,
    handler: () => ok({ sent: true }),
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/auth\/reset-password$/,
    public: true,
    // Demo: the link /reset-password?token=demo-reset-token-0000000000 works
    handler: ({ body }) => {
      if (body?.token !== "demo-reset-token-0000000000") return fail("RESET_LINK_INVALID", "This link has expired or was already used");
      db.DEMO_CREDENTIALS.password = body.newPassword;
      return ok({ passwordReset: true });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/auth\/me$/,
    handler: ({ token, locale }) => {
      const user = currentUser(token);
      if (!user) return fail("TOKEN_INVALID", "Access token invalid", 401);
      return ok({ ...presentUser(user, locale), permissions: permissionsOf(user) });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/dashboard\/overview$/,
    handler: () =>
      ok({
        ...db.overview,
        cardRequestsPending: db.cardRequests.filter((r) => r.status === "pending").length,
      }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/card-requests$/,
    permission: "cardRequests.view",
    handler: ({ query, locale }) => {
      const status = query.get("status");
      const limit = Math.min(100, Number(query.get("limit")) || 20);
      const offset = Math.max(0, Number(query.get("offset")) || 0);
      const cardType = query.get("cardType");
      const search = (query.get("search") || "").trim().toLowerCase();
      const digits = search.replace(/\D/g, "");
      let items = status ? db.cardRequests.filter((r) => r.status === status) : db.cardRequests.filter((r) => r.status !== "deleted");
      if (cardType) items = items.filter((r) => r.cardType === cardType);
      items = items.filter((r) => matchesFilters(r, query, "requestedAt"));
      if (search) {
        items = items.filter(
          (r) =>
            [r.name, r.email, r.phone].some((v) => v?.toLowerCase().includes(search)) ||
            (digits.length >= 3 && /^[\d\s()+-]+$/.test(search) && phoneKey(r.phone)?.includes(digits)),
        );
      }
      // Same sort keys and default (date, oldest first) as dashboard-api
      const STATUS_ORDER = { pending: 1, approved: 2, rejected: 3, deleted: 4 };
      const tier = (key) => db.cardTypes.find((c) => c.key === key)?.sortOrder ?? Infinity;
      const sortKey = {
        name: (r) => r.name.toLowerCase(),
        cardType: (r) => tier(r.cardType),
        requestedAt: (r) => r.requestedAt,
        status: (r) => STATUS_ORDER[r.status] ?? 9,
      }[query.get("sortBy")] ?? ((r) => r.requestedAt);
      const dir = query.get("sortDir") === "asc" ? 1 : -1; // newest first by default
      const pendingFirst = query.get("pendingFirst") !== "false";
      items = [...items].sort((a, b) => {
        if (pendingFirst && (a.status === "pending") !== (b.status === "pending")) return a.status === "pending" ? -1 : 1;
        const [x, y] = [sortKey(a), sortKey(b)];
        return (x < y ? -1 : x > y ? 1 : a.requestedAt.localeCompare(b.requestedAt)) * dir;
      });
      items = items.map((r) => ({ ...r, cardTypeName: cardTypeName(r.cardType, locale), canResendPassword: canResendPassword(r) }));
      return ok({ items: items.slice(offset, offset + limit), total: items.length, limit, offset });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/card-requests$/,
    permission: "cardRequests.create",
    handler: ({ body, token, locale }) => {
      const name = String(body?.name || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      if (name.length < 2 || name.length > 100 || !/^\+?[\d\s()-]{7,}$/.test(String(body?.phone || ""))) return fail("VALIDATION_ERROR", "Invalid input");
      if (!db.cardTypes.some((c) => c.key === body?.cardType && c.isActive)) return fail("CARD_TYPE_NOT_FOUND", "Card type not found or inactive");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("INVALID_EMAIL", "Invalid email address");
      // Email and mobile number are unique per member and per pending request, like dashboard-api
      const phone = phoneKey(body.phone);
      const liveMembers = db.members.filter((m) => m.status !== "deactivated");
      if (liveMembers.some((m) => m.email === email)) return fail("MEMBER_EMAIL_EXISTS", "A member with this email already exists");
      if (liveMembers.some((m) => phoneKey(m.phone) === phone)) return fail("MEMBER_PHONE_EXISTS", "A member with this mobile number already exists");
      const pending = db.cardRequests.filter((r) => r.status === "pending");
      if (pending.some((r) => r.email === email)) return fail("CARD_REQUEST_ALREADY_PENDING", "This email already has a pending card request");
      if (pending.some((r) => phoneKey(r.phone) === phone)) return fail("CARD_REQUEST_PHONE_PENDING", "This mobile number already has a pending card request");
      const requester = currentUser(token);
      const request = {
        id: `cr${Date.now()}`, name, email, phone, cardType: body.cardType, membershipPeriod: periodFor(body.cardType, body.membershipPeriod), status: "pending",
        requestedAt: new Date().toISOString(), requestedBy: { id: requester.id, name: requester.name },
      };
      db.cardRequests.unshift(request);
      return ok({ ...request, cardTypeName: cardTypeName(request.cardType, locale) }, 201);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/card-requests\/([^/]+)$/,
    permission: "cardRequests.view",
    handler: ({ params, locale }) => {
      const request = db.cardRequests.find((r) => r.id === params[0]);
      return request ? ok({ ...request, cardTypeName: cardTypeName(request.cardType, locale) }) : fail("CARD_REQUEST_NOT_FOUND", "Card request not found");
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/v1\/card-requests\/([^/]+)$/,
    permission: "cardRequests.manage",
    handler: ({ params, body, locale }) => {
      const request = db.cardRequests.find((r) => r.id === params[0]);
      if (!request) return fail("CARD_REQUEST_NOT_FOUND", "Card request not found");
      if (request.status !== "pending") return fail("CARD_REQUEST_NOT_EDITABLE", "Only pending card requests can be edited");
      const name = String(body?.name || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      if (name.length < 2 || name.length > 100 || !/^\+?[\d\s()-]{7,}$/.test(String(body?.phone || ""))) return fail("VALIDATION_ERROR", "Invalid input");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("INVALID_EMAIL", "Invalid email address");
      if (body.cardType !== request.cardType && !db.cardTypes.some((c) => c.key === body.cardType && c.isActive)) {
        return fail("CARD_TYPE_NOT_FOUND", "Card type not found or inactive");
      }
      const phone = phoneKey(body.phone);
      const liveMembers = db.members.filter((m) => m.status !== "deactivated");
      if (liveMembers.some((m) => m.email === email)) return fail("MEMBER_EMAIL_EXISTS", "A member with this email already exists");
      if (liveMembers.some((m) => phoneKey(m.phone) === phone)) return fail("MEMBER_PHONE_EXISTS", "A member with this mobile number already exists");
      const others = db.cardRequests.filter((r) => r.status === "pending" && r.id !== request.id);
      if (others.some((r) => r.email === email)) return fail("CARD_REQUEST_ALREADY_PENDING", "This email already has a pending card request");
      if (others.some((r) => phoneKey(r.phone) === phone)) return fail("CARD_REQUEST_PHONE_PENDING", "This mobile number already has a pending card request");
      Object.assign(request, { name, email, phone, cardType: body.cardType, membershipPeriod: periodFor(body.cardType, body.membershipPeriod) });
      return ok({ ...request, cardTypeName: cardTypeName(request.cardType, locale) });
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/v1\/card-requests\/([^/]+)$/,
    permission: "cardRequests.manage",
    handler: ({ params, token, locale }) => {
      const request = db.cardRequests.find((r) => r.id === params[0]);
      if (!request) return fail("CARD_REQUEST_NOT_FOUND", "Card request not found");
      if (request.status === "deleted") return fail("CARD_REQUEST_DELETED", "This card request has been deleted");
      if (request.status === "approved") return fail("CARD_REQUEST_NOT_DELETABLE", "Approved card requests can't be deleted");
      // Soft delete, like dashboard-api: the record stays
      const by = currentUser(token);
      Object.assign(request, { status: "deleted", deletedAt: new Date().toISOString(), deletedBy: { id: by.id, name: by.name } });
      return ok({ ...request, cardTypeName: cardTypeName(request.cardType, locale) });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/card-requests\/([^/]+)\/resend-password$/,
    permission: "cardRequests.manage",
    handler: ({ params }) => {
      const request = db.cardRequests.find((r) => r.id === params[0]);
      if (!request) return fail("CARD_REQUEST_NOT_FOUND", "Card request not found");
      const member = request.memberId && db.members.find((m) => m.id === request.memberId);
      if (request.status !== "approved" || !member) return fail("CARD_REQUEST_NOT_APPROVED", "Only approved card requests have a member to email");
      if (member.status === "deactivated") return fail("MEMBER_DEACTIVATED", "This member has been deactivated");
      if (!member.mustChangePassword) return fail("PASSWORD_ALREADY_CHANGED", "The member has already replaced their temporary password");
      // The mock never sends email
      return ok({
        member: { id: member.id, name: member.name, email: member.email },
        temporaryPassword: tempPassword(),
        emailDelivery: { sent: false, error: "not_configured" },
      });
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/card-requests\/([^/]+)$/,
    permission: "cardRequests.review",
    handler: ({ params, body, token, locale }) => {
      const request = db.cardRequests.find((r) => r.id === params[0]);
      if (!request) return fail("CARD_REQUEST_NOT_FOUND", "Card request not found");
      if (!["approved", "rejected"].includes(body?.status)) return fail("VALIDATION_ERROR", "Invalid input");
      if (request.status !== "pending") return fail("CARD_REQUEST_ALREADY_REVIEWED", "This card request has already been reviewed");

      // Approving registers the member with a temporary password, like dashboard-api
      let member = null;
      let temporaryPassword = null;
      if (body.status === "approved") {
        const now = new Date().toISOString();
        const liveMembers = db.members.filter((m) => m.status !== "deactivated");
        if (liveMembers.some((m) => m.email === request.email)) return fail("MEMBER_EMAIL_EXISTS", "A member with this email already exists");
        if (liveMembers.some((m) => phoneKey(m.phone) === phoneKey(request.phone))) {
          return fail("MEMBER_PHONE_EXISTS", "A member with this mobile number already exists");
        }
        const created = {
          id: `m${Date.now()}`, name: request.name, email: request.email, phone: request.phone, status: "active",
          source: "admin_request", cardType: request.cardType, cardActivatedAt: now, mustChangePassword: true, createdAt: now,
        };
        if (!request.membershipPeriod) return fail("CARD_REQUEST_PERIOD_MISSING", "Choose a membership period first");
        startPeriod(created, request.membershipPeriod);
        db.members.unshift(created);
        temporaryPassword = tempPassword();
        member = { id: created.id, name: created.name, email: created.email, isNew: true };
      }
      const reviewer = currentUser(token);
      Object.assign(request, { status: body.status, memberId: member?.id ?? null, reviewedAt: new Date().toISOString(), reviewedBy: { id: reviewer.id, name: reviewer.name } });
      // The mock never sends email
      const emailDelivery = temporaryPassword ? { sent: false, error: "not_configured" } : null;
      return ok({ ...request, cardTypeName: cardTypeName(request.cardType, locale), member, temporaryPassword, emailDelivery });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/users$/,
    permission: "users.view",
    handler: ({ query, locale }) => {
      const page = Math.max(1, Number(query.get("page")) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize")) || 10));
      const search = (query.get("search") || "").trim().toLowerCase();
      const roleId = query.get("roleId");
      const status = query.get("status");

      let items = db.users;
      if (search) items = items.filter((u) => u.name.toLowerCase().includes(search) || u.email.includes(search));
      if (roleId) items = items.filter((u) => u.roleId === roleId);
      if (status) items = items.filter((u) => u.status === status);

      const total = items.length;
      const start = (page - 1) * pageSize;
      return ok({
        items: items.slice(start, start + pageSize).map((u) => presentUser(u, locale)),
        total,
        page,
        pageSize,
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/users$/,
    permission: "users.create",
    handler: ({ body, locale }) => {
      const name = String(body?.name || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      if (!name || !email || !body?.roleId) return fail("VALIDATION_ERROR", "Invalid input");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("INVALID_EMAIL", "Invalid email address");
      if (db.users.some((u) => u.email === email)) return fail("EMAIL_ALREADY_EXISTS", "Email already exists");
      if (!db.roles.some((r) => r.id === body.roleId)) return fail("ROLE_NOT_FOUND", "Role not found");
      const user = {
        id: `u${Date.now()}`,
        name,
        email,
        roleId: body.roleId,
        status: "invited",
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
      };
      db.users.unshift(user);
      return ok({ ...presentUser(user, locale), inviteDelivery: { sent: true, error: null } }, 201);
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/users\/([^/]+)$/,
    handler: ({ params, body, locale, token }) => {
      const denied = requirePermission(token, [
        ...(body?.status ? ["users.suspend"] : []),
        ...(body?.roleId || body?.name || body?.email ? ["users.edit"] : []),
      ]);
      if (denied) return denied;
      const user = db.users.find((u) => u.id === params[0]);
      if (!user) return fail("USER_NOT_FOUND", "User not found");
      if (body?.status && token.split(".")[1] === user.id) {
        return fail("ACTION_NOT_ALLOWED", "You cannot change your own status");
      }
      const email = body?.email ? String(body.email).trim().toLowerCase() : null;
      if (email && db.users.some((u) => u.email === email && u.id !== user.id)) return fail("EMAIL_ALREADY_EXISTS", "Email already exists");
      if (body?.status) user.status = body.status;
      if (body?.roleId) user.roleId = body.roleId;
      if (body?.name) user.name = String(body.name).trim();
      const emailChanged = email && email !== user.email;
      if (email) user.email = email;
      const presented = presentUser(user, locale);
      return ok(emailChanged && user.status === "invited" ? { ...presented, inviteDelivery: { sent: true, error: null } } : presented);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/users\/add$/,
    permission: "users.addDirect",
    handler: ({ body, locale }) => {
      const name = String(body?.name || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      if (!name || !email || !body?.roleId || !body?.password) return fail("VALIDATION_ERROR", "Invalid input");
      if (db.users.some((u) => u.email === email)) return fail("EMAIL_ALREADY_EXISTS", "Email already exists");
      if (!db.roles.some((r) => r.id === body.roleId)) return fail("ROLE_NOT_FOUND", "Role not found");
      const user = { id: `u${Date.now()}`, name, email, roleId: body.roleId, status: "active", createdAt: new Date().toISOString(), lastLoginAt: null };
      db.users.unshift(user);
      return ok(presentUser(user, locale), 201);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/users\/([^/]+)\/password$/,
    permission: "users.addDirect",
    handler: ({ params, locale, token }) => {
      const user = db.users.find((u) => u.id === params[0]);
      if (!user) return fail("USER_NOT_FOUND", "User not found");
      if (token.split(".")[1] === user.id) return fail("ACTION_NOT_ALLOWED", "Use Change password for your own password");
      if (user.status === "invited") user.status = "active";
      return ok(presentUser(user, locale));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/users\/([^/]+)\/invite$/,
    permission: "users.create",
    handler: ({ params, locale }) => {
      const user = db.users.find((u) => u.id === params[0]);
      if (!user) return fail("USER_NOT_FOUND", "User not found");
      if (user.status !== "invited") return fail("ACTION_NOT_ALLOWED", "This admin has already accepted the invitation");
      return ok({ ...presentUser(user, locale), inviteDelivery: { sent: true, error: null } });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/roles$/,
    permission: "roles.view",
    handler: ({ locale }) =>
      ok(
        db.roles.map((role) => ({
          ...localizeRole(role, locale),
          userCount: db.users.filter((u) => u.roleId === role.id).length,
          permissionCount: db.rolePermissions[role.id]?.length ?? 0,
        })),
      ),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/permissions$/,
    permission: "roles.view",
    handler: ({ locale }) =>
      ok({
        permissions: db.permissions.map((p) => ({ key: p.key, group: p.group, name: pick(p, "name", locale) })),
        roles: db.roles.map((r) => localizeRole(r, locale)),
        matrix: db.rolePermissions,
      }),
  },
  {
    method: "PUT",
    pattern: /^\/api\/v1\/permissions$/,
    permission: "roles.manage",
    handler: ({ body }) => {
      if (!body?.matrix || typeof body.matrix !== "object") return fail("VALIDATION_ERROR", "Invalid input");
      if (!body.matrix.r1 || body.matrix.r1.length !== db.permissions.length) {
        return fail("ACTION_NOT_ALLOWED", "Super admin must keep every permission");
      }
      Object.assign(db.rolePermissions, body.matrix);
      return ok({ matrix: db.rolePermissions });
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/v1\/members\/([^/]+)$/,
    permission: "members.manage",
    handler: ({ params, body, locale }) => {
      const member = db.members.find((m) => m.id === params[0]);
      if (!member) return fail("MEMBER_NOT_FOUND", "Member not found");
      if (member.status === "deactivated") return fail("MEMBER_DEACTIVATED", "This member has been deactivated");
      const name = String(body?.name || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      const phone = body?.phone ? phoneKey(body.phone) : null;
      const cardType = body?.cardType || null;
      if (name.length < 2 || name.length > 100) return fail("VALIDATION_ERROR", "Invalid input");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("INVALID_EMAIL", "Invalid email address");
      if (cardType && cardType !== member.cardType && !db.cardTypes.some((c) => c.key === cardType && c.isActive)) {
        return fail("CARD_TYPE_NOT_FOUND", "Card type not found or inactive");
      }
      const others = db.members.filter((m) => m.id !== member.id && m.status !== "deactivated");
      if (others.some((m) => m.email === email)) return fail("MEMBER_EMAIL_EXISTS", "A member with this email already exists");
      if (phone && others.some((m) => phoneKey(m.phone) === phone)) return fail("MEMBER_PHONE_EXISTS", "A member with this mobile number already exists");
      const activatedAt = member.status === "active" && cardType ? member.cardActivatedAt ?? new Date().toISOString() : member.cardActivatedAt;
      Object.assign(member, { name, email, phone, cardType, cardActivatedAt: activatedAt });
      return ok({ ...member, cardTypeName: cardType ? cardTypeName(cardType, locale) : null });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/members\/([^/]+)\/two-factor\/disable$/,
    permission: "members.manage",
    handler: ({ params, locale }) => {
      const member = db.members.find((m) => m.id === params[0]);
      if (!member) return fail("MEMBER_NOT_FOUND", "Member not found");
      if (!member.twoFactorEnabled) return fail("TWO_FACTOR_NOT_ENABLED", "Two-factor authentication is already off");
      member.twoFactorEnabled = false;
      return ok({ ...withDaysLeft(member), cardTypeName: cardTypeName(member.cardType, locale) });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/members\/([^/]+)\/renew$/,
    permission: "members.manage",
    handler: ({ params, body, locale }) => {
      const member = db.members.find((m) => m.id === params[0]);
      if (!member) return fail("MEMBER_NOT_FOUND", "Member not found");
      if (!body?.period) return fail("VALIDATION_ERROR", "Choose a membership period");
      if (member.status === "deactivated") return fail("MEMBER_DEACTIVATED", "This member has been deactivated");
      if (!member.cardType) return fail("MEMBER_HAS_NO_CARD", "Give this member a card type first");
      if (member.membershipPeriod === "lifetime") return fail("MEMBERSHIP_IS_LIFETIME", "Lifetime membership");
      if (member.membershipPeriod === "none") return fail("FREE_CARD_NO_RENEWAL", "Free cards have no period");
      if (!isOffered(member.cardType, body.period)) return fail("MEMBERSHIP_PERIOD_NOT_OFFERED", "Not offered for that period");
      startPeriod(member, body.period);
      return ok({ ...withDaysLeft(member), cardTypeName: cardTypeName(member.cardType, locale) });
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/members\/([^/]+)$/,
    permission: "members.manage",
    handler: ({ params, body, token, locale }) => {
      const member = db.members.find((m) => m.id === params[0]);
      if (!member) return fail("MEMBER_NOT_FOUND", "Member not found");
      const status = body?.status;
      if (!["active", "suspended", "deactivated"].includes(status)) return fail("VALIDATION_ERROR", "Invalid input");
      const present = () => ok({ ...member, cardTypeName: member.cardType ? cardTypeName(member.cardType, locale) : null });
      if (member.status === status) return present();
      if (member.status === "deactivated" && status !== "active") return fail("MEMBER_DEACTIVATED", "This member has been deactivated");
      if (member.status === "expired" && status === "active") return fail("MEMBERSHIP_EXPIRED", "Renew this membership instead");
      if (member.status === "deactivated") {
        const others = db.members.filter((m) => m.id !== member.id && m.status !== "deactivated");
        if (others.some((m) => m.email === member.email)) return fail("MEMBER_EMAIL_EXISTS", "A member with this email already exists");
        if (member.phone && others.some((m) => phoneKey(m.phone) === phoneKey(member.phone))) {
          return fail("MEMBER_PHONE_EXISTS", "A member with this mobile number already exists");
        }
      }
      // Activating a member without a membership yet: card type (+ an offered period) starts it
      if (status === "active" && !member.membershipPeriod) {
        const cardType = body?.cardType || member.cardType;
        const type = db.cardTypes.find((c) => c.key === cardType && c.isActive);
        if (!cardType) return fail("MEMBER_HAS_NO_CARD", "Choose a card type to activate this member");
        if (!type) return fail("CARD_TYPE_NOT_FOUND", "Card type not found or inactive");
        if (!type.isFree && !body?.period) return fail("MEMBERSHIP_PERIOD_REQUIRED", "Choose a membership period");
        if (!type.isFree && !isOffered(cardType, body.period)) return fail("MEMBERSHIP_PERIOD_NOT_OFFERED", "Not offered for that period");
        member.cardType = cardType;
        startPeriod(member, type.isFree ? "none" : body.period);
      }
      // Only the status changes, like dashboard-api; who and when are recorded
      const by = currentUser(token);
      Object.assign(member, { status, statusChangedAt: new Date().toISOString(), statusChangedBy: { id: by.id, name: by.name } });
      return present();
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/members$/,
    permission: "members.view",
    handler: ({ query, locale }) => {
      const page = Math.max(1, Number(query.get("page")) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize")) || 10));
      const search = (query.get("search") || "").trim().toLowerCase();
      let items = query.get("status") ? db.members : db.members.filter((m) => m.status !== "deactivated");
      items = items.filter((m) => matchesFilters(m, query, "createdAt"));
      if (search) items = items.filter((m) => [m.name, m.email, m.phone].some((v) => v?.toLowerCase().includes(search)));
      for (const field of ["cardType", "status", "source"]) {
        const value = query.get(field);
        if (value) items = items.filter((m) => m[field] === value);
      }
      // Same sort keys as dashboard-api; oldest first by default
      const STATUS_RANK = { active: 1, waiting: 2, suspended: 3, expired: 4, deactivated: 5 };
      const tierOf = (key) => db.cardTypes.find((c) => c.key === key)?.sortOrder ?? Infinity;
      const sortKey = {
        name: (m) => m.name.toLowerCase(),
        cardNumber: (m) => m.cardNumber ?? "\uffff",
        cardType: (m) => tierOf(m.cardType),
        membershipStart: (m) => m.membershipStart ?? "9999-12-31",
        membershipEnd: (m) => m.membershipEnd ?? "9999-12-31",
        status: (m) => STATUS_RANK[m.status] ?? 9,
        source: (m) => m.source,
        lastActive: (m) => m.lastActiveAt ?? "",
        timeOnApp: (m) => m.timeOnAppSeconds ?? 0,
        createdAt: (m) => m.createdAt,
      }[query.get("sortBy")] ?? ((m) => m.createdAt);
      const dir = query.get("sortDir") === "desc" ? -1 : 1;
      const cardNumber = (query.get("cardNumber") || "").replace(/[\s-]/g, "").toLowerCase();
      if (cardNumber) items = items.filter((m) => (m.cardNumber ?? "").toLowerCase().includes(cardNumber));
      items = [...items].sort((a, b) => {
        const [x, y] = [sortKey(a), sortKey(b)];
        return (x < y ? -1 : x > y ? 1 : a.createdAt.localeCompare(b.createdAt)) * dir;
      });
      const start = (page - 1) * pageSize;
      return ok({
        items: items.slice(start, start + pageSize).map((m) => ({ ...withDaysLeft(m), cardTypeName: m.cardType ? cardTypeName(m.cardType, locale) : null })),
        total: items.length,
        page,
        pageSize,
      });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/card-types$/,
    handler: ({ query, locale, token }) => {
      const all = query.get("includeInactive") === "true" && permissionsOf(currentUser(token)).includes("cardTypes.manage");
      const items = db.cardTypes.filter((c) => all || c.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
      return ok(items.map((c) => presentCardType(c, locale)));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/card-types$/,
    permission: "cardTypes.manage",
    handler: ({ body, locale }) => {
      const nameEn = String(body?.nameEn || "").trim();
      const nameAr = String(body?.nameAr || "").trim();
      if (!nameEn || !nameAr) return fail("VALIDATION_ERROR", "Invalid input");
      const offerError = badOffer(Boolean(body?.isFree), body?.prices);
      if (offerError) return offerError;
      const key = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `type-${Date.now()}`;
      if (db.cardTypes.some((c) => c.key === key)) return fail("CARD_TYPE_ALREADY_EXISTS", "A card type with this key already exists");
      const ct = {
        id: `ct${Date.now()}`, key, name_en: nameEn, name_ar: nameAr, description_en: body.descriptionEn || "",
        description_ar: body.descriptionAr || "", tagline_en: body.taglineEn || "", tagline_ar: body.taglineAr || "",
        isFree: Boolean(body.isFree), icon: body.icon || "", cardColor: body.cardColor || "#11718C",
        isPopular: Boolean(body.isPopular), isActive: body.isActive !== false,
        sortOrder: Math.max(0, ...db.cardTypes.map((c) => c.sortOrder)) + 10,
      };
      if (ct.isPopular) db.cardTypes.forEach((c) => (c.isPopular = false));
      db.cardTypes.push(ct);
      setPrices(ct, ct.isFree ? [] : body.prices);
      return ok(presentCardType(ct, locale), 201);
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/card-types\/([^/]+)$/,
    permission: "cardTypes.manage",
    handler: ({ params, body, locale }) => {
      const ct = db.cardTypes.find((c) => c.id === params[0]);
      if (!ct) return fail("CARD_TYPE_NOT_FOUND", "Card type not found");
      const map = {
        nameEn: "name_en", nameAr: "name_ar", descriptionEn: "description_en", descriptionAr: "description_ar", taglineEn: "tagline_en",
        taglineAr: "tagline_ar", isFree: "isFree", icon: "icon", cardColor: "cardColor", isPopular: "isPopular", isActive: "isActive",
      };
      if (body?.isPopular) db.cardTypes.forEach((c) => (c.isPopular = false));
      const isFree = body?.isFree ?? ct.isFree;
      if (body?.prices !== undefined || body?.isFree !== undefined) {
        const offerError = badOffer(isFree, body?.prices ?? pricesOf(ct, "en"));
        if (offerError) return offerError;
      }
      for (const [field, column] of Object.entries(map)) if (body?.[field] !== undefined) ct[column] = body[field];
      if (isFree) setPrices(ct, []);
      else if (body?.prices) setPrices(ct, body.prices);
      return ok(presentCardType(ct, locale));
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/v1\/card-types\/([^/]+)$/,
    permission: "cardTypes.manage",
    // Deactivates (card types are never removed)
    handler: ({ params, locale }) => {
      const ct = db.cardTypes.find((c) => c.id === params[0]);
      if (!ct) return fail("CARD_TYPE_NOT_FOUND", "Card type not found");
      Object.assign(ct, { isActive: false, isPopular: false });
      return ok(presentCardType(ct, locale));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/reports\/category-usage\/members$/,
    permission: "reports.view",
    handler: () => ok({ period: {}, total: 0, page: 1, pageSize: 20, items: [] }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/reports\/category-usage\/categories$/,
    permission: "reports.view",
    handler: () => ok({ period: {}, totals: { opens: 0, members: 0 }, items: [] }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/categories$/,
    permission: "members.view",
    handler: ({ locale }) =>
      ok({
        plans: db.cardTypes.filter((c) => c.isActive).map((c) => ({ key: c.key, name: pick(c, "name", locale) })),
        items: [],
      }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/categories\/icons$/,
    permission: "members.view",
    handler: () => ok({ defaultKey: "offers", icons: [] }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/partners$/,
    permission: "partners.manage",
    handler: ({ query }) =>
      ok({ items: [], total: 0, page: Number(query.get("page")) || 1, pageSize: Number(query.get("pageSize")) || 20, counts: { active: 0, inactive: 0 } }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/partners\/[^/]+\/branches$/,
    permission: "partners.manage",
    handler: () => ok([]),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/partners\/options$/,
    permission: "offers.manage",
    handler: () => ok([]),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/offers$/,
    permission: "offers.manage",
    handler: ({ query }) =>
      ok({ items: [], total: 0, page: Number(query.get("page")) || 1, pageSize: Number(query.get("pageSize")) || 20, counts: { active: 0, inactive: 0 } }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/categories\/screens$/,
    permission: "members.view",
    handler: () => ok([]),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/error-logs\/summary$/,
    permission: "errorLogs.view",
    handler: () => ok({ last24Hours: { total: 0, critical: 0, errors: 0, codeBugs: 0, appCrashes: 0, serverErrors: 0 }, topCodes: [] }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/error-logs$/,
    permission: "errorLogs.view",
    handler: ({ query }) => ok({ items: [], total: 0, page: Number(query.get("page")) || 1, pageSize: Number(query.get("pageSize")) || 20 }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/periods$/,
    handler: ({ locale }) => ok([...db.periods].sort((a, b) => a.sortOrder - b.sortOrder).map((p) => presentPeriod(p, locale))),
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/periods$/,
    permission: "cardTypes.manage",
    handler: ({ body, locale }) => {
      const nameEn = String(body?.nameEn || "").trim();
      const nameAr = String(body?.nameAr || "").trim();
      const months = body?.months ?? null;
      if (!nameEn || !nameAr || (months !== null && !(months >= 1 && months <= 120))) return fail("VALIDATION_ERROR", "Invalid input");
      const key =
        months === null
          ? nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "never"
          : months % 12 === 0
            ? months === 12 ? "1_year" : `${months / 12}_years`
            : months === 1 ? "1_month" : `${months}_months`;
      if (periodOf(key)) return fail("PERIOD_ALREADY_EXISTS", "A period with this length already exists");
      const period = {
        key, name_en: nameEn, name_ar: nameAr, months, isActive: body?.isActive !== false, isSystem: false,
        sortOrder: Math.max(0, ...db.periods.map((p) => p.sortOrder)) + 10,
      };
      db.periods.push(period);
      return ok(presentPeriod(period, locale), 201);
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/periods\/([^/]+)$/,
    permission: "cardTypes.manage",
    handler: ({ params, body, locale }) => {
      const period = periodOf(params[0]);
      if (!period) return fail("PERIOD_NOT_FOUND", "Period not found");
      if (period.isSystem) return fail("PERIOD_IS_SYSTEM", "This period can't be changed");
      const map = { nameEn: "name_en", nameAr: "name_ar", months: "months", isActive: "isActive", sortOrder: "sortOrder" };
      for (const [field, column] of Object.entries(map)) if (body?.[field] !== undefined) period[column] = body[field];
      return ok(presentPeriod(period, locale));
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/v1\/periods\/([^/]+)$/,
    permission: "cardTypes.manage",
    handler: ({ params, locale }) => {
      const period = periodOf(params[0]);
      if (!period) return fail("PERIOD_NOT_FOUND", "Period not found");
      if (period.isSystem) return fail("PERIOD_IS_SYSTEM", "This period can't be changed");
      period.isActive = false;
      return ok(presentPeriod(period, locale));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/subscription-plans$/,
    permission: "members.view",
    handler: ({ locale, token }) => {
      const manager = permissionsOf(currentUser(token)).includes("cardTypes.manage");
      const plans = db.cardTypes
        .filter((c) => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((c) => {
          const type = presentCardType(c, locale);
          const holders = db.members.filter((m) => m.cardType === c.key);
          return {
            ...type,
            activeCards: holders.filter((m) => m.status === "active").length,
            expiredCards: holders.filter((m) => m.status === "expired").length,
            benefits: db.benefits
              .filter((b) => b.cardTypeKey === c.key && (manager || b.isActive))
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .map((b) => presentBenefit(b, locale)),
          };
        });
      return ok(plans);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/card-types\/([^/]+)\/benefits$/,
    permission: "cardTypes.manage",
    handler: ({ params, body, locale }) => {
      const ct = db.cardTypes.find((c) => c.id === params[0]);
      if (!ct) return fail("CARD_TYPE_NOT_FOUND", "Card type not found");
      if (!String(body?.titleEn || "").trim() || !String(body?.titleAr || "").trim()) return fail("VALIDATION_ERROR", "Title is required");
      const benefit = {
        id: `b${Date.now()}`, cardTypeKey: ct.key, icon: body.icon || "", title_en: body.titleEn.trim(), title_ar: body.titleAr.trim(),
        detail_en: body.detailEn || "", detail_ar: body.detailAr || "", isActive: true,
        sortOrder: Math.max(0, ...db.benefits.filter((b) => b.cardTypeKey === ct.key).map((b) => b.sortOrder)) + 10,
      };
      db.benefits.push(benefit);
      return ok(presentBenefit(benefit, locale), 201);
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/card-type-benefits\/([^/]+)$/,
    permission: "cardTypes.manage",
    handler: ({ params, body, locale }) => {
      const benefit = db.benefits.find((b) => b.id === params[0]);
      if (!benefit) return fail("BENEFIT_NOT_FOUND", "Benefit not found");
      const map = { icon: "icon", titleEn: "title_en", titleAr: "title_ar", detailEn: "detail_en", detailAr: "detail_ar", isActive: "isActive", sortOrder: "sortOrder" };
      for (const [field, column] of Object.entries(map)) if (body?.[field] !== undefined) benefit[column] = body[field];
      return ok(presentBenefit(benefit, locale));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/settings$/,
    permission: "settings.view",
    handler: () => ok(db.settings),
  },
  {
    method: "PUT",
    pattern: /^\/api\/v1\/settings$/,
    permission: "settings.manage",
    handler: ({ body }) => {
      if (!body?.organizationName?.trim()) return fail("VALIDATION_ERROR", "Invalid input");
      Object.assign(db.settings, body);
      return ok(db.settings);
    },
  },
];

export async function mockRequest({ method, path, body, locale = "en", token }) {
  await wait(LATENCY_MS);
  const url = new URL(path, "http://mock.local");
  const lang = locale === "ar" ? "ar" : "en";

  for (const route of routes) {
    if (route.method !== method) continue;
    const match = url.pathname.match(route.pattern);
    if (!match) continue;

    if (!route.public) {
      const authError = requireAuth(token);
      if (authError) return authError;
    }
    if (route.permission) {
      const denied = requirePermission(token, route.permission);
      if (denied) return denied;
    }
    try {
      return route.handler({ body, token, locale: lang, query: url.searchParams, params: match.slice(1) });
    } catch (error) {
      console.error("[mock api]", error);
      return fail("INTERNAL_SERVER_ERROR", "Internal server error", 500);
    }
  }
  return fail("INVALID_REQUEST", `No mock route for ${method} ${url.pathname}`);
}
