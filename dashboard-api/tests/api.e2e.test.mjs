// End-to-end tests against a running Dashboard API and a database seeded with `npm run db:seed:demo`.
//
//   API_URL=http://localhost:4000 TEST_PASSWORD=<SEED_ADMIN_PASSWORD> npm test
//
// They create data (an invited admin, a card request), so point them at a disposable database.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

const API_URL = (process.env.API_URL || "http://localhost:4000").replace(/\/$/, "");
const PASSWORD = process.env.TEST_PASSWORD || "password123";
const ADMIN = process.env.TEST_ADMIN_EMAIL || "admin@temelite.com";
const EDITOR = "sara.nasser@temelite.com";
const VIEWER = "layla.mansour@temelite.com";

async function call(method, path, { token, body, lang = "en" } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": lang,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

async function login(email) {
  const res = await call("POST", "/api/v1/auth/login", { body: { email, password: PASSWORD } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data.accessToken;
}

const expectError = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body).sort(), ["code", "message", "success"]);
  assert.equal(res.body.success, false);
  assert.equal(res.body.code, code);
};

let admin, editor, viewer;

before(async () => {
  [admin, editor, viewer] = await Promise.all([login(ADMIN), login(EDITOR), login(VIEWER)]);
});

describe("auth", () => {
  test("wrong password is a 400 INVALID_CREDENTIALS", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: ADMIN, password: "nope-nope" } }), 400, "INVALID_CREDENTIALS");
  });

  test("unknown email looks the same as a wrong password", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "ghost@temelite.com", password: "x" } }), 400, "INVALID_CREDENTIALS");
  });

  test("bad input is VALIDATION_ERROR, malformed JSON is INVALID_REQUEST", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "not-an-email" } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/auth/login", { body: "{oops" }), 400, "INVALID_REQUEST");
  });

  test("me returns role and permissions, localized", async () => {
    const en = await call("GET", "/api/v1/auth/me", { token: admin });
    assert.equal(en.status, 200);
    assert.equal(en.body.data.email, ADMIN);
    assert.equal(en.body.data.role.key, "super_admin");
    assert.ok(en.body.data.permissions.includes("roles.manage"));
    assert.equal(en.body.data.password_hash, undefined);
    const ar = await call("GET", "/api/v1/auth/me", { token: admin, lang: "ar" });
    assert.equal(ar.body.data.role.name, "مسؤول");
  });

  test("missing, invalid and tampered tokens are 401", async () => {
    expectError(await call("GET", "/api/v1/auth/me"), 401, "AUTH_REQUIRED");
    expectError(await call("GET", "/api/v1/auth/me", { token: "garbage" }), 401, "TOKEN_INVALID");
    const [h, p] = admin.split(".");
    expectError(await call("GET", "/api/v1/auth/me", { token: `${h}.${p}.invalidsignature` }), 401, "TOKEN_INVALID");
  });
});

describe("permissions are enforced by the API", () => {
  test("viewer can list admins but not invite one", async () => {
    assert.equal((await call("GET", "/api/v1/users", { token: viewer })).status, 200);
    expectError(
      await call("POST", "/api/v1/users", { token: viewer, body: { name: "X Y", email: "x@y.com", roleId: "x" } }),
      400,
      "PERMISSION_DENIED",
    );
  });

  test("editor cannot see roles or change settings", async () => {
    expectError(await call("GET", "/api/v1/roles", { token: editor }), 400, "PERMISSION_DENIED");
    expectError(await call("PUT", "/api/v1/settings", { token: editor, body: {} }), 400, "PERMISSION_DENIED");
  });
});

describe("users (admins)", () => {
  test("list is paginated and filterable", async () => {
    const res = await call("GET", "/api/v1/users?page=1&pageSize=2&search=a", { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.pageSize, 2);
    assert.ok(res.body.data.items.length <= 2);
    assert.ok(res.body.data.total >= res.body.data.items.length);
  });

  test("invite, duplicate email, and role checks", async () => {
    const roles = (await call("GET", "/api/v1/roles", { token: admin })).body.data;
    const viewerRole = roles.find((r) => r.key === "viewer");
    const email = `invitee.${Date.now()}@temelite.com`;
    const created = await call("POST", "/api/v1/users", { token: admin, body: { name: "New Admin", email, roleId: viewerRole.id } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.data.status, "invited");
    expectError(
      await call("POST", "/api/v1/users", { token: admin, body: { name: "Dup", email: email.toUpperCase(), roleId: viewerRole.id } }),
      400,
      "EMAIL_ALREADY_EXISTS",
    );
    expectError(await call("POST", "/api/v1/users", { token: admin, body: { name: "Bad", email: "bad", roleId: viewerRole.id } }), 400, "INVALID_EMAIL");
    expectError(
      await call("POST", "/api/v1/users", { token: admin, body: { name: "No Role", email: `r.${email}`, roleId: "00000000-0000-0000-0000-000000000000" } }),
      400,
      "ROLE_NOT_FOUND",
    );
    // An invited admin can't sign in yet
    expectError(await call("POST", "/api/v1/auth/login", { body: { email, password: PASSWORD } }), 400, "INVALID_CREDENTIALS");
  });

  test("admins can't change their own status", async () => {
    const me = (await call("GET", "/api/v1/auth/me", { token: admin })).body.data;
    expectError(await call("PATCH", `/api/v1/users/${me.id}`, { token: admin, body: { status: "suspended" } }), 400, "ACTION_NOT_ALLOWED");
  });

  test("suspending an admin blocks their session and login; reactivating restores it", async () => {
    const list = (await call("GET", `/api/v1/users?search=${encodeURIComponent(VIEWER)}`, { token: admin })).body.data;
    const target = list.items[0];
    assert.equal((await call("PATCH", `/api/v1/users/${target.id}`, { token: admin, body: { status: "suspended" } })).status, 200);
    expectError(await call("GET", "/api/v1/auth/me", { token: viewer }), 401, "ACCOUNT_SUSPENDED");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: VIEWER, password: PASSWORD } }), 400, "ACCOUNT_SUSPENDED");
    assert.equal((await call("PATCH", `/api/v1/users/${target.id}`, { token: admin, body: { status: "active" } })).status, 200);
    assert.equal((await call("GET", "/api/v1/auth/me", { token: viewer })).status, 200);
  });

  test("unknown user id is USER_NOT_FOUND", async () => {
    expectError(await call("PATCH", "/api/v1/users/not-a-uuid", { token: admin, body: { status: "active" } }), 400, "USER_NOT_FOUND");
  });
});

describe("roles and permissions", () => {
  test("roles have counts", async () => {
    const res = await call("GET", "/api/v1/roles", { token: admin });
    assert.equal(res.status, 200);
    const superAdmin = res.body.data.find((r) => r.key === "super_admin");
    assert.ok(superAdmin.userCount >= 1);
    assert.ok(superAdmin.permissionCount > 0);
  });

  test("matrix round-trips and super admin can't lose permissions", async () => {
    const { data } = (await call("GET", "/api/v1/permissions", { token: admin })).body;
    const roles = data.roles;
    const superAdmin = roles.find((r) => r.key === "super_admin");
    const editorRole = roles.find((r) => r.key === "editor");
    const original = data.matrix[editorRole.id];

    const saved = await call("PUT", "/api/v1/permissions", { token: admin, body: { matrix: { ...data.matrix, [editorRole.id]: ["users.view"] } } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.data.matrix[editorRole.id], ["users.view"]);
    // Takes effect on the editor's very next request
    expectError(await call("GET", "/api/v1/card-requests", { token: editor }), 400, "PERMISSION_DENIED");

    expectError(
      await call("PUT", "/api/v1/permissions", { token: admin, body: { matrix: { [superAdmin.id]: ["users.view"] } } }),
      400,
      "ACTION_NOT_ALLOWED",
    );
    expectError(
      await call("PUT", "/api/v1/permissions", { token: admin, body: { matrix: { [editorRole.id]: ["made.up"] } } }),
      400,
      "VALIDATION_ERROR",
    );
    await call("PUT", "/api/v1/permissions", { token: admin, body: { matrix: { [editorRole.id]: original } } });
  });
});

describe("settings", () => {
  test("read and update", async () => {
    const current = (await call("GET", "/api/v1/settings", { token: admin })).body.data;
    const updated = await call("PUT", "/api/v1/settings", { token: admin, body: { ...current, sessionTimeoutMinutes: 240 } });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.sessionTimeoutMinutes, 240);
    expectError(await call("PUT", "/api/v1/settings", { token: admin, body: { ...current, sessionTimeoutMinutes: 5 } }), 400, "VALIDATION_ERROR");
    await call("PUT", "/api/v1/settings", { token: admin, body: current });
  });
});

describe("card requests", () => {
  test("add, fetch, approve once", async () => {
    const email = `card.${Date.now()}@example.com`;
    const created = await call("POST", "/api/v1/card-requests", { token: admin, body: { name: "Card Person", email, cardType: "vip", phone: "+974 5555 1234" } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.data.status, "pending");
    const id = created.body.data.id;

    expectError(await call("POST", "/api/v1/card-requests", { token: admin, body: { name: "Card Person", email, cardType: "basic" } }), 400, "CARD_REQUEST_ALREADY_PENDING");
    expectError(await call("POST", "/api/v1/card-requests", { token: admin, body: { name: "Card Person", email: "x@y.com", cardType: "gold" } }), 400, "VALIDATION_ERROR");

    assert.equal((await call("GET", `/api/v1/card-requests/${id}`, { token: admin })).body.data.email, email);
    expectError(await call("PATCH", `/api/v1/card-requests/${id}`, { token: viewer, body: { status: "approved" } }), 400, "PERMISSION_DENIED");

    const approved = await call("PATCH", `/api/v1/card-requests/${id}`, { token: admin, body: { status: "approved" } });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.data.status, "approved");
    assert.ok(approved.body.data.reviewedBy);
    expectError(await call("PATCH", `/api/v1/card-requests/${id}`, { token: admin, body: { status: "rejected" } }), 400, "CARD_REQUEST_ALREADY_REVIEWED");
  });

  test("list filters by status", async () => {
    const res = await call("GET", "/api/v1/card-requests?status=pending&limit=5", { token: admin });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.items.every((r) => r.status === "pending"));
    expectError(await call("GET", "/api/v1/card-requests/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "CARD_REQUEST_NOT_FOUND");
  });
});

describe("dashboard overview and misc", () => {
  test("overview has the shape the dashboard renders", async () => {
    const { status, body } = await call("GET", "/api/v1/dashboard/overview", { token: viewer });
    assert.equal(status, 200);
    const d = body.data;
    for (const key of ["totalUsers", "activatedCards", "partners", "waitingList", "monthlyRevenue"]) assert.ok(d.kpis[key], key);
    assert.equal(d.growth.length, 9);
    assert.deepEqual(d.subscriptions.map((s) => s.plan), ["vip", "premium", "basic"]);
    assert.equal(typeof d.monthlyRevenue, "number");
  });

  test("unknown routes use the envelope; CORS allows the dashboard origin only", async () => {
    expectError(await call("GET", "/api/v1/nope"), 400, "ROUTE_NOT_FOUND");
    const allowed = await fetch(`${API_URL}/api/v1/health`, { headers: { Origin: "http://localhost:3000" } });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:3000");
    const other = await fetch(`${API_URL}/api/v1/health`, { headers: { Origin: "https://evil.example" } });
    assert.equal(other.headers.get("access-control-allow-origin"), null);
  });
});
