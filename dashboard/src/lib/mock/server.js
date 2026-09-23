// A tiny in-browser stand-in for dashboard-api. It follows the root README contract:
//   200/201 -> { success: true, data }
//   400     -> { success: false, message, code }   (all normal errors)
//   401     -> { success: false, message, code }   (token problems only)
import * as db from "./data";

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

// Authorization is the API's job (root README §11); a missing permission is a normal 400 error.
function requirePermission(token, permission) {
  const needed = Array.isArray(permission) ? permission : [permission];
  const granted = permissionsOf(currentUser(token));
  if (needed.every((key) => granted.includes(key))) return null;
  return fail("PERMISSION_DENIED", "You don't have permission to do this");
}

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
    handler: ({ query }) => {
      const status = query.get("status");
      const limit = Math.min(100, Number(query.get("limit")) || 20);
      let items = [...db.cardRequests].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      if (status) items = items.filter((r) => r.status === status);
      return ok({ items: items.slice(0, limit), total: items.length, limit, offset: 0 });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/card-requests$/,
    permission: "cardRequests.create",
    handler: ({ body }) => {
      const name = String(body?.name || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      if (name.length < 2 || !["basic", "premium", "vip"].includes(body?.cardType)) return fail("VALIDATION_ERROR", "Invalid input");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("INVALID_EMAIL", "Invalid email address");
      if (db.cardRequests.some((r) => r.email === email && r.status === "pending")) {
        return fail("CARD_REQUEST_ALREADY_PENDING", "This email already has a pending card request");
      }
      const request = { id: `cr${Date.now()}`, name, email, phone: body.phone || null, cardType: body.cardType, status: "pending", requestedAt: new Date().toISOString() };
      db.cardRequests.unshift(request);
      return ok(request, 201);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/card-requests\/([^/]+)$/,
    permission: "cardRequests.view",
    handler: ({ params }) => {
      const request = db.cardRequests.find((r) => r.id === params[0]);
      return request ? ok(request) : fail("CARD_REQUEST_NOT_FOUND", "Card request not found");
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/card-requests\/([^/]+)$/,
    permission: "cardRequests.review",
    handler: ({ params, body, token }) => {
      const request = db.cardRequests.find((r) => r.id === params[0]);
      if (!request) return fail("CARD_REQUEST_NOT_FOUND", "Card request not found");
      if (!["approved", "rejected"].includes(body?.status)) return fail("VALIDATION_ERROR", "Invalid input");
      if (request.status !== "pending") return fail("CARD_REQUEST_ALREADY_REVIEWED", "This card request has already been reviewed");
      const reviewer = currentUser(token);
      Object.assign(request, { status: body.status, reviewedAt: new Date().toISOString(), reviewedBy: { id: reviewer.id, name: reviewer.name } });
      return ok(request);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/users$/,
    permission: "users.view",
    handler: ({ query, locale }) => {
      const page = Math.max(1, Number(query.get("page")) || 1);
      const pageSize = Math.min(50, Math.max(1, Number(query.get("pageSize")) || 10));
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
      return ok(presentUser(user, locale), 201);
    },
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/users\/([^/]+)$/,
    handler: ({ params, body, locale, token }) => {
      const denied = requirePermission(token, [
        ...(body?.status ? ["users.suspend"] : []),
        ...(body?.roleId ? ["users.edit"] : []),
      ]);
      if (denied) return denied;
      const user = db.users.find((u) => u.id === params[0]);
      if (!user) return fail("USER_NOT_FOUND", "User not found");
      if (body?.status && token.split(".")[1] === user.id) {
        return fail("ACTION_NOT_ALLOWED", "You cannot change your own status");
      }
      if (body?.status) user.status = body.status;
      if (body?.roleId) user.roleId = body.roleId;
      return ok(presentUser(user, locale));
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
