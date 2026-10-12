// End-to-end tests against a running Dashboard API and a database seeded with `npm run db:seed`
// (a Super Admin and an Admin account, see SEED_* in .env.example).
//
//   API_URL=http://localhost:4000 TEST_PASSWORD=<SEED_ADMIN_PASSWORD> npm test
//
// They create data (an invited admin, a card request), so point them at a disposable database.
import http from "node:http";
import net from "node:net";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

const API_URL = (process.env.API_URL || "http://localhost:4000").replace(/\/$/, "");
const PASSWORD = process.env.TEST_PASSWORD || "password123";
const SUPER = process.env.TEST_SUPER_ADMIN_EMAIL || "superadmin@tamelite.com";
const LIMITED = process.env.TEST_ADMIN_EMAIL || "admin@tamelite.com"; // "admin" role: no roles.manage / settings.manage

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

// Mobile numbers are unique per member / pending request, so each test run needs fresh ones
let phoneCounter = 0;
const uniquePhoneDigits = () => `${String(Date.now()).slice(-6)}${String(phoneCounter++ % 100).padStart(2, "0")}`;

const expectError = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body).sort(), ["code", "message", "success"]);
  assert.equal(res.body.success, false);
  assert.equal(res.body.code, code);
};

let admin, limited;

// Partners start inactive: a branch is active only with an offer, and the partner with an active
// branch. Adds a branch ("Main"); the test's first offer makes both active.
async function livePartner(body) {
  const partner = (await call("POST", "/api/v1/partners", { token: admin, body })).body.data;
  const openingHours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots: [{ opens: "09:00", closes: "22:00" }] }));
  const branch = await call("POST", `/api/v1/partners/${partner.id}/branches`, { token: admin, body: { nameEn: "Main", nameAr: "الرئيسي", openingHours } });
  assert.equal(branch.status, 201, JSON.stringify(branch.body));
  return (await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data;
}

before(async () => {
  [admin, limited] = await Promise.all([login(SUPER), login(LIMITED)]);
});

describe("auth", () => {
  test("wrong password is a 400 INVALID_CREDENTIALS", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: SUPER, password: "nope-nope" } }), 400, "INVALID_CREDENTIALS");
  });

  test("unknown email looks the same as a wrong password", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "ghost@tamelite.com", password: "x" } }), 400, "INVALID_CREDENTIALS");
  });

  test("bad input is VALIDATION_ERROR, malformed JSON is INVALID_REQUEST", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "not-an-email" } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/auth/login", { body: "{oops" }), 400, "INVALID_REQUEST");
  });

  test("me returns role and permissions, localized", async () => {
    const en = await call("GET", "/api/v1/auth/me", { token: admin });
    assert.equal(en.status, 200);
    assert.equal(en.body.data.email, SUPER);
    assert.equal(en.body.data.role.key, "super_admin");
    assert.ok(en.body.data.permissions.includes("roles.manage"));
    assert.equal(en.body.data.password_hash, undefined);
    const ar = await call("GET", "/api/v1/auth/me", { token: admin, lang: "ar" });
    assert.equal(ar.body.data.role.name, "المسؤول العام");
  });

  test("missing, invalid and tampered tokens are 401", async () => {
    expectError(await call("GET", "/api/v1/auth/me"), 401, "AUTH_REQUIRED");
    expectError(await call("GET", "/api/v1/auth/me", { token: "garbage" }), 401, "TOKEN_INVALID");
    const [h, p] = admin.split(".");
    expectError(await call("GET", "/api/v1/auth/me", { token: `${h}.${p}.invalidsignature` }), 401, "TOKEN_INVALID");
  });
});

describe("permissions are enforced by the API", () => {
  test("admin role can view roles but not change permissions or settings", async () => {
    assert.equal((await call("GET", "/api/v1/roles", { token: limited })).status, 200);
    expectError(await call("PUT", "/api/v1/permissions", { token: limited, body: { matrix: {} } }), 400, "PERMISSION_DENIED");
    expectError(await call("PUT", "/api/v1/settings", { token: limited, body: {} }), 400, "PERMISSION_DENIED");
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

  test("super admin adds an admin with a password, and can set a new one later", async () => {
    const roles = (await call("GET", "/api/v1/roles", { token: admin })).body.data;
    const roleId = roles.find((r) => r.key !== "super_admin").id;
    const email = `added.${Date.now()}@tamelite.com`;
    const body = { name: "Added Admin", email, roleId, password: "Added#Pass1" };
    // Only the super admin (users.addDirect), strong password, free email
    expectError(await call("POST", "/api/v1/users/add", { token: limited, body }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", "/api/v1/users/add", { token: admin, body: { ...body, password: "weakpass1" } }), 400, "WEAK_PASSWORD");
    expectError(await call("POST", "/api/v1/users/add", { token: admin, body: { ...body, email: SUPER } }), 400, "EMAIL_ALREADY_EXISTS");

    const added = await call("POST", "/api/v1/users/add", { token: admin, body: { ...body, email: email.toUpperCase() } });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(added.body.data.status, "active");
    assert.equal(added.body.data.email, email);
    assert.equal(added.body.data.inviteDelivery, undefined, "nothing emailed");

    const signIn = await call("POST", "/api/v1/auth/login", { body: { email, password: "Added#Pass1" } });
    assert.equal(signIn.status, 200, JSON.stringify(signIn.body));
    const session = signIn.body.data.accessToken;

    // Super admin sets a new password: the old one and the old session stop working
    const url = `/api/v1/users/${added.body.data.id}/password`;
    expectError(await call("POST", url, { token: limited, body: { password: "Newer#Pass2" } }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", url, { token: admin, body: { password: "weak" } }), 400, "WEAK_PASSWORD");
    const me = (await call("GET", "/api/v1/auth/me", { token: admin })).body.data;
    expectError(await call("POST", `/api/v1/users/${me.id}/password`, { token: admin, body: { password: "Newer#Pass2" } }), 400, "ACTION_NOT_ALLOWED");
    await new Promise((r) => setTimeout(r, 1100)); // the session to end was issued a second earlier
    assert.equal((await call("POST", url, { token: admin, body: { password: "Newer#Pass2" } })).status, 200);
    expectError(await call("GET", "/api/v1/auth/me", { token: session }), 401, "TOKEN_INVALID");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email, password: "Added#Pass1" } }), 400, "INVALID_CREDENTIALS");
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { email, password: "Newer#Pass2" } })).status, 200);

    // Setting a password for an invited admin activates them
    const invited = await call("POST", "/api/v1/users", { token: admin, body: { name: "Invited Then Set", email: `set.${Date.now()}@tamelite.com`, roleId } });
    const activated = await call("POST", `/api/v1/users/${invited.body.data.id}/password`, { token: admin, body: { password: "Invite#Set1" } });
    assert.equal(activated.body.data.status, "active");

    // Suspended afterwards (admins are never deleted)
    for (const id of [added.body.data.id, invited.body.data.id]) {
      assert.equal((await call("PATCH", `/api/v1/users/${id}`, { token: admin, body: { status: "suspended" } })).status, 200);
    }
  });

  test("invite, duplicate email, and role checks", async () => {
    const roles = (await call("GET", "/api/v1/roles", { token: admin })).body.data;
    const viewerRole = roles.find((r) => r.key === "admin");
    const email = `invitee.${Date.now()}@tamelite.com`;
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
    const list = (await call("GET", `/api/v1/users?search=${encodeURIComponent(LIMITED)}`, { token: admin })).body.data;
    const target = list.items[0];
    assert.equal((await call("PATCH", `/api/v1/users/${target.id}`, { token: admin, body: { status: "suspended" } })).status, 200);
    expectError(await call("GET", "/api/v1/auth/me", { token: limited }), 401, "ACCOUNT_SUSPENDED");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: LIMITED, password: PASSWORD } }), 400, "ACCOUNT_SUSPENDED");
    assert.equal((await call("PATCH", `/api/v1/users/${target.id}`, { token: admin, body: { status: "active" } })).status, 200);
    assert.equal((await call("GET", "/api/v1/auth/me", { token: limited })).status, 200);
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

  test("super admin adds, edits, deactivates and deletes roles (kept in the database); admin can't", async () => {
    const stamp = Date.now();
    const body = { nameEn: `Store Manager ${stamp}`, nameAr: "مدير المتجر", descriptionEn: "Runs a store" };
    expectError(await call("POST", "/api/v1/roles", { token: limited, body }), 400, "PERMISSION_DENIED");
    const roles = (await call("GET", "/api/v1/roles", { token: admin })).body.data;
    const adminRole = roles.find((r) => r.key === "admin");
    const created = await call("POST", "/api/v1/roles", { token: admin, body: { ...body, copyPermissionsFrom: adminRole.id } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const role = created.body.data;
    assert.match(role.key, /^store_manager_\d+/);
    assert.deepEqual([role.isActive, role.isSystem, role.userCount, role.permissionCount], [true, false, 0, adminRole.permissionCount]);

    const edited = await call("PATCH", `/api/v1/roles/${role.id}`, { token: admin, body: { nameEn: `Branch Manager ${stamp}` } });
    assert.equal(edited.body.data.nameEn, `Branch Manager ${stamp}`);
    assert.equal(edited.body.data.key, role.key, "the key never changes");

    // With an admin on it, it can't be made inactive or deleted
    const email = `rolecheck.${stamp}@example.com`;
    const invited = await call("POST", "/api/v1/users", { token: admin, body: { name: "Role Check", email, roleId: role.id } });
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    expectError(await call("PATCH", `/api/v1/roles/${role.id}`, { token: admin, body: { isActive: false } }), 400, "ROLE_IN_USE");
    expectError(await call("DELETE", `/api/v1/roles/${role.id}`, { token: admin }), 400, "ROLE_IN_USE");
    // Move the admin, then it can
    await call("PATCH", `/api/v1/users/${invited.body.data.id}`, { token: admin, body: { roleId: adminRole.id } });
    const off = await call("PATCH", `/api/v1/roles/${role.id}`, { token: admin, body: { isActive: false } });
    assert.equal(off.body.data.isActive, false);
    const inactive = (await call("GET", "/api/v1/roles?status=inactive", { token: admin })).body.data;
    assert.ok(inactive.some((r) => r.id === role.id));
    assert.ok(!(await call("GET", "/api/v1/roles?status=active", { token: admin })).body.data.some((r) => r.id === role.id));
    // An inactive role can't be given to admins
    expectError(await call("POST", "/api/v1/users", { token: admin, body: { name: "No", email: `no.${email}`, roleId: role.id } }), 400, "ROLE_NOT_FOUND");

    // Delete: gone from the lists (still in the database)
    assert.deepEqual((await call("DELETE", `/api/v1/roles/${role.id}`, { token: admin })).body.data, { deleted: true });
    assert.ok(!(await call("GET", "/api/v1/roles", { token: admin })).body.data.some((r) => r.id === role.id));
    expectError(await call("PATCH", `/api/v1/roles/${role.id}`, { token: admin, body: { isActive: true } }), 400, "ROLE_NOT_FOUND");
    // A new role with the same name gets its own key
    const again = await call("POST", "/api/v1/roles", { token: admin, body: { ...body, nameEn: `Branch Manager ${stamp}` } });
    assert.notEqual(again.body.data.key, role.key);
    await call("DELETE", `/api/v1/roles/${again.body.data.id}`, { token: admin });

    // The Super Admin role can't be changed
    const superAdmin = roles.find((r) => r.key === "super_admin");
    assert.equal(superAdmin.isSystem, true);
    expectError(await call("PATCH", `/api/v1/roles/${superAdmin.id}`, { token: admin, body: { nameEn: "Boss" } }), 400, "ROLE_PROTECTED");
    expectError(await call("DELETE", `/api/v1/roles/${superAdmin.id}`, { token: admin }), 400, "ROLE_PROTECTED");
  });

  test("matrix round-trips and super admin can't lose permissions", async () => {
    const { data } = (await call("GET", "/api/v1/permissions", { token: admin })).body;
    const roles = data.roles;
    const superAdmin = roles.find((r) => r.key === "super_admin");
    const editorRole = roles.find((r) => r.key === "admin");
    const original = data.matrix[editorRole.id];

    const saved = await call("PUT", "/api/v1/permissions", { token: admin, body: { matrix: { ...data.matrix, [editorRole.id]: ["users.view"] } } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.data.matrix[editorRole.id], ["users.view"]);
    // Takes effect on that role's very next request
    expectError(await call("GET", "/api/v1/card-requests", { token: limited }), 400, "PERMISSION_DENIED");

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
  test("admin adds a request; only the super admin can approve; approval registers the member", async () => {
    const email = `card.${Date.now()}@example.com`;
    const digits = uniquePhoneDigits();
    const body = { name: "Card Person", email, phone: `+974 ${digits.slice(0, 4)} ${digits.slice(4)}`, cardType: "vip", membershipPeriod: "1_month" };
    const created = await call("POST", "/api/v1/card-requests", { token: limited, body });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.data.status, "pending");
    assert.equal(created.body.data.cardTypeName, "VIP");
    assert.ok(created.body.data.requestedBy);
    const id = created.body.data.id;

    assert.equal(created.body.data.phone, `+974${digits}`); // stored without spaces
    expectError(await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, cardType: "free" } }), 400, "CARD_REQUEST_ALREADY_PENDING");
    // Same number written differently is still the same number
    expectError(
      await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, email: `other.${email}`, phone: `+974-${digits}` } }),
      400,
      "CARD_REQUEST_PHONE_PENDING",
    );
    expectError(await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, email: "x@y.com", cardType: "gold" } }), 400, "CARD_TYPE_NOT_FOUND");
    // The phone number is optional
    const noPhone = await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, email: `nophone.${email}`, phone: undefined } });
    assert.deepEqual([noPhone.status, noPhone.body.data?.phone], [201, null], JSON.stringify(noPhone.body));
    assert.equal((await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, email: `blank.${email}`, phone: "" } })).body.data?.phone, null);

    assert.equal((await call("GET", `/api/v1/card-requests/${id}`, { token: admin })).body.data.email, email);
    expectError(await call("PATCH", `/api/v1/card-requests/${id}`, { token: limited, body: { status: "approved" } }), 400, "PERMISSION_DENIED");

    const approved = await call("PATCH", `/api/v1/card-requests/${id}`, { token: admin, body: { status: "approved" } });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.data.status, "approved");
    assert.equal(approved.body.data.member.isNew, true);
    assert.match(approved.body.data.temporaryPassword, /^[A-Za-z2-9]{12}$/);
    // Emailed to the member when SMTP is set up; otherwise says why not (never fails the approval)
    const delivery = approved.body.data.emailDelivery;
    assert.ok(delivery.sent === true || ["not_configured", "failed"].includes(delivery.error), JSON.stringify(delivery));
    if (process.env.EXPECT_EMAIL_SENT === "true") assert.equal(delivery.sent, true);
    assert.equal(approved.body.data.memberId, approved.body.data.member.id);
    expectError(await call("PATCH", `/api/v1/card-requests/${id}`, { token: admin, body: { status: "rejected" } }), 400, "CARD_REQUEST_ALREADY_REVIEWED");

    // The new member is listed, marked as added by an admin, with a temporary password to change
    const members = await call("GET", `/api/v1/members?search=${encodeURIComponent(email)}`, { token: limited });
    assert.equal(members.status, 200);
    assert.equal(members.body.data.total, 1);
    const member = members.body.data.items[0];
    assert.equal(member.source, "admin_request");
    assert.equal(member.status, "active");
    assert.equal(member.cardType, "vip");
    assert.equal(member.mustChangePassword, true);
    assert.equal(member.password_hash, undefined);

    // Searching by the number as typed finds them
    const byPhone = await call("GET", `/api/v1/members?search=${encodeURIComponent(`${digits.slice(0, 4)} ${digits.slice(4)}`)}`, { token: admin });
    assert.ok(byPhone.body.data.items.some((m) => m.id === member.id));

    // Once registered, the email and the mobile number can't be used for another registration
    expectError(await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, email: email.toUpperCase(), cardType: "premium" } }), 400, "MEMBER_EMAIL_EXISTS");
    expectError(await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, email: `new.${email}` } }), 400, "MEMBER_PHONE_EXISTS");
  });

  test("rejecting creates no member", async () => {
    const email = `reject.${Date.now()}@example.com`;
    const created = await call("POST", "/api/v1/card-requests", { token: limited, body: { name: "No Card", email, phone: `+974${uniquePhoneDigits()}`, cardType: "free", membershipPeriod: "1_month" } });
    const rejected = await call("PATCH", `/api/v1/card-requests/${created.body.data.id}`, { token: admin, body: { status: "rejected" } });
    assert.equal(rejected.body.data.status, "rejected");
    assert.equal(rejected.body.data.member, null);
    assert.equal(rejected.body.data.emailDelivery, null);
    assert.equal((await call("GET", `/api/v1/members?search=${encodeURIComponent(email)}`, { token: admin })).body.data.total, 0);
  });

  test("only the super admin edits and deletes; approved requests are kept", async () => {
    const stamp = Date.now();
    const add = (email) =>
      call("POST", "/api/v1/card-requests", { token: limited, body: { name: "Edit Me", email, phone: `+974${uniquePhoneDigits()}`, cardType: "free", membershipPeriod: "1_month" } });
    const first = (await add(`edit.${stamp}@example.com`)).body.data;
    const second = (await add(`edit2.${stamp}@example.com`)).body.data;
    const url = `/api/v1/card-requests/${first.id}`;
    const changes = { name: "Edited Name", email: `edited.${stamp}@example.com`, phone: `+974 ${uniquePhoneDigits()}`, cardType: "premium", membershipPeriod: "1_month" };

    // The admin role can add requests but not edit or delete them
    expectError(await call("PUT", url, { token: limited, body: changes }), 400, "PERMISSION_DENIED");
    expectError(await call("DELETE", url, { token: limited }), 400, "PERMISSION_DENIED");

    const edited = await call("PUT", url, { token: admin, body: changes });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.data.name, "Edited Name");
    assert.equal(edited.body.data.email, changes.email);
    assert.equal(edited.body.data.phone, changes.phone.replace(/\s/g, ""));
    assert.equal(edited.body.data.cardType, "premium");
    assert.equal(edited.body.data.status, "pending");
    // Saving without changes is fine; taking another pending request's email or phone is not
    assert.equal((await call("PUT", url, { token: admin, body: changes })).status, 200);
    expectError(await call("PUT", url, { token: admin, body: { ...changes, email: second.email } }), 400, "CARD_REQUEST_ALREADY_PENDING");
    expectError(await call("PUT", url, { token: admin, body: { ...changes, phone: second.phone } }), 400, "CARD_REQUEST_PHONE_PENDING");
    expectError(await call("PUT", url, { token: admin, body: { ...changes, cardType: "gold" } }), 400, "CARD_TYPE_NOT_FOUND");

    // Approved: can't be edited or deleted
    assert.equal((await call("PATCH", url, { token: admin, body: { status: "approved" } })).status, 200);
    expectError(await call("PUT", url, { token: admin, body: changes }), 400, "CARD_REQUEST_NOT_EDITABLE");
    expectError(await call("DELETE", url, { token: admin }), 400, "CARD_REQUEST_NOT_DELETABLE");
    // ...and its member's email can't be moved onto another request
    expectError(
      await call("PUT", `/api/v1/card-requests/${second.id}`, { token: admin, body: { ...changes, phone: second.phone } }),
      400,
      "MEMBER_EMAIL_EXISTS",
    );

    // Pending and rejected requests can be deleted: only marked, the record stays
    const deleted = await call("DELETE", `/api/v1/card-requests/${second.id}`, { token: admin });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.equal(deleted.body.data.status, "deleted");
    assert.ok(deleted.body.data.deletedAt);
    assert.ok(deleted.body.data.deletedBy?.name);
    const kept = await call("GET", `/api/v1/card-requests/${second.id}`, { token: admin });
    assert.equal(kept.body.data.status, "deleted");
    assert.equal(kept.body.data.email, second.email);
    expectError(await call("DELETE", `/api/v1/card-requests/${second.id}`, { token: admin }), 400, "CARD_REQUEST_DELETED");
    expectError(await call("PATCH", `/api/v1/card-requests/${second.id}`, { token: admin, body: { status: "approved" } }), 400, "CARD_REQUEST_DELETED");
    expectError(await call("PUT", `/api/v1/card-requests/${second.id}`, { token: admin, body: changes }), 400, "CARD_REQUEST_DELETED");

    // Hidden from the normal list; listed under status=deleted, for managers only
    const all = (await call("GET", "/api/v1/card-requests?limit=100", { token: admin })).body.data.items;
    assert.ok(all.every((r) => r.status !== "deleted"));
    const deletedList = await call("GET", "/api/v1/card-requests?status=deleted&limit=100", { token: admin });
    assert.ok(deletedList.body.data.items.some((r) => r.id === second.id));
    expectError(await call("GET", "/api/v1/card-requests?status=deleted", { token: limited }), 400, "PERMISSION_DENIED");

    // A deleted request no longer holds its email / phone
    const again = await add(second.email);
    assert.equal(again.status, 201, JSON.stringify(again.body));

    const third = (await add(`edit3.${stamp}@example.com`)).body.data;
    await call("PATCH", `/api/v1/card-requests/${third.id}`, { token: admin, body: { status: "rejected" } });
    assert.equal((await call("DELETE", `/api/v1/card-requests/${third.id}`, { token: admin })).status, 200);
  });

  test("name, email and phone rules; separate filters for each field", async () => {
    const base = { name: "Rule Check", email: `rules.${Date.now()}@example.com`, phone: `+974${uniquePhoneDigits()}`, cardType: "free", membershipPeriod: "1_month" };
    const add = (body) => call("POST", "/api/v1/card-requests", { token: limited, body });
    expectError(await add({ ...base, name: "x".repeat(101) }), 400, "VALIDATION_ERROR");
    expectError(await add({ ...base, name: "x" }), 400, "VALIDATION_ERROR");
    expectError(await add({ ...base, email: "rules@nowhere" }), 400, "INVALID_EMAIL");
    expectError(await add({ ...base, phone: "12345" }), 400, "VALIDATION_ERROR");
    expectError(await add({ ...base, phone: "+974 5555 12a4" }), 400, "VALIDATION_ERROR");
    expectError(await add({ ...base, phone: "+1234567890123456" }), 400, "VALIDATION_ERROR");
    const ok100 = await add({ ...base, name: `A${"b".repeat(99)}` });
    assert.equal(ok100.status, 201, JSON.stringify(ok100.body));
    const id = ok100.body.data.id;

    const q = (qs) => call("GET", `/api/v1/card-requests?limit=100&${qs}`, { token: admin }).then((r) => r.body.data.items.map((x) => x.id));
    const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    assert.ok((await q(`email=${encodeURIComponent(base.email)}`)).includes(id));
    assert.ok((await q(`phone=${encodeURIComponent(base.phone.slice(4))}`)).includes(id));
    assert.ok((await q(`name=abbb&email=${encodeURIComponent(base.email)}`)).includes(id));
    assert.deepEqual(await q(`email=${encodeURIComponent(base.email)}&name=zzzz-nobody`), []);
    assert.ok((await q(`email=${encodeURIComponent(base.email)}&dateFrom=${day(-1)}&dateTo=${day(1)}`)).includes(id));
    assert.deepEqual(await q(`email=${encodeURIComponent(base.email)}&dateFrom=2999-01-01`), []);
  });

  test("free card types have no period and never expire; paid ones need a period", async () => {
    const base = () => ({ name: "Period Rule", email: `period.${Date.now()}.${uniquePhoneDigits()}@example.com`, phone: `+974${uniquePhoneDigits()}` });
    const free = await call("POST", "/api/v1/card-requests", { token: limited, body: { ...base(), cardType: "free" } });
    assert.equal(free.status, 201, JSON.stringify(free.body));
    assert.equal(free.body.data.membershipPeriod, "none");
    // Even if a period is sent, a free card has none
    const freeWithPeriod = await call("POST", "/api/v1/card-requests", { token: limited, body: { ...base(), cardType: "free", membershipPeriod: "1_month" } });
    assert.equal(freeWithPeriod.body.data.membershipPeriod, "none");
    expectError(await call("POST", "/api/v1/card-requests", { token: limited, body: { ...base(), cardType: "vip" } }), 400, "MEMBERSHIP_PERIOD_REQUIRED");
    const approved = await call("PATCH", `/api/v1/card-requests/${free.body.data.id}`, { token: admin, body: { status: "approved" } });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.data.membership.endDate, null, "free cards: no end date");
    const member = (await call("GET", `/api/v1/members/${approved.body.data.member.id}`, { token: admin })).body.data;
    assert.equal(member.membershipPeriod, "none");
    assert.equal(member.membershipEnd, null);
    // Nothing to renew on a free card
    const renew = await call("POST", `/api/v1/members/${approved.body.data.member.id}/renew`, { token: admin, body: { period: "1_month" } });
    expectError(renew, 400, "FREE_CARD_NO_RENEWAL");
  });

  test("page sizes up to 100 are accepted", async () => {
    for (const path of ["/api/v1/members?pageSize=100", "/api/v1/users?pageSize=100", "/api/v1/card-requests?limit=100&offset=0"]) {
      const res = await call("GET", path, { token: admin });
      assert.equal(res.status, 200, `${path}: ${JSON.stringify(res.body)}`);
    }
    expectError(await call("GET", "/api/v1/members?pageSize=101", { token: admin }), 400, "VALIDATION_ERROR");
  });

  test("search and sorting; pending first, then newest first by default", async () => {
    const list = async (qs) => {
      const res = await call("GET", `/api/v1/card-requests?limit=100&${qs}`, { token: admin });
      assert.equal(res.status, 200, `${qs}: ${JSON.stringify(res.body)}`);
      return res.body.data.items;
    };
    const isSorted = (values, dir) => values.every((v, i) => i === 0 || (dir === "asc" ? values[i - 1] <= v : values[i - 1] >= v));

    const byDefault = await list("");
    const firstNotPending = byDefault.findIndex((r) => r.status !== "pending");
    assert.ok(firstNotPending === -1 || byDefault.slice(firstNotPending).every((r) => r.status !== "pending"), "pending on top");
    const pendingPart = firstNotPending === -1 ? byDefault : byDefault.slice(0, firstNotPending);
    assert.ok(isSorted(pendingPart.map((r) => r.requestedAt), "desc"), "pending ones newest first");
    assert.ok(isSorted(byDefault.slice(Math.max(firstNotPending, 0)).map((r) => r.requestedAt), "desc"), "then newest first");
    assert.ok(isSorted((await list("sortBy=requestedAt&sortDir=asc&pendingFirst=false")).map((r) => r.requestedAt), "asc"));
    // Names use the database's collation (which may ignore spaces), so check first letters and that
    // descending is exactly ascending reversed
    // With more than 100 requests, the first page ascending is the last page descending, reversed
    const nameAsc = await list("sortBy=name&sortDir=asc&pendingFirst=false");
    const total = (await call("GET", "/api/v1/card-requests?limit=1", { token: admin })).body.data.total;
    const nameDesc = await list(`sortBy=name&sortDir=desc&pendingFirst=false&offset=${Math.max(0, total - nameAsc.length)}`);
    assert.ok(isSorted(nameAsc.map((r) => r.name[0].toLowerCase()), "asc"), "names ascending");
    assert.deepEqual(nameDesc.map((r) => r.id), nameAsc.map((r) => r.id).reverse());
    for (const dir of ["asc", "desc"]) {
      const order = { pending: 1, approved: 2, rejected: 3 };
      assert.ok(isSorted((await list(`sortBy=status&sortDir=${dir}&pendingFirst=false`)).map((r) => order[r.status]), dir), `status ${dir}`);
    }
    const types = (await call("GET", "/api/v1/card-types?includeInactive=true", { token: admin })).body.data;
    const tier = Object.fromEntries(types.map((ct) => [ct.key, ct.sortOrder]));
    assert.ok(isSorted((await list("sortBy=cardType&sortDir=asc&pendingFirst=false")).map((r) => tier[r.cardType]), "asc"), "card type by tier");
    expectError(await call("GET", "/api/v1/card-requests?sortBy=password", { token: admin }), 400, "VALIDATION_ERROR");

    // Search by name, email, or phone as typed
    const digits = uniquePhoneDigits();
    const stamp = Date.now().toString(36);
    const email = `findme.${stamp}@example.com`;
    // Unique per run: earlier runs leave their requests behind
    await call("POST", "/api/v1/card-requests", { token: limited, body: { name: `Zyxwv${stamp} Findable`, email, phone: `+974${digits}`, cardType: "free", membershipPeriod: "1_month" } });
    for (const q of [`zyxwv${stamp} find`, email.toUpperCase(), `${digits.slice(0, 4)} ${digits.slice(4)}`]) {
      const found = await list(`search=${encodeURIComponent(q)}`);
      assert.equal(found.length, 1, `search "${q}"`);
      assert.equal(found[0].email, email);
    }
    assert.equal((await list(`search=${encodeURIComponent(`zyxwv${stamp}`)}&cardType=vip`)).length, 0);
  });

  test("list filters by status", async () => {
    const res = await call("GET", "/api/v1/card-requests?status=pending&limit=5", { token: admin });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.items.every((r) => r.status === "pending"));
    expectError(await call("GET", "/api/v1/card-requests/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "CARD_REQUEST_NOT_FOUND");
  });
});

describe("members", () => {
  // Registers a member through the normal flow: admin adds a request, super admin approves it
  async function registerMember(label, membershipPeriod = "1_month") {
    const email = `${label}.${Date.now()}@example.com`;
    const phone = `+974${uniquePhoneDigits()}`;
    const req = await call("POST", "/api/v1/card-requests", { token: limited, body: { name: "Member Person", email, phone, cardType: "premium", membershipPeriod } });
    const approved = await call("PATCH", `/api/v1/card-requests/${req.body.data.id}`, { token: admin, body: { status: "approved" } });
    return { id: approved.body.data.member.id, requestId: req.body.data.id, email, phone };
  }

  test("a member needs an email or a mobile number, not both", async () => {
    const m = await registerMember("contact");
    const url = `/api/v1/members/${m.id}`;
    const base = { name: "Contact Check", cardType: "premium" };
    const phoneOnly = await call("PUT", url, { token: admin, body: { ...base, email: "", phone: m.phone } });
    assert.equal(phoneOnly.status, 200, JSON.stringify(phoneOnly.body));
    assert.equal(phoneOnly.body.data.email, null);
    expectError(await call("PUT", url, { token: admin, body: { ...base, email: "", phone: "" } }), 400, "EMAIL_OR_PHONE_REQUIRED");
    const back = await call("PUT", url, { token: admin, body: { ...base, email: m.email, phone: m.phone } });
    assert.equal(back.body.data.email, m.email);
  });

  test("only the super admin edits members; email and phone stay unique", async () => {
    const a = await registerMember("edit-a");
    const b = await registerMember("edit-b");
    const url = `/api/v1/members/${a.id}`;
    const changes = { name: "Renamed Member", email: `renamed.${a.email}`, phone: `+974 ${uniquePhoneDigits()}`, cardType: "vip" };

    expectError(await call("PUT", url, { token: limited, body: changes }), 400, "PERMISSION_DENIED");

    const edited = await call("PUT", url, { token: admin, body: changes });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.data.name, "Renamed Member");
    assert.equal(edited.body.data.email, changes.email);
    assert.equal(edited.body.data.phone, changes.phone.replace(/\s/g, ""));
    assert.equal(edited.body.data.cardType, "vip");
    assert.equal(edited.body.data.status, "active"); // editing never changes the status
    assert.equal((await call("GET", url, { token: admin })).body.data.email, changes.email);

    expectError(await call("PUT", url, { token: admin, body: { ...changes, email: b.email.toUpperCase() } }), 400, "MEMBER_EMAIL_EXISTS");
    expectError(await call("PUT", url, { token: admin, body: { ...changes, phone: b.phone } }), 400, "MEMBER_PHONE_EXISTS");
    expectError(await call("PUT", url, { token: admin, body: { ...changes, cardType: "gold" } }), 400, "CARD_TYPE_NOT_FOUND");
    expectError(await call("PUT", url, { token: admin, body: { ...changes, name: "x".repeat(101) } }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", url, { token: admin, body: { ...changes, email: "not-an-email" } }), 400, "INVALID_EMAIL");
    expectError(await call("PUT", url, { token: admin, body: { ...changes, phone: "12345" } }), 400, "VALIDATION_ERROR");
    // Phone and card type can be cleared
    const cleared = await call("PUT", url, { token: admin, body: { ...changes, phone: "", cardType: "" } });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    assert.equal(cleared.body.data.phone, null);
    assert.equal(cleared.body.data.cardType, null);
  });

  test("suspend and reactivate only change the status, and only the super admin can", async () => {
    const m = await registerMember("suspend");
    const url = `/api/v1/members/${m.id}`;

    expectError(await call("PATCH", url, { token: limited, body: { status: "suspended" } }), 400, "PERMISSION_DENIED");
    const suspended = await call("PATCH", url, { token: admin, body: { status: "suspended" } });
    assert.equal(suspended.status, 200, JSON.stringify(suspended.body));
    assert.equal(suspended.body.data.status, "suspended");
    assert.ok(suspended.body.data.statusChangedAt);
    assert.ok(suspended.body.data.statusChangedBy?.name);
    assert.equal(suspended.body.data.email, m.email); // data untouched
    // Suspended members are still listed
    assert.equal((await call("GET", `/api/v1/members?email=${encodeURIComponent(m.email)}`, { token: admin })).body.data.total, 1);

    const back = await call("PATCH", url, { token: admin, body: { status: "active" } });
    assert.equal(back.body.data.status, "active");
    expectError(await call("PATCH", url, { token: admin, body: { status: "waiting" } }), 400, "VALIDATION_ERROR");
  });

  test("deactivating only marks the member, keeps their email and phone reserved, and can be undone", async () => {
    const m = await registerMember("deact");
    const url = `/api/v1/members/${m.id}`;

    expectError(await call("PATCH", url, { token: limited, body: { status: "deactivated" } }), 400, "PERMISSION_DENIED");
    const deactivated = await call("PATCH", url, { token: admin, body: { status: "deactivated" } });
    assert.equal(deactivated.status, 200, JSON.stringify(deactivated.body));
    assert.equal(deactivated.body.data.status, "deactivated");
    assert.equal(deactivated.body.data.email, m.email);

    // Still in the database, hidden from the normal list
    assert.equal((await call("GET", url, { token: admin })).body.data.status, "deactivated");
    const byEmail = `/api/v1/members?email=${encodeURIComponent(m.email)}`;
    assert.equal((await call("GET", byEmail, { token: admin })).body.data.total, 0);
    assert.equal((await call("GET", `${byEmail}&status=deactivated`, { token: admin })).body.data.total, 1);
    expectError(await call("GET", "/api/v1/members?status=deactivated", { token: limited }), 400, "PERMISSION_DENIED");

    expectError(await call("PATCH", url, { token: admin, body: { status: "suspended" } }), 400, "MEMBER_DEACTIVATED");
    expectError(await call("PUT", url, { token: admin, body: { name: "X Y", email: m.email, phone: m.phone, cardType: "free" } }), 400, "MEMBER_DEACTIVATED");

    // Reactivating works while nobody else has taken their email / phone
    assert.equal((await call("PATCH", url, { token: admin, body: { status: "active" } })).body.data.status, "active");
    await call("PATCH", url, { token: admin, body: { status: "deactivated" } });

    // A deactivated member keeps their email and phone: nobody else can take them, they can be reactivated
    const body = { name: "Someone Else", email: m.email, phone: `+974${uniquePhoneDigits()}`, cardType: "free" };
    expectError(await call("POST", "/api/v1/card-requests", { token: limited, body }), 400, "MEMBER_EMAIL_EXISTS");
    expectError(await call("POST", "/api/v1/card-requests", { token: limited, body: { ...body, email: `other.${Date.now()}@example.com`, phone: m.phone } }), 400, "MEMBER_PHONE_EXISTS");
    assert.equal((await call("PATCH", url, { token: admin, body: { status: "active" } })).body.data.status, "active");
  });

  test("a member who deleted their account in the app is shown as deleted and can't be changed", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const m = await registerMember("deleted");
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    await pool.query("UPDATE members SET status = 'deleted', status_changed_at = now(), closed_by_member_at = now() WHERE id = $1", [m.id]);
    await pool.end();
    const url = `/api/v1/members/${m.id}`;
    const one = (await call("GET", url, { token: admin })).body.data;
    assert.equal(one.status, "deleted");
    assert.equal(one.closedByMember, true);
    // Hidden from the normal list, listed under Deleted (managers only)
    const byEmail = `/api/v1/members?email=${encodeURIComponent(m.email)}`;
    assert.equal((await call("GET", byEmail, { token: admin })).body.data.total, 0);
    assert.equal((await call("GET", `${byEmail}&status=deleted`, { token: admin })).body.data.total, 1);
    expectError(await call("GET", "/api/v1/members?status=deleted", { token: limited }), 400, "PERMISSION_DENIED");
    expectError(await call("PATCH", url, { token: admin, body: { status: "active" } }), 400, "MEMBER_DELETED");
    // Their email is free again: a new card request can use it
    const req = await call("POST", "/api/v1/card-requests", { token: limited, body: { name: "Back Again", email: m.email, phone: `+974${uniquePhoneDigits()}`, cardType: "free" } });
    assert.equal(req.status, 201, JSON.stringify(req.body));
  });

  test("super admin activates a waiting member (no membership yet): card type + period start it", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    // Like an app sign-up from before card types were chosen: waiting, no card, no membership
    const toWaiting = (id) =>
      pool.query(
        `UPDATE members SET status = 'waiting', plan = NULL, card_number = NULL, card_activated_at = NULL,
                membership_period = NULL, membership_start = NULL, membership_end = NULL WHERE id = $1`,
        [id],
      );
    const paid = await registerMember("waiting-paid");
    const free = await registerMember("waiting-free");
    await toWaiting(paid.id);
    await toWaiting(free.id);
    await pool.end();

    const url = `/api/v1/members/${paid.id}`;
    expectError(await call("PATCH", url, { token: limited, body: { status: "active" } }), 400, "PERMISSION_DENIED");
    expectError(await call("PATCH", url, { token: admin, body: { status: "active" } }), 400, "MEMBER_HAS_NO_CARD");
    expectError(await call("PATCH", url, { token: admin, body: { status: "active", cardType: "premium" } }), 400, "MEMBERSHIP_PERIOD_REQUIRED");
    expectError(await call("PATCH", url, { token: admin, body: { status: "active", cardType: "premium", period: "lifetime" } }), 400, "MEMBERSHIP_PERIOD_NOT_OFFERED");
    const activated = await call("PATCH", url, { token: admin, body: { status: "active", cardType: "premium", period: "3_months" } });
    assert.equal(activated.status, 200, JSON.stringify(activated.body));
    const a = activated.body.data;
    assert.deepEqual([a.status, a.cardType, a.membershipPeriod], ["active", "premium", "3_months"]);
    assert.match(a.cardNumber, /^90\d{10}$/);
    assert.ok(a.membershipEnd > a.membershipStart);

    // Free card: no period asked, never expires
    const f = (await call("PATCH", `/api/v1/members/${free.id}`, { token: admin, body: { status: "active", cardType: "free" } })).body.data;
    assert.deepEqual([f.status, f.cardType, f.membershipPeriod, f.membershipEnd], ["active", "free", "none", null]);

    // Then suspend / deactivate / reactivate as usual (no new period)
    assert.equal((await call("PATCH", url, { token: admin, body: { status: "suspended" } })).body.data.status, "suspended");
    const back = (await call("PATCH", url, { token: admin, body: { status: "active" } })).body.data;
    assert.deepEqual([back.status, back.membershipStart], ["active", a.membershipStart]);
  });

  test("super admin turns off a member's two-factor authentication", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const m = await registerMember("twofactor");
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    // As if the member turned it on in the app
    await pool.query(`UPDATE members SET two_factor_enabled = true, two_factor_secret = 'v1:test' WHERE id = $1`, [m.id]);
    await pool.query(`INSERT INTO member_two_factor_backup_codes (member_id, code_hash) VALUES ($1, 'x'), ($1, 'y')`, [m.id]);
    const url = `/api/v1/members/${m.id}/two-factor/disable`;
    assert.equal((await call("GET", `/api/v1/members/${m.id}`, { token: admin })).body.data.twoFactorEnabled, true);
    expectError(await call("POST", url, { token: limited }), 400, "PERMISSION_DENIED");
    const off = await call("POST", url, { token: admin });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.equal(off.body.data.twoFactorEnabled, false);
    expectError(await call("POST", url, { token: admin }), 400, "TWO_FACTOR_NOT_ENABLED");
    const row = (await pool.query(`SELECT two_factor_secret, two_factor_changed_by IS NOT NULL AS by_admin FROM members WHERE id = $1`, [m.id])).rows[0];
    const codes = (await pool.query(`SELECT count(*)::int AS live FROM member_two_factor_backup_codes WHERE member_id = $1 AND revoked_at IS NULL`, [m.id])).rows[0];
    await pool.end();
    assert.deepEqual([row.two_factor_secret, row.by_admin, codes.live], [null, true, 0]);
  });

  test("categories: main and sub-categories only (two levels), plans inherited or narrowed (never wider), move, reorder, deactivate", async () => {
    const stamp = Date.now();
    const make = async (body) => {
      const res = await call("POST", "/api/v1/categories", { token: admin, body: { nameAr: "فئة", ...body } });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.data;
    };
    expectError(await call("POST", "/api/v1/categories", { token: limited, body: { nameEn: "X", nameAr: "س" } }), 400, "PERMISSION_DENIED");

    const root = await make({ nameEn: `Dining ${stamp}`, icon: "🍽️" });
    const plans = (await call("GET", "/api/v1/categories", { token: limited })).body.data.plans.map((p) => p.key);
    assert.deepEqual(root.plans.map((p) => p.key), plans, "top level: every plan");
    assert.equal(root.allowsChildren, true, "main categories take sub-categories");
    const leaf = await make({ nameEn: `Bakeries ${stamp}`, parentId: root.id });
    await call("DELETE", `/api/v1/categories/${leaf.id}`, { token: admin });
    const child = await make({ nameEn: `Restaurants ${stamp}`, parentId: root.id, allowsChildren: true });
    assert.deepEqual([child.depth, child.path.length, child.restricted, child.allowsChildren], [1, 2, false, false], "a sub-category never has its own");
    // No third level
    expectError(await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: "Too deep", nameAr: "س", parentId: child.id } }), 400, "CATEGORY_TOO_DEEP");
    const vipOnly = await make({ nameEn: `Fine dining ${stamp}`, parentId: root.id, restricted: true, cardTypes: ["vip"] });
    assert.deepEqual(vipOnly.plans.map((p) => p.key), ["vip"]);
    // A sub-category can't be open to a plan its main category isn't; otherwise it inherits
    const vipMain = await make({ nameEn: `VIP lounges ${stamp}`, restricted: true, cardTypes: ["vip"] });
    expectError(
      await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: "Too wide", nameAr: "س", parentId: vipMain.id, restricted: true, cardTypes: ["premium"] } }),
      400,
      "CATEGORY_PLANS_OUTSIDE_PARENT",
    );
    const lounge = await make({ nameEn: `Airport lounge ${stamp}`, parentId: vipMain.id });
    assert.deepEqual([lounge.depth, lounge.plans.map((p) => p.key)], [1, ["vip"]], "inherits the narrowed plans");
    expectError(await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: "R", nameAr: "س", restricted: true, cardTypes: [] } }), 400, "CATEGORY_PLANS_REQUIRED");

    // Moves: not under itself; a main category with sub-categories can't become a sub-category
    expectError(await call("PATCH", `/api/v1/categories/${root.id}`, { token: admin, body: { parentId: root.id } }), 400, "CATEGORY_MOVE_INVALID");
    expectError(await call("PATCH", `/api/v1/categories/${root.id}`, { token: admin, body: { parentId: vipMain.id } }), 400, "CATEGORY_TOO_DEEP");
    // A sub-category can become a main category (keeping its own list) and go back
    const moved = await call("PATCH", `/api/v1/categories/${vipOnly.id}`, { token: admin, body: { parentId: null } });
    assert.deepEqual([moved.body.data.depth, moved.body.data.plans.map((p) => p.key), moved.body.data.allowsChildren], [0, ["vip"], true]);
    const back = await call("PATCH", `/api/v1/categories/${vipOnly.id}`, { token: admin, body: { parentId: root.id } });
    assert.deepEqual([back.body.data.depth, back.body.data.allowsChildren], [1, false]);

    // Reorder the sub-categories of `root`
    const second = await make({ nameEn: `Cafes ${stamp}`, parentId: root.id });
    expectError(await call("POST", "/api/v1/categories/reorder", { token: admin, body: { parentId: root.id, ids: [second.id] } }), 400, "CATEGORY_REORDER_INVALID");
    // Every sub-category is listed, the inactive "Bakeries" included
    const reordered = await call("POST", "/api/v1/categories/reorder", { token: admin, body: { parentId: root.id, ids: [second.id, vipOnly.id, child.id, leaf.id] } });
    const kids = reordered.body.data.items.filter((c) => c.parentId === root.id).map((c) => c.id);
    assert.deepEqual(kids, [second.id, vipOnly.id, child.id, leaf.id]);

    // "Delete" = inactive; its sub-categories are hidden with it (not deleted)
    const off = await call("DELETE", `/api/v1/categories/${vipMain.id}`, { token: admin });
    assert.equal(off.body.data.isActive, false);
    const items = (await call("GET", "/api/v1/categories", { token: admin })).body.data.items;
    const find = (id) => items.find((c) => c.id === id);
    assert.deepEqual([find(vipMain.id).isShown, find(lounge.id).isActive, find(lounge.id).isShown], [false, true, false]);
    expectError(await call("PATCH", "/api/v1/categories/00000000-0000-0000-0000-000000000000", { token: admin, body: { nameEn: "X" } }), 400, "CATEGORY_NOT_FOUND");
    // Tidy up: the test categories inactive
    await call("DELETE", `/api/v1/categories/${root.id}`, { token: admin });
    assert.equal((await call("GET", "/api/v1/categories/screens", { token: limited })).status, 200);
  });

  test("category usage report: by member and by category (with sub-categories), for a period", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const stamp = Date.now();
    const make = async (body) => (await call("POST", "/api/v1/categories", { token: admin, body: { nameAr: "فئة", ...body } })).body.data;
    const main = await make({ nameEn: `Usage main ${stamp}` });
    const sub = await make({ nameEn: `Usage sub ${stamp}`, parentId: main.id });
    const one = await registerMember("usage-one");
    const two = await registerMember("usage-two");
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    const open = (member, category, times, when = "now()") =>
      pool.query(`INSERT INTO member_usage_events (member_id, kind, category_id, occurred_at) SELECT $1, 'category', $2, ${when} FROM generate_series(1, $3)`, [member, category, times]);
    await open(one.id, sub.id, 5);
    await open(one.id, main.id, 1);
    await open(two.id, sub.id, 2);
    await open(two.id, sub.id, 7, "now() - interval '60 days'"); // outside the default 30 days
    await pool.end();

    expectError(await call("GET", "/api/v1/reports/category-usage/categories", { token: limited }), 400, "PERMISSION_DENIED");
    // By member (search narrows to this test's members)
    const byMember = await call("GET", `/api/v1/reports/category-usage/members?search=${encodeURIComponent("usage-one")}`, { token: admin });
    assert.equal(byMember.status, 200, JSON.stringify(byMember.body));
    const row = byMember.body.data.items.find((i) => i.member.id === one.id);
    assert.deepEqual([row.opens, row.categories, row.top[0].categoryId, row.top[0].opens], [6, 2, sub.id, 5]);
    assert.deepEqual(row.top[0].path, [`Usage main ${stamp}`, `Usage sub ${stamp}`]);
    const detail = (await call("GET", `/api/v1/reports/category-usage/members/${one.id}`, { token: admin })).body.data;
    assert.deepEqual(detail.categories.map((c) => [c.categoryId, c.opens]), [[sub.id, 5], [main.id, 1]]);
    assert.equal(detail.totalOpens, 6);

    // By category: own opens, and totals including the sub-category (members counted once)
    const byCategory = (await call("GET", "/api/v1/reports/category-usage/categories", { token: admin })).body.data;
    const m = byCategory.items.find((c) => c.id === main.id);
    const s = byCategory.items.find((c) => c.id === sub.id);
    assert.deepEqual([m.opens, m.members, m.totalOpens, m.totalMembers], [1, 1, 8, 2]);
    assert.deepEqual([s.opens, s.members, s.depth], [7, 2, 1]);
    // A longer period includes the older opens
    const from = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
    const wide = (await call("GET", `/api/v1/reports/category-usage/categories?dateFrom=${from}`, { token: admin })).body.data;
    assert.equal(wide.items.find((c) => c.id === sub.id).opens, 14);
    expectError(await call("GET", "/api/v1/reports/category-usage/categories?dateFrom=2026-12-01&dateTo=2026-01-01", { token: admin }), 400, "VALIDATION_ERROR");

    // A category's members, most opens first (the sub-category counts for its parent)
    const members = (await call("GET", `/api/v1/reports/category-usage/categories/${main.id}/members`, { token: admin })).body.data;
    assert.deepEqual(members.items.map((i) => [i.member.id, i.opens]), [[one.id, 6], [two.id, 2]]);
    await call("DELETE", `/api/v1/categories/${main.id}`, { token: admin });
  });

  test("error logs: super admin reads them (list, filters, summary, detail); admin can't", async () => {
    // Make one: a wrong password is logged (category auth)
    await call("POST", "/api/v1/auth/login", { body: { email: `nobody.${Date.now()}@example.com`, password: "wrong-password" } });
    expectError(await call("GET", "/api/v1/error-logs", { token: limited }), 400, "PERMISSION_DENIED");
    const list = await call("GET", "/api/v1/error-logs?source=dashboard_api&code=INVALID_CREDENTIALS&pageSize=5", { token: admin });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.ok(list.body.data.total >= 1);
    const item = list.body.data.items[0];
    assert.deepEqual([item.source, item.code, item.category], ["dashboard_api", "INVALID_CREDENTIALS", "auth"]);
    assert.equal(item.request.path, "/api/v1/auth/login");
    assert.equal(item.stack, undefined, "the list leaves the long fields out");
    const one = await call("GET", `/api/v1/error-logs/${item.id}`, { token: admin });
    assert.equal(one.body.data.id, item.id);
    assert.ok("stack" in one.body.data && "context" in one.body.data);
    expectError(await call("GET", "/api/v1/error-logs/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "ERROR_LOG_NOT_FOUND");
    const summary = await call("GET", "/api/v1/error-logs/summary", { token: admin });
    assert.ok(summary.body.data.last24Hours.total >= 1);
    assert.ok(Array.isArray(summary.body.data.topCodes));
    const sorted = await call("GET", "/api/v1/error-logs?sortBy=severity&sortDir=desc&pageSize=3", { token: admin });
    assert.equal(sorted.status, 200);
    expectError(await call("GET", "/api/v1/error-logs?severity=boom", { token: admin }), 400, "VALIDATION_ERROR");
  });

  test("last active and time on app: in the list, sortable", async () => {
    const m = await registerMember("activity");
    const one = (await call("GET", `/api/v1/members?pageSize=1&email=${encodeURIComponent(m.email)}`, { token: admin })).body.data.items[0];
    assert.equal(one.lastActiveAt, null, "never used the app");
    assert.equal(one.timeOnAppSeconds, 0);
    for (const sortBy of ["lastActive", "timeOnApp"]) {
      for (const sortDir of ["asc", "desc"]) {
        const res = await call("GET", `/api/v1/members?pageSize=100&sortBy=${sortBy}&sortDir=${sortDir}`, { token: admin });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const values = res.body.data.items.map((x) => (sortBy === "timeOnApp" ? x.timeOnAppSeconds : x.lastActiveAt)).filter((v) => v !== null);
        const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        assert.deepEqual(values, sortDir === "asc" ? sorted : sorted.reverse(), `${sortBy} ${sortDir}`);
      }
    }
  });

  test("separate filters for each field", async () => {
    const m = await registerMember("filterme");
    const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const q = (qs) => call("GET", `/api/v1/members?pageSize=100&${qs}`, { token: admin }).then((r) => r.body.data);
    const ids = (data) => data.items.map((x) => x.id);

    assert.ok(ids(await q(`email=${encodeURIComponent(m.email)}`)).includes(m.id));
    assert.ok(ids(await q(`phone=${encodeURIComponent(`${m.phone.slice(4, 8)} ${m.phone.slice(8)}`)}`)).includes(m.id));
    assert.ok(ids(await q(`name=member%20person&email=${encodeURIComponent(m.email)}`)).includes(m.id));
    assert.equal((await q(`email=${encodeURIComponent(m.email)}&name=nobody-has-this-name`)).total, 0);
    assert.ok(ids(await q(`email=${encodeURIComponent(m.email)}&dateFrom=${day(-1)}&dateTo=${day(1)}`)).includes(m.id));
    assert.equal((await q(`email=${encodeURIComponent(m.email)}&dateTo=2000-01-01`)).total, 0);
    expectError(await call("GET", "/api/v1/members?dateFrom=yesterday", { token: admin }), 400, "VALIDATION_ERROR");
  });

  test("membership period: dates on approval, card number, renewal continues after the end date", async () => {
    // Period is required on a new request
    expectError(
      await call("POST", "/api/v1/card-requests", {
        token: limited,
        body: { name: "No Period", email: `noperiod.${Date.now()}@example.com`, phone: `+974${uniquePhoneDigits()}`, cardType: "premium" },
      }),
      400,
      "MEMBERSHIP_PERIOD_REQUIRED",
    );

    const m = await registerMember("period", "1_month");
    const member = (await call("GET", `/api/v1/members/${m.id}`, { token: admin })).body.data;
    const today = member.membershipStart;
    assert.equal(member.membershipPeriod, "1_month");
    assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
    // Ends the day before the same date next month
    const [y, mo, d] = today.split("-").map(Number);
    const expectedEnd = (() => {
      const target = new Date(Date.UTC(y, mo, 1));
      const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      target.setUTCDate(Math.min(d, last));
      target.setUTCDate(target.getUTCDate() - 1);
      return target.toISOString().slice(0, 10);
    })();
    assert.equal(member.membershipEnd, expectedEnd);
    assert.ok(member.daysLeft >= 27 && member.daysLeft <= 30, String(member.daysLeft));

    // Card number: 12 digits, 90 + 9-digit member number + Luhn check digit (over all 12)
    assert.match(member.cardNumber, /^90\d{10}$/);
    const luhn = [...member.cardNumber].reverse().reduce((sum, ch, i) => {
      let n = Number(ch);
      if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
      return sum + n;
    }, 0);
    assert.equal(luhn % 10, 0, "card number check digit");

    // Renewing before it ends: the new period starts the day after the current end date
    const url = `/api/v1/members/${m.id}/renew`;
    expectError(await call("POST", url, { token: limited, body: { period: "3_months" } }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", url, { token: admin, body: { period: "" } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", url, { token: admin, body: { period: "2_weeks" } }), 400, "MEMBERSHIP_PERIOD_NOT_OFFERED");
    // Lifetime is no longer offered (inactive period)
    expectError(await call("POST", url, { token: admin, body: { period: "lifetime" } }), 400, "MEMBERSHIP_PERIOD_NOT_OFFERED");
    const renewed = await call("POST", url, { token: admin, body: { period: "3_months" } });
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    const nextDay = new Date(Date.parse(`${expectedEnd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    assert.equal(renewed.body.data.membershipStart, nextDay);
    assert.equal(renewed.body.data.membershipPeriod, "3_months");
    assert.ok(renewed.body.data.membershipEnd > nextDay);
    assert.equal(renewed.body.data.cardNumber, member.cardNumber, "card number stays");

    // 6 months (a period from the periods table) runs six months on from there
    const six = await call("POST", url, { token: admin, body: { period: "6_months" } });
    assert.equal(six.status, 200, JSON.stringify(six.body));
    assert.equal(six.body.data.membershipPeriod, "6_months");
    const sixStart = new Date(Date.parse(`${six.body.data.membershipStart}T00:00:00Z`));
    const sixEnd = new Date(Date.parse(`${six.body.data.membershipEnd}T00:00:00Z`));
    const monthsApart = (sixEnd.getUTCFullYear() - sixStart.getUTCFullYear()) * 12 + sixEnd.getUTCMonth() - sixStart.getUTCMonth();
    assert.ok(monthsApart === 5 || monthsApart === 6, `${six.body.data.membershipStart} .. ${six.body.data.membershipEnd}`);
  });

  test("members sort by any column", async () => {
    const list = async (qs) => (await call("GET", `/api/v1/members?pageSize=100&${qs}`, { token: admin })).body.data.items;
    const isSorted = (values, dir) => values.every((v, i) => i === 0 || (dir === "asc" ? values[i - 1] <= v : values[i - 1] >= v));
    assert.ok(isSorted((await list("")).map((x) => x.createdAt), "asc"), "default: joined, oldest first");
    for (const column of ["name", "cardNumber", "cardType", "membershipEnd", "status", "source", "createdAt"]) {
      const asc = await list(`sortBy=${column}&sortDir=asc`);
      const desc = await list(`sortBy=${column}&sortDir=desc`);
      assert.equal(asc.length, desc.length, column);
      if (column !== "name") {
        // NULLS LAST in both directions, so compare only rows that have a value
        const withValue = (rows) => rows.filter((r) => ({ cardNumber: r.cardNumber, membershipEnd: r.membershipEnd })[column] !== null);
        if (column === "cardNumber") assert.ok(isSorted(withValue(asc).map((r) => r.cardNumber), "asc"), "card number asc");
        if (column === "membershipEnd") assert.ok(isSorted(withValue(asc).filter((r) => r.membershipEnd).map((r) => r.membershipEnd), "asc"), "end asc");
      }
    }
    expectError(await call("GET", "/api/v1/members?sortBy=password_hash", { token: admin }), 400, "VALIDATION_ERROR");
  });

  test("the membership job can be run by the super admin", async () => {
    expectError(await call("POST", "/api/v1/jobs/membership", { token: limited }), 400, "PERMISSION_DENIED");
    const res = await call("POST", "/api/v1/jobs/membership", { token: admin });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(typeof res.body.data.expired, "number");
    assert.equal(typeof res.body.data.movedToFree, "number");
    assert.deepEqual(Object.keys(res.body.data.reminders).sort(), ["alreadyHandled", "failed", "sent"]);
    assert.equal(typeof res.body.data.emailNotConfigured, "boolean");
    assert.equal(typeof res.body.data.endedOffers, "number");
  });

  test("an offer whose end date has passed becomes inactive by itself", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Ending ${stamp}`, nameAr: `ينتهي ${stamp}` } })).body.data;
    const partner = await livePartner({ nameEn: `Ending ${stamp}`, nameAr: `ينتهي ${stamp}`, categoryId: category.id });
    const body = { partnerId: partner.id, titleEn: `Ends ${stamp}`, titleAr: `ينتهي ${stamp}` };
    const ending = (await call("POST", "/api/v1/offers", { token: admin, body: { ...body, validTo: "2099-01-01" } })).body.data;
    const lastDay = (await call("POST", "/api/v1/offers", { token: admin, body: { ...body, validTo: "2099-01-01" } })).body.data;
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    // Its last day was yesterday (server date); the other one ends today, so it's still on
    await pool.query(`UPDATE offers SET valid_to = CURRENT_DATE - 1 WHERE id = $1`, [ending.id]);
    await pool.query(`UPDATE offers SET valid_to = CURRENT_DATE WHERE id = $1`, [lastDay.id]);
    const run = await call("POST", "/api/v1/jobs/membership", { token: admin });
    assert.ok(run.body.data.endedOffers >= 1, JSON.stringify(run.body.data));
    const rows = await pool.query(`SELECT id, status, updated_by FROM offers WHERE id = ANY($1::uuid[]) ORDER BY valid_to`, [[ending.id, lastDay.id]]);
    await pool.end();
    assert.deepEqual(rows.rows.map((r) => [r.id, r.status]), [[ending.id, "inactive"], [lastDay.id, "active"]]);
    assert.equal(rows.rows[0].updated_by, null, "ended by the system");
    const inactive = (await call("GET", `/api/v1/offers?status=inactive&categoryId=${category.id}`, { token: admin })).body.data;
    assert.deepEqual(inactive.items.map((o) => [o.id, o.isExpired]), [[ending.id, true]]);
    await call("DELETE", `/api/v1/categories/${category.id}`, { token: admin });
  });

  test("a paid membership that ends goes back to the Free card, still active", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const m = await registerMember("ended", "1_month");
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    // The month is over: it ended yesterday
    await pool.query(
      `UPDATE members SET membership_start = CURRENT_DATE - 31, membership_end = CURRENT_DATE - 1 WHERE id = $1`,
      [m.id],
    );
    const before = (await call("GET", `/api/v1/members/${m.id}`, { token: admin })).body.data;
    const run = await call("POST", "/api/v1/jobs/membership", { token: admin });
    assert.ok(run.body.data.movedToFree >= 1, JSON.stringify(run.body.data));
    const after = (await call("GET", `/api/v1/members/${m.id}`, { token: admin })).body.data;
    assert.deepEqual(
      [after.status, after.cardType, after.membershipPeriod, after.membershipEnd, after.cardNumber],
      ["active", "free", "none", null, before.cardNumber],
    );
    const history = await pool.query(`SELECT source, card_type FROM membership_periods WHERE member_id = $1 ORDER BY created_at DESC LIMIT 1`, [m.id]);
    assert.deepEqual(history.rows[0], { source: "ended_to_free", card_type: "free" });
    const note = await pool.query(`SELECT title_en FROM notifications WHERE member_id = $1 ORDER BY created_at DESC LIMIT 1`, [m.id]);
    await pool.end();
    assert.match(note.rows[0]?.title_en ?? "", /membership has ended/);
  });

  test("resend temporary password: super admin only, approved requests, new password each time", async () => {
    const m = await registerMember("resend");
    const url = `/api/v1/card-requests/${m.requestId}/resend-password`;
    assert.equal((await call("GET", `/api/v1/card-requests/${m.requestId}`, { token: admin })).body.data.canResendPassword, true);

    expectError(await call("POST", url, { token: limited }), 400, "PERMISSION_DENIED");
    const first = await call("POST", url, { token: admin });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.match(first.body.data.temporaryPassword, /^[A-Za-z2-9]{12}$/);
    assert.equal(first.body.data.member.email, m.email);
    const delivery = first.body.data.emailDelivery;
    assert.ok(delivery.sent === true || ["not_configured", "failed"].includes(delivery.error), JSON.stringify(delivery));
    const second = await call("POST", url, { token: admin });
    assert.notEqual(second.body.data.temporaryPassword, first.body.data.temporaryPassword);

    // Not for pending / rejected requests, or deactivated members
    const pending = await call("POST", "/api/v1/card-requests", {
      token: limited,
      body: { name: "Not Yet", email: `notyet.${Date.now()}@example.com`, phone: `+974${uniquePhoneDigits()}`, cardType: "free", membershipPeriod: "1_month" },
    });
    assert.equal(pending.body.data.canResendPassword, false);
    expectError(await call("POST", `/api/v1/card-requests/${pending.body.data.id}/resend-password`, { token: admin }), 400, "CARD_REQUEST_NOT_APPROVED");
    await call("PATCH", `/api/v1/members/${m.id}`, { token: admin, body: { status: "deactivated" } });
    assert.equal((await call("GET", `/api/v1/card-requests/${m.requestId}`, { token: admin })).body.data.canResendPassword, false);
    expectError(await call("POST", url, { token: admin }), 400, "MEMBER_DEACTIVATED");
  });
});

describe("notifications (admin messages)", () => {
  const message = { titleEn: "Hello", titleAr: "مرحبا", bodyEn: "A message for you", bodyAr: "رسالة لك" };

  async function approvedMember(label) {
    const email = `${label}.${Date.now()}@example.com`;
    const req = await call("POST", "/api/v1/card-requests", {
      token: limited,
      body: { name: "Notify Person", email, phone: `+974${uniquePhoneDigits()}`, cardType: "vip", membershipPeriod: "1_month" },
    });
    const approved = await call("PATCH", `/api/v1/card-requests/${req.body.data.id}`, { token: admin, body: { status: "approved" } });
    return approved.body.data.member;
  }

  test("audience size, validation and rules", async () => {
    const member = await approvedMember("aud");
    const size = async (qs) => call("GET", `/api/v1/notifications/audience?${qs}`, { token: admin });
    const one = await size(`audience=member&memberId=${member.id}`);
    assert.equal(one.status, 200, JSON.stringify(one.body));
    assert.equal(one.body.data.recipients, 1);
    assert.equal(typeof one.body.data.pushConfigured, "boolean");
    const all = (await size("audience=all")).body.data.recipients;
    const vip = (await size("audience=card_type&cardType=vip")).body.data.recipients;
    assert.ok(all >= vip && vip >= 1);
    expectError(await size("audience=card_type"), 400, "VALIDATION_ERROR");
    expectError(await size("audience=card_type&cardType=gold"), 400, "CARD_TYPE_NOT_FOUND");
    expectError(await size("audience=member&memberId=00000000-0000-0000-0000-000000000000"), 400, "MEMBER_NOT_FOUND");

    const send = (body) => call("POST", "/api/v1/notifications", { token: admin, body });
    expectError(await send({ ...message, titleEn: "x".repeat(101), audience: "all" }), 400, "VALIDATION_ERROR");
    expectError(await send({ ...message, bodyAr: "", audience: "all" }), 400, "VALIDATION_ERROR");
    expectError(await send({ ...message, audience: "member" }), 400, "VALIDATION_ERROR");

    // Suspended members don't receive notifications
    await call("PATCH", `/api/v1/members/${member.id}`, { token: admin, body: { status: "suspended" } });
    expectError(await size(`audience=member&memberId=${member.id}`), 400, "MEMBER_CANNOT_RECEIVE");
    await call("PATCH", `/api/v1/members/${member.id}`, { token: admin, body: { status: "active" } });
  });

  test("sending saves to the inbox and records delivery", async () => {
    const member = await approvedMember("send");
    const sent = await call("POST", "/api/v1/notifications", { token: admin, body: { ...message, audience: "member", memberId: member.id } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(sent.body.data.recipients, 1);
    assert.equal(sent.body.data.audience.type, "member");
    assert.equal(sent.body.data.audience.member.id, member.id);
    assert.ok(sent.body.data.sentBy?.name);

    // Delivery runs in the background: wait for it to finish (this member has no device yet)
    let broadcast;
    for (let i = 0; i < 40; i++) {
      const list = (await call("GET", "/api/v1/notifications?pageSize=20", { token: admin })).body.data;
      broadcast = list.items.find((b) => b.id === sent.body.data.id);
      if (broadcast?.status === "done") break;
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.equal(broadcast.status, "done");
    assert.deepEqual(broadcast.delivery, { pushed: 0, failed: 0, noDevice: 1 });

    // One message on its own (the dashboard's detail page)
    const one = await call("GET", `/api/v1/notifications/${sent.body.data.id}`, { token: admin });
    assert.equal(one.status, 200, JSON.stringify(one.body));
    assert.equal(one.body.data.bodyAr, message.bodyAr);
    assert.equal(one.body.data.status, "done");
    expectError(await call("GET", "/api/v1/notifications/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "NOTIFICATION_NOT_FOUND");
    expectError(await call("GET", "/api/v1/notifications/nope", { token: admin }), 400, "NOTIFICATION_NOT_FOUND");
  });
});

describe("periods", () => {
  test("super admin adds, edits and deactivates periods (never deleted); admins can list", async () => {
    const list = await call("GET", "/api/v1/periods", { token: limited });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const keys = list.body.data.map((p) => p.key);
    for (const key of ["1_month", "3_months", "6_months", "1_year", "lifetime", "none"]) assert.ok(keys.includes(key), key);
    const none = list.body.data.find((p) => p.key === "none");
    assert.deepEqual([none.isSystem, none.months], [true, null]);
    assert.equal(list.body.data.find((p) => p.key === "lifetime").isActive, false);
    assert.equal((await call("GET", "/api/v1/periods", { token: admin, lang: "ar" })).body.data.find((p) => p.key === "1_year").name, "سنة واحدة");

    expectError(await call("POST", "/api/v1/periods", { token: limited, body: { nameEn: "2 years", nameAr: "سنتان", months: 24 } }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", "/api/v1/periods", { token: admin, body: { nameEn: "Too long", nameAr: "طويل", months: 500 } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/periods", { token: admin, body: { nameEn: "Year", nameAr: "سنة", months: 12 } }), 400, "PERIOD_ALREADY_EXISTS");

    // A test-only length (never used by the seed): up to 120 months
    const months = 100 + (Date.now() % 20);
    const existing = list.body.data.find((p) => p.months === months);
    const created = existing
      ? { status: 201, body: { data: existing } }
      : await call("POST", "/api/v1/periods", { token: admin, body: { nameEn: `${months} months`, nameAr: `${months} شهر`, months } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const period = created.body.data;
    assert.equal(period.key, `${months}_months`);

    const edited = await call("PATCH", `/api/v1/periods/${period.key}`, { token: admin, body: { nameEn: `${months} mo`, isActive: true } });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.data.name, `${months} mo`);
    expectError(await call("PATCH", "/api/v1/periods/none", { token: admin, body: { nameEn: "Nope" } }), 400, "PERIOD_IS_SYSTEM");
    expectError(await call("PATCH", "/api/v1/periods/no-such", { token: admin, body: { nameEn: "Nope" } }), 400, "PERIOD_NOT_FOUND");

    // "Delete" = inactive: still listed, can't be offered on a card type
    const removed = await call("DELETE", `/api/v1/periods/${period.key}`, { token: admin });
    assert.equal(removed.body.data.isActive, false);
    assert.ok((await call("GET", "/api/v1/periods", { token: admin })).body.data.some((p) => p.key === period.key));
    expectError(
      await call("POST", "/api/v1/card-types", { token: admin, body: { nameEn: `P ${Date.now()}`, nameAr: "خ", prices: [{ periodKey: period.key, price: 1 }] } }),
      400,
      "PERIOD_NOT_FOUND",
    );
  });
});

describe("card types", () => {
  test("super admin adds, edits and deactivates (never deletes); admin can only list", async () => {
    const list = await call("GET", "/api/v1/card-types", { token: limited });
    assert.equal(list.status, 200);
    assert.ok(["free", "premium", "vip"].every((key) => list.body.data.some((ct) => ct.key === key)));

    const nameEn = `Gold ${Date.now()}`;
    expectError(await call("POST", "/api/v1/card-types", { token: limited, body: { nameEn, nameAr: "ذهبية" } }), 400, "PERMISSION_DENIED");
    const created = await call("POST", "/api/v1/card-types", { token: admin, body: { nameEn, nameAr: "ذهبية", prices: [{ periodKey: "1_month", price: 149 }] } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const type = created.body.data;
    assert.match(type.key, /^gold-\d+$/);
    expectError(await call("POST", "/api/v1/card-types", { token: admin, body: { key: type.key, nameEn: "Dup", nameAr: "مكرر", isFree: true } }), 400, "CARD_TYPE_ALREADY_EXISTS");

    const ar = await call("GET", "/api/v1/card-types", { token: admin, lang: "ar" });
    assert.equal(ar.body.data.find((ct) => ct.id === type.id).name, "ذهبية");

    // Deactivated types disappear from the default list and can't be requested
    const edited = await call("PATCH", `/api/v1/card-types/${type.id}`, { token: admin, body: { prices: [{ periodKey: "1_month", price: 159 }], isActive: false } });
    assert.equal(edited.body.data.prices[0].price, 159);
    assert.equal(edited.body.data.isActive, false);
    assert.ok(!(await call("GET", "/api/v1/card-types", { token: admin })).body.data.some((ct) => ct.id === type.id));
    assert.ok((await call("GET", "/api/v1/card-types?includeInactive=true", { token: admin })).body.data.some((ct) => ct.id === type.id));
    expectError(
      await call("POST", "/api/v1/card-requests", { token: admin, body: { name: "X Y", email: `ct.${Date.now()}@example.com`, phone: `+974${uniquePhoneDigits()}`, cardType: type.key, membershipPeriod: "1_month" } }),
      400,
      "CARD_TYPE_NOT_FOUND",
    );

    // "Delete" only deactivates: the card type is still there
    await call("PATCH", `/api/v1/card-types/${type.id}`, { token: admin, body: { isActive: true } });
    const deleted = await call("DELETE", `/api/v1/card-types/${type.id}`, { token: admin });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.equal(deleted.body.data.isActive, false);
    assert.ok((await call("GET", "/api/v1/card-types?includeInactive=true", { token: admin })).body.data.some((ct) => ct.id === type.id));
    expectError(await call("DELETE", "/api/v1/card-types/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "CARD_TYPE_NOT_FOUND");
  });

  test("plan details: tagline, icon, colour, prices per period with discounts, one Popular", async () => {
    const body = { nameEn: `Plan ${Date.now()}`, nameAr: "خطة", taglineEn: "Great value", taglineAr: "قيمة رائعة", icon: "💎", cardColor: "#6F4FB0", isPopular: true };
    expectError(await call("POST", "/api/v1/card-types", { token: admin, body }), 400, "PRICE_REQUIRED");
    expectError(await call("POST", "/api/v1/card-types", { token: admin, body: { ...body, prices: [{ periodKey: "lifetime", price: 5 }] } }), 400, "PERIOD_NOT_FOUND");
    expectError(await call("POST", "/api/v1/card-types", { token: admin, body: { ...body, prices: [{ periodKey: "1_month", price: 5, discountPercent: 120 }] } }), 400, "VALIDATION_ERROR");
    const created = await call("POST", "/api/v1/card-types", {
      token: admin,
      body: {
        ...body,
        prices: [
          { periodKey: "1_year", price: 1200, discountPercent: 10 },
          { periodKey: "1_month", price: 100 },
        ],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const plan = created.body.data;
    assert.deepEqual(
      { isFree: plan.isFree, fromPrice: plan.fromPrice, icon: plan.icon, cardColor: plan.cardColor, isPopular: plan.isPopular, tagline: plan.tagline },
      { isFree: false, fromPrice: 100, icon: "💎", cardColor: "#6F4FB0", isPopular: true, tagline: "Great value" },
    );
    // In the periods' order, with the discounted price worked out
    assert.deepEqual(
      plan.prices.map((p) => [p.periodKey, p.months, p.price, p.discountPercent, p.finalPrice]),
      [
        ["1_month", 1, 100, 0, 100],
        ["1_year", 12, 1200, 10, 1080],
      ],
    );
    expectError(await call("PATCH", `/api/v1/card-types/${plan.id}`, { token: admin, body: { cardColor: "purple" } }), 400, "VALIDATION_ERROR");
    // The list is the whole offer: 1 month left out is no longer offered, and can't be requested
    const only = await call("PATCH", `/api/v1/card-types/${plan.id}`, { token: admin, body: { prices: [{ periodKey: "1_year", price: 1200, discountPercent: 12.5 }] } });
    assert.deepEqual(only.body.data.prices.map((p) => [p.periodKey, p.finalPrice]), [["1_year", 1050]]);
    expectError(
      await call("POST", "/api/v1/card-requests", {
        token: admin,
        body: { name: "Period Check", email: `pc.${Date.now()}@example.com`, phone: `+974${uniquePhoneDigits()}`, cardType: plan.key, membershipPeriod: "1_month" },
      }),
      400,
      "MEMBERSHIP_PERIOD_NOT_OFFERED",
    );
    // Free: no period, no prices
    const free = await call("PATCH", `/api/v1/card-types/${plan.id}`, { token: admin, body: { isFree: true } });
    assert.deepEqual([free.body.data.isFree, free.body.data.prices], [true, []]);
    const paid = await call("PATCH", `/api/v1/card-types/${plan.id}`, { token: admin, body: { isFree: false, prices: [{ periodKey: "1_month", price: 100 }] } });
    assert.deepEqual(paid.body.data.prices.map((p) => p.periodKey), ["1_month"]);
    expectError(await call("PATCH", `/api/v1/card-types/${plan.id}`, { token: admin, body: { prices: [] } }), 400, "PRICE_REQUIRED");

    // Only one plan is Popular
    const types = (await call("GET", "/api/v1/card-types", { token: admin })).body.data;
    assert.deepEqual(types.filter((ct) => ct.isPopular).map((ct) => ct.id), [plan.id]);

    // The plans page: active plans with live counts, saving and benefits
    const plans = await call("GET", "/api/v1/subscription-plans", { token: limited });
    assert.equal(plans.status, 200, JSON.stringify(plans.body));
    assert.ok(!plans.body.data.some((p) => p.isFree), "the Free card isn't a plan");
    const shown = plans.body.data.find((p) => p.id === plan.id);
    assert.deepEqual(shown.prices.map((p) => p.periodKey), ["1_month"]);
    assert.equal(typeof shown.activeCards, "number");
    assert.equal(typeof shown.expiredCards, "number");
    assert.deepEqual(shown.benefits, []);
    const arPlans = await call("GET", "/api/v1/subscription-plans", { token: admin, lang: "ar" });
    assert.equal(arPlans.body.data.find((p) => p.id === plan.id).tagline, "قيمة رائعة");

    await call("DELETE", `/api/v1/card-types/${plan.id}`, { token: admin });
    assert.ok(!(await call("GET", "/api/v1/subscription-plans", { token: admin })).body.data.some((p) => p.id === plan.id), "inactive plans aren't shown");
    // Give Premium its Popular badge back
    const premium = types.find((ct) => ct.key === "premium");
    if (premium) await call("PATCH", `/api/v1/card-types/${premium.id}`, { token: admin, body: { isPopular: true } });
  });

  test("benefits: super admin adds, edits and deactivates (never deletes)", async () => {
    const premium = (await call("GET", "/api/v1/card-types", { token: admin })).body.data.find((ct) => ct.key === "premium");
    const url = `/api/v1/card-types/${premium.id}/benefits`;
    const body = { icon: "🍽️", titleEn: `Dining ${Date.now()}`, titleAr: "المطاعم", detailEn: "All partner restaurants", detailAr: "جميع المطاعم الشريكة" };
    expectError(await call("POST", url, { token: limited, body }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", url, { token: admin, body: { ...body, titleEn: "" } }), 400, "VALIDATION_ERROR");
    const added = await call("POST", url, { token: admin, body });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const benefit = added.body.data;
    assert.equal(benefit.title, body.titleEn);
    assert.equal(benefit.isActive, true);

    const plansOf = async (token) => (await call("GET", "/api/v1/subscription-plans", { token })).body.data.find((p) => p.key === "premium").benefits;
    assert.ok((await plansOf(limited)).some((b) => b.id === benefit.id));

    const edited = await call("PATCH", `/api/v1/card-type-benefits/${benefit.id}`, { token: admin, body: { detailEn: "200+ restaurants" } });
    assert.equal(edited.body.data.detail, "200+ restaurants");
    expectError(await call("PATCH", `/api/v1/card-type-benefits/${benefit.id}`, { token: limited, body: { isActive: false } }), 400, "PERMISSION_DENIED");

    // Deactivated: hidden from other admins, still listed (inactive) for the super admin
    await call("PATCH", `/api/v1/card-type-benefits/${benefit.id}`, { token: admin, body: { isActive: false } });
    assert.ok(!(await plansOf(limited)).some((b) => b.id === benefit.id));
    assert.equal((await plansOf(admin)).find((b) => b.id === benefit.id).isActive, false);
    expectError(await call("PATCH", "/api/v1/card-type-benefits/00000000-0000-0000-0000-000000000000", { token: admin, body: { isActive: true } }), 400, "BENEFIT_NOT_FOUND");
  });
});

describe("partners, offers, pictures and category icons", () => {
  const upload = async (token, fields, file) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    if (file) form.set("file", file);
    const res = await fetch(`${API_URL}/api/v1/attachments`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const picture = async (width = 1200, height = 800) => {
    const { default: sharp } = await import("sharp");
    const png = await sharp({ create: { width, height, channels: 3, background: { r: 150, g: 70, b: 60 } } }).png().toBuffer();
    return new File([png], "picture.png", { type: "image/png" });
  };

  test("main categories get an icon from their name (or a picked one); sub-categories don't", async () => {
    const icons = (await call("GET", "/api/v1/categories/icons", { token: admin })).body.data;
    assert.ok(icons.icons.some((i) => i.key === "dining" && i.svg.startsWith("<svg")));
    const stamp = Date.now();
    const food = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Food & Beverages ${stamp}`, nameAr: `طعام ${stamp}` } })).body.data;
    assert.equal(food.iconKey, "dining");
    assert.equal(food.iconAuto, true);
    assert.ok(food.iconSvg.includes("<path"));
    // Renamed while automatic: the icon follows the name
    let edited = (await call("PATCH", `/api/v1/categories/${food.id}`, { token: admin, body: { nameEn: `Retail & Services ${stamp}` } })).body.data;
    assert.equal(edited.iconKey, "shopping");
    // Picked: stays when renamed; null = automatic again
    edited = (await call("PATCH", `/api/v1/categories/${food.id}`, { token: admin, body: { iconKey: "gifts" } })).body.data;
    assert.deepEqual([edited.iconKey, edited.iconAuto], ["gifts", false]);
    edited = (await call("PATCH", `/api/v1/categories/${food.id}`, { token: admin, body: { nameEn: `Tours ${stamp}` } })).body.data;
    assert.equal(edited.iconKey, "gifts");
    edited = (await call("PATCH", `/api/v1/categories/${food.id}`, { token: admin, body: { iconKey: null } })).body.data;
    assert.deepEqual([edited.iconKey, edited.iconAuto], ["tours", true]);
    expectError(await call("PATCH", `/api/v1/categories/${food.id}`, { token: admin, body: { iconKey: "nope" } }), 400, "CATEGORY_ICON_INVALID");
    const sub = (await call("POST", "/api/v1/categories", { token: admin, body: { parentId: food.id, nameEn: `Cafes ${stamp}`, nameAr: `مقاهي ${stamp}` } })).body.data;
    assert.equal(sub.iconKey, null);
    await call("DELETE", `/api/v1/categories/${food.id}`, { token: admin });
  });

  test("partners and offers: add, edit, list, deactivate (never deleted); price and date rules", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Dining ${stamp}`, nameAr: `مطاعم ${stamp}` } })).body.data;
    const created = await call("POST", "/api/v1/partners", {
      token: admin,
      body: { nameEn: `Sushiminto ${stamp}`, nameAr: `سوشيمينتو ${stamp}`, phone: "+974 4444 0000", categoryId: category.id },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const partner = created.body.data;
    // New partners start inactive; active only with an active branch
    assert.deepEqual([partner.branches, partner.isActive, partner.offerCount, partner.category.id], [[], false, 0, category.id]);
    expectError(await call("PATCH", `/api/v1/partners/${partner.id}`, { token: admin, body: { isActive: true } }), 400, "PARTNER_NEEDS_BRANCH");
    expectError(
      await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Active ${stamp}`, nameAr: `نشط ${stamp}`, categoryId: category.id, isActive: true } }),
      400,
      "PARTNER_NEEDS_BRANCH",
    );
    const hours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots: [{ opens: "09:00", closes: "22:00" }] }));
    // A new branch is active at once, and with it the partner (members see them once there's an offer)
    const only = (await call("POST", `/api/v1/partners/${partner.id}/branches`, { token: admin, body: { nameEn: "Only", nameAr: "الوحيد", openingHours: hours } })).body.data;
    assert.deepEqual([only.isActive, only.inactiveReason, only.hasOffer, only.partnerActivated], [true, null, false, true]);
    let state = (await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data;
    assert.deepEqual([state.isActive, state.inactiveReason], [true, null]);
    // An offer doesn't change the status; it only tells the admin the branch is in the app
    const starter = (await call("POST", "/api/v1/offers", { token: admin, body: { partnerId: partner.id, titleEn: `Starter ${stamp}`, titleAr: `بداية ${stamp}` } })).body.data;
    assert.equal((await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.branches[0].hasOffer, true);
    const second = (await call("POST", `/api/v1/partners/${partner.id}/branches`, { token: admin, body: { nameEn: "Second", nameAr: "الثاني", openingHours: hours } })).body.data;
    assert.deepEqual([second.isActive, second.partnerActivated], [true, false]);
    await call("DELETE", `/api/v1/partners/${partner.id}/branches/${second.id}`, { token: admin });
    assert.equal((await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.branches[1].inactiveReason, "manual", "closed by an admin");
    // Without an offer the branch stays active (it just isn't in the app); reopening needs no offer
    await call("DELETE", `/api/v1/offers/${starter.id}`, { token: admin });
    state = (await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data;
    assert.deepEqual([state.isActive, state.branches.map((b) => [b.isActive, b.hasOffer])], [true, [[true, false], [false, false]]]);
    assert.equal((await call("PATCH", `/api/v1/partners/${partner.id}/branches/${second.id}`, { token: admin, body: { isActive: true } })).body.data.isActive, true);
    await call("DELETE", `/api/v1/partners/${partner.id}/branches/${second.id}`, { token: admin });
    await call("PATCH", `/api/v1/offers/${starter.id}`, { token: admin, body: { isActive: true } });
    // Its last active branch can't be switched off while it's active
    expectError(await call("DELETE", `/api/v1/partners/${partner.id}/branches/${only.id}`, { token: admin }), 400, "LAST_ACTIVE_BRANCH");
    expectError(await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: "No category", nameAr: "x" } }), 400, "VALIDATION_ERROR");
    expectError(await call("GET", "/api/v1/partners", { token: limited }), 400, "PERMISSION_DENIED");

    const base = { partnerId: partner.id, titleEn: `Buy 1 get 1 ${stamp}`, titleAr: `اشترِ 1 ${stamp}` };
    const offer = (await call("POST", "/api/v1/offers", { token: admin, body: { ...base, originalPrice: 199, offerPrice: 60, validTo: "2099-12-31" } })).body.data;
    assert.deepEqual([offer.savings, offer.currency, offer.isLive, offer.likes], [139, "QAR", true, 0]);
    assert.deepEqual(offer.categories.map((c) => c.path), [[`Dining ${stamp}`]], "the branch's category (the partner's)");
    // Terms are points: empty ones dropped, in order; at most 20
    assert.deepEqual(offer.termsEn, []);
    const withTerms = (await call("PATCH", `/api/v1/offers/${offer.id}`, { token: admin, body: { termsEn: ["Dine-in only", " ", "Not on holidays"], termsAr: ["داخل المطعم فقط"] } }))
      .body.data;
    assert.deepEqual([withTerms.termsEn, withTerms.termsAr], [["Dine-in only", "Not on holidays"], ["داخل المطعم فقط"]]);
    expectError(await call("PATCH", `/api/v1/offers/${offer.id}`, { token: admin, body: { termsEn: Array.from({ length: 21 }, (_, i) => `Point ${i}`) } }), 400, "VALIDATION_ERROR");
    expectError(await call("PATCH", `/api/v1/offers/${offer.id}`, { token: admin, body: { termsEn: ["x".repeat(301)] } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/offers", { token: admin, body: { ...base, originalPrice: 10, offerPrice: 20 } }), 400, "OFFER_PRICE_ABOVE_ORIGINAL");
    expectError(await call("POST", "/api/v1/offers", { token: admin, body: { ...base, originalPrice: 10 } }), 400, "OFFER_PRICES_BOTH");
    expectError(
      await call("POST", "/api/v1/offers", { token: admin, body: { ...base, validFrom: "2026-10-10", validTo: "2026-10-01" } }),
      400,
      "OFFER_DATES_INVALID",
    );
    expectError(await call("POST", "/api/v1/offers", { token: limited, body: base }), 400, "PERMISSION_DENIED");
    // No prices is fine ("20% off the bill")
    const noPrice = (await call("POST", "/api/v1/offers", { token: admin, body: { ...base, validTo: "2099-01-01" } })).body.data;
    assert.deepEqual([noPrice.savings, noPrice.isLive], [null, true]);
    // An ended offer can't be active: added inactive only, and activating it needs a new end date
    expectError(await call("POST", "/api/v1/offers", { token: admin, body: { ...base, validTo: "2020-01-01" } }), 400, "OFFER_ENDED");
    const past = (await call("POST", "/api/v1/offers", { token: admin, body: { ...base, validTo: "2020-01-01", isActive: false } })).body.data;
    assert.deepEqual([past.isActive, past.isExpired, past.isLive], [false, true, false]);
    expectError(await call("PATCH", `/api/v1/offers/${past.id}`, { token: admin, body: { isActive: true } }), 400, "OFFER_ENDED");
    assert.equal((await call("PATCH", `/api/v1/offers/${past.id}`, { token: admin, body: { isActive: true, validTo: "2099-01-01" } })).body.data.isLive, true);
    await call("DELETE", `/api/v1/offers/${past.id}`, { token: admin });

    // List by category (with everything under it), search, and tabs
    let list = (await call("GET", `/api/v1/offers?categoryId=${category.id}`, { token: admin })).body.data;
    assert.equal(list.total, 3, "with the starter offer");
    list = (await call("GET", `/api/v1/offers?search=${encodeURIComponent(`Sushiminto ${stamp}`)}`, { token: admin })).body.data;
    assert.equal(list.total, 3, "search finds offers by partner too");
    const edited = (await call("PATCH", `/api/v1/offers/${offer.id}`, { token: admin, body: { offerPrice: 99 } })).body.data;
    assert.equal(edited.savings, 100);
    expectError(await call("PATCH", `/api/v1/offers/${offer.id}`, { token: admin, body: { offerPrice: 500 } }), 400, "OFFER_PRICE_ABOVE_ORIGINAL");
    await call("DELETE", `/api/v1/offers/${noPrice.id}`, { token: admin });
    const inactive = (await call("GET", `/api/v1/offers?status=inactive&categoryId=${category.id}`, { token: admin })).body.data;
    assert.deepEqual(inactive.items.map((o) => o.id).sort(), [noPrice.id, past.id].sort());
    assert.equal((await call("GET", "/api/v1/partners?name=" + encodeURIComponent(`Sushiminto ${stamp}`), { token: admin })).body.data.items[0].offerCount, 2);

    // A deactivated partner: kept, its offers not live, and it can't get new offers
    await call("DELETE", `/api/v1/partners/${partner.id}`, { token: admin });
    const partners = (await call("GET", "/api/v1/partners?status=inactive&name=" + encodeURIComponent(`Sushiminto ${stamp}`), { token: admin })).body.data;
    assert.equal(partners.items[0].isActive, false);
    const now = (await call("GET", `/api/v1/offers?categoryId=${category.id}`, { token: admin })).body.data.items[0];
    assert.equal(now.isLive, false);
    expectError(await call("POST", "/api/v1/offers", { token: admin, body: base }), 400, "PARTNER_INACTIVE");
    await call("DELETE", `/api/v1/categories/${category.id}`, { token: admin });
  });

  test("branches with map pins; offers at all branches (default) or only chosen ones", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Cafes ${stamp}`, nameAr: `مقاهي ${stamp}` } })).body.data;
    const specialty = (await call("POST", "/api/v1/categories", { token: admin, body: { parentId: category.id, nameEn: `Specialty ${stamp}`, nameAr: `مختصة ${stamp}` } })).body.data;
    const partner = (await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Qamaria ${stamp}`, nameAr: `قمرية ${stamp}`, email: "Hello@Qamaria.qa", categoryId: category.id } })).body.data;
    assert.equal(partner.email, "hello@qamaria.qa");
    expectError(await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: "x", nameAr: "x", email: "not-an-email", categoryId: category.id } }), 400, "VALIDATION_ERROR");
    const other = (await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Other ${stamp}`, nameAr: `آخر ${stamp}`, categoryId: category.id } })).body.data;
    // Opening hours are required for a new branch
    const week = (slotsFor) => [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots: slotsFor(day) }));
    const everyDay = week(() => [{ opens: "09:00", closes: "22:00" }]);
    const branch = (body, id = partner.id) => call("POST", `/api/v1/partners/${id}/branches`, { token: admin, body: { openingHours: everyDay, ...body } });
    const pearl = (await branch({ nameEn: "The Pearl", nameAr: "اللؤلؤة", addressEn: "Porto Arabia, Tower 12", latitude: 25.3705123, longitude: 51.5512, email: "pearl@qamaria.qa" })).body.data;
    await call("PATCH", `/api/v1/partners/${partner.id}`, { token: admin, body: { isActive: true } });
    assert.equal(pearl.email, "pearl@qamaria.qa");
    assert.equal(pearl.category.id, category.id, "a branch starts in the partner's category");
    expectError(await branch({ nameEn: "No hours", nameAr: "بدون", openingHours: undefined }), 400, "VALIDATION_ERROR");
    expectError(await branch({ nameEn: "No hours", nameAr: "بدون", openingHours: null }), 400, "VALIDATION_ERROR");
    // Its own logo (optional): without one it's null and the app shows the partner's
    assert.equal(pearl.logo, null);
    const logo = await upload(admin, { ownerType: "branch", ownerId: pearl.id, purpose: "logo" }, await picture(400, 400));
    assert.equal(logo.status, 201, JSON.stringify(logo.body));
    const shownBranch = (await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.branches.find((b) => b.id === pearl.id);
    assert.equal(shownBranch.logo.id, logo.body.data.id);
    expectError(await upload(admin, { ownerType: "branch", ownerId: pearl.id, purpose: "cover" }, await picture()), 400, "VALIDATION_ERROR");
    // Several phone numbers (in order, repeats dropped) and opening hours for each day
    const hours = week((day) => (day === 5 ? [{ opens: "14:00", closes: "23:00" }] : day === 7 ? [] : [{ opens: "18:00", closes: "02:00" }, { opens: "08:00", closes: "12:00" }]));
    const withHours = (
      await call("PATCH", `/api/v1/partners/${partner.id}/branches/${pearl.id}`, {
        token: admin,
        body: { phones: ["+974 4400 1111", "+974 5500 2222", "+974 4400 1111", ""], openingHours: hours },
      })
    ).body.data;
    assert.deepEqual(withHours.phones, ["+974 4400 1111", "+974 5500 2222"]);
    assert.deepEqual(withHours.openingHours[0].slots, [{ opens: "08:00", closes: "12:00" }, { opens: "18:00", closes: "02:00" }], "sorted by opening time");
    assert.deepEqual(withHours.openingHours[6], { day: 7, slots: [] }, "Sunday closed");
    const bad = (body) => call("PATCH", `/api/v1/partners/${partner.id}/branches/${pearl.id}`, { token: admin, body });
    expectError(await bad({ phones: ["1", "2", "3", "4", "5", "6"] }), 400, "VALIDATION_ERROR");
    expectError(await bad({ phones: ["not a phone"] }), 400, "VALIDATION_ERROR");
    expectError(await bad({ openingHours: hours.slice(0, 6) }), 400, "VALIDATION_ERROR");
    expectError(await bad({ openingHours: week(() => [{ opens: "9:00", closes: "17:00" }]) }), 400, "VALIDATION_ERROR");
    expectError(await bad({ openingHours: week(() => [{ opens: "10:00", closes: "10:00" }]) }), 400, "VALIDATION_ERROR");
    assert.equal((await bad({ openingHours: week(() => [{ opens: "00:00", closes: "24:00" }]) })).body.data.openingHours[3].slots[0].closes, "24:00", "open all day");
    expectError(await bad({ openingHours: null }), 400, "VALIDATION_ERROR");
    // (active with its first branch)
    assert.ok((await call("GET", `/api/v1/partners?phone=${encodeURIComponent("5500 2222")}`, { token: admin })).body.data.items.some((p) => p.id === partner.id), "a branch's second number");
    assert.deepEqual([pearl.latitude, pearl.longitude, pearl.hasPin, pearl.outsideQatar], [25.370512, 51.5512, true, false], "rounded to 6 decimals");
    const souq = (await branch({ nameEn: "Souq Waqif", nameAr: "سوق واقف", latitude: 25.2867, longitude: 51.5333, categoryId: specialty.id })).body.data;
    assert.deepEqual(souq.category.path, [`Cafes ${stamp}`, `Specialty ${stamp}`], "or a sub-category of it");
    const elsewhere = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Elsewhere ${stamp}`, nameAr: `مكان ${stamp}` } })).body.data;
    expectError(await branch({ nameEn: "Wrong", nameAr: "خطأ", categoryId: elsewhere.id }), 400, "BRANCH_CATEGORY_OUTSIDE_PARTNER");
    expectError(await call("PATCH", `/api/v1/partners/${partner.id}/branches/${souq.id}`, { token: admin, body: { categoryId: elsewhere.id } }), 400, "BRANCH_CATEGORY_OUTSIDE_PARTNER");
    const swapped = (await branch({ nameEn: "Swapped", nameAr: "خطأ", latitude: 51.53, longitude: 25.28 })).body.data;
    assert.equal(swapped.outsideQatar, true, "a pin far from Qatar is flagged");
    expectError(await branch({ nameEn: "Half", nameAr: "نصف", latitude: 25.3 }), 400, "VALIDATION_ERROR");
    expectError(await branch({ nameEn: "Bad", nameAr: "سيئ", latitude: 125, longitude: 51 }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", `/api/v1/partners/${partner.id}/branches`, { token: limited, body: { nameEn: "x", nameAr: "x" } }), 400, "PERMISSION_DENIED");
    const moved = (await call("PATCH", `/api/v1/partners/${partner.id}/branches/${swapped.id}`, { token: admin, body: { latitude: 25.28, longitude: 51.53 } })).body.data;
    assert.equal(moved.outsideQatar, false);
    const otherBranch = (await branch({ nameEn: "Elsewhere", nameAr: "مكان", latitude: 25.3, longitude: 51.5 }, other.id)).body.data;
    await call("PATCH", `/api/v1/partners/${other.id}`, { token: admin, body: { isActive: true } });
    expectError(await call("PATCH", `/api/v1/partners/${other.id}/branches/${pearl.id}`, { token: admin, body: { nameEn: "x" } }), 400, "BRANCH_NOT_FOUND");

    // Pins from what an admin pastes
    const resolve = (url) => call("POST", "/api/v1/maps/resolve", { token: admin, body: { url } });
    assert.deepEqual((await resolve("https://www.google.com/maps/place/Souq/@25.2867,51.5333,17z/data=!3d25.28701!4d51.53345")).body.data, { latitude: 25.28701, longitude: 51.53345 });
    assert.deepEqual((await resolve("https://maps.google.com/?q=25.3705,51.5512")).body.data, { latitude: 25.3705, longitude: 51.5512 });
    expectError(await resolve("https://www.google.com/maps"), 400, "MAP_LINK_NO_PIN");

    // Offers: all branches by default; or only chosen ones (the partner's, at least one)
    const base = { partnerId: partner.id, titleEn: `Coffee ${stamp}`, titleAr: `قهوة ${stamp}` };
    const everywhere = (await call("POST", "/api/v1/offers", { token: admin, body: base })).body.data;
    assert.deepEqual([everywhere.allBranches, everywhere.branches], [true, []]);
    // In the categories of its branches: the partner's (The Pearl, Swapped) and the sub-category (Souq Waqif)
    assert.deepEqual(everywhere.categories.map((c) => c.id).sort(), [category.id, specialty.id].sort());
    const inSpecialty = (await call("GET", `/api/v1/offers?categoryId=${specialty.id}`, { token: admin })).body.data;
    assert.deepEqual(inSpecialty.items.map((o) => o.id), [everywhere.id]);
    const onlyPearl = (await call("POST", "/api/v1/offers", { token: admin, body: { ...base, allBranches: false, branchIds: [pearl.id] } })).body.data;
    assert.deepEqual([onlyPearl.allBranches, onlyPearl.branches.map((b) => b.id)], [false, [pearl.id]]);
    assert.deepEqual(onlyPearl.categories.map((c) => c.id), [category.id], "only at The Pearl: not in the sub-category");
    expectError(await call("POST", "/api/v1/offers", { token: admin, body: { ...base, allBranches: false } }), 400, "OFFER_BRANCHES_REQUIRED");
    expectError(await call("POST", "/api/v1/offers", { token: admin, body: { ...base, allBranches: false, branchIds: [otherBranch.id] } }), 400, "BRANCH_NOT_FOUND");
    const both = (await call("PATCH", `/api/v1/offers/${onlyPearl.id}`, { token: admin, body: { branchIds: [pearl.id, souq.id] } })).body.data;
    assert.deepEqual(both.branches.map((b) => b.id), [pearl.id, souq.id]);
    // Offers valid at a branch: every all-branches offer of the partner, and the ones chosen for it
    const atPearl = (await call("GET", `/api/v1/offers?branchId=${pearl.id}`, { token: admin })).body.data.items.map((o) => o.id).sort();
    assert.deepEqual(atPearl, [everywhere.id, onlyPearl.id].sort());
    const atSouq = (await call("GET", `/api/v1/offers?branchId=${souq.id}`, { token: admin })).body.data.items.map((o) => o.id).sort();
    assert.deepEqual(atSouq, [everywhere.id, onlyPearl.id].sort(), "both: the second one is now at The Pearl and Souq Waqif");
    // A closed branch: kept on the offer, but can't be newly chosen
    await call("DELETE", `/api/v1/partners/${partner.id}/branches/${souq.id}`, { token: admin });
    assert.equal((await call("PATCH", `/api/v1/offers/${onlyPearl.id}`, { token: admin, body: { titleEn: `Coffee 2 ${stamp}` } })).status, 200);
    expectError(await call("POST", "/api/v1/offers", { token: admin, body: { ...base, allBranches: false, branchIds: [souq.id] } }), 400, "BRANCH_INACTIVE");
    // Another partner: its own branches must be chosen
    expectError(await call("PATCH", `/api/v1/offers/${onlyPearl.id}`, { token: admin, body: { partnerId: other.id } }), 400, "OFFER_BRANCHES_REQUIRED");
    assert.equal((await call("PATCH", `/api/v1/offers/${onlyPearl.id}`, { token: admin, body: { allBranches: true } })).body.data.branches.length, 0);

    // The partner shows its branches; options list active ones only
    const listed = (await call("GET", `/api/v1/partners?name=${encodeURIComponent(`Qamaria ${stamp}`)}`, { token: admin })).body.data.items[0];
    // Filters and sorting
    const find = async (query) => (await call("GET", `/api/v1/partners?${query}`, { token: admin })).body.data;
    assert.ok((await find(`categoryId=${specialty.id}`)).items.some((p) => p.id === partner.id), "a branch in the sub-category");
    assert.ok(!(await find(`categoryId=${specialty.id}`)).items.some((p) => p.id === other.id));
    assert.ok((await find(`email=${encodeURIComponent("pearl@qamaria")}`)).items.some((p) => p.id === partner.id), "a branch's email");
    const sorted = (await find("sortBy=branches&sortDir=desc&pageSize=100")).items.map((p) => p.branchCount);
    assert.deepEqual(sorted, [...sorted].sort((a, b) => b - a));
    expectError(await call("GET", "/api/v1/partners?sortBy=password", { token: admin }), 400, "VALIDATION_ERROR");
    assert.deepEqual(listed.branches.map((b) => [b.name, b.isActive]), [["The Pearl", true], ["Souq Waqif", false], ["Swapped", true]]);
    assert.equal((await call("GET", `/api/v1/partners?branch=${encodeURIComponent("Porto Arabia, Tower 12")}`, { token: admin })).body.data.total >= 1, true, "a branch's address");
    // One partner: its branches and counts
    const single = (await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data;
    assert.deepEqual([single.id, single.branches.length, single.branchCount], [partner.id, 3, 2]);
    expectError(await call("GET", "/api/v1/partners/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "PARTNER_NOT_FOUND");
    expectError(await call("GET", `/api/v1/partners/${partner.id}`, { token: limited }), 400, "PERMISSION_DENIED");
    const option = (await call("GET", "/api/v1/partners/options", { token: admin })).body.data.find((p) => p.id === partner.id);
    assert.deepEqual(option.branches.map((b) => b.name), ["The Pearl", "Swapped"]);
    // The partner moves to another category: its branches follow
    await call("PATCH", `/api/v1/partners/${partner.id}`, { token: admin, body: { categoryId: elsewhere.id } });
    const moved2 = (await call("GET", `/api/v1/partners/${partner.id}/branches`, { token: admin })).body.data;
    assert.ok(moved2.every((b) => b.category.id === elsewhere.id), JSON.stringify(moved2.map((b) => b.category)));
    await call("DELETE", `/api/v1/offers/${everywhere.id}`, { token: admin });
    await call("DELETE", `/api/v1/categories/${category.id}`, { token: admin });
    await call("DELETE", `/api/v1/categories/${elsewhere.id}`, { token: admin });
  });

  test("a category an active partner uses can't be made inactive", async () => {
    const stamp = Date.now();
    const make = async (body) => (await call("POST", "/api/v1/categories", { token: admin, body: { nameAr: "فئة", ...body } })).body.data;
    const main = await make({ nameEn: `Wellness ${stamp}` });
    const spa = await make({ nameEn: `Spas ${stamp}`, parentId: main.id });
    const other = await make({ nameEn: `Other ${stamp}` });
    const partner = (await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Serenity ${stamp}`, nameAr: `سيرينيتي ${stamp}`, categoryId: main.id } })).body.data;
    const openingHours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots: [{ opens: "10:00", closes: "22:00" }] }));
    await call("POST", `/api/v1/partners/${partner.id}/branches`, { token: admin, body: { nameEn: "West Bay", nameAr: "الخليج", categoryId: spa.id, openingHours } });
    // Its first offer makes the branch, and the partner, active
    await call("POST", "/api/v1/offers", { token: admin, body: { partnerId: partner.id, titleEn: `Massage ${stamp}`, titleAr: `تدليك ${stamp}` } });
    const listed = (await call("GET", "/api/v1/categories", { token: admin })).body.data.items;
    assert.deepEqual([listed.find((c) => c.id === main.id).activePartners, listed.find((c) => c.id === spa.id).activePartners], [1, 1]);
    // The partner's category, and a sub-category one of its branches is in
    expectError(await call("DELETE", `/api/v1/categories/${main.id}`, { token: admin }), 400, "CATEGORY_IN_USE");
    expectError(await call("DELETE", `/api/v1/categories/${spa.id}`, { token: admin }), 400, "CATEGORY_IN_USE");
    // Moved to another category: now it can be made inactive
    await call("PATCH", `/api/v1/partners/${partner.id}`, { token: admin, body: { categoryId: other.id } });
    assert.equal((await call("DELETE", `/api/v1/categories/${main.id}`, { token: admin })).status, 200);
    // An inactive partner doesn't hold a category
    expectError(await call("DELETE", `/api/v1/categories/${other.id}`, { token: admin }), 400, "CATEGORY_IN_USE");
    await call("DELETE", `/api/v1/partners/${partner.id}`, { token: admin });
    assert.equal((await call("DELETE", `/api/v1/categories/${other.id}`, { token: admin })).status, 200);
  });

  test("pictures: checked, resized to WebP, served; a new cover replaces the old; removed = kept", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Spa ${stamp}`, nameAr: `سبا ${stamp}` } })).body.data;
    const up = await upload(admin, { ownerType: "category", ownerId: category.id, purpose: "cover" }, await picture());
    assert.equal(up.status, 201, JSON.stringify(up.body));
    const small = await fetch(up.body.data.urls.small);
    assert.equal(small.status, 200);
    assert.equal(small.headers.get("content-type"), "image/webp");
    const { default: sharp } = await import("sharp");
    const meta = await sharp(Buffer.from(await small.arrayBuffer())).metadata();
    assert.deepEqual([meta.format, meta.width], ["webp", 400]);
    assert.equal((await fetch(up.body.data.urls.large).then((r) => r.arrayBuffer()).then((b) => sharp(Buffer.from(b)).metadata())).width, 1200, "never enlarged");

    // A small picture is enlarged (shape kept) to 200 px on its shorter side instead of refused
    const tiny = await upload(admin, { ownerType: "category", ownerId: category.id, purpose: "cover" }, await picture(100, 50));
    assert.equal(tiny.status, 201, JSON.stringify(tiny.body));
    assert.deepEqual([tiny.body.data.width, tiny.body.data.height], [400, 200]);
    const second = (await upload(admin, { ownerType: "category", ownerId: category.id, purpose: "cover" }, await picture(900, 600))).body.data;
    const shown = (await call("GET", "/api/v1/categories", { token: admin })).body.data.items.find((c) => c.id === category.id);
    assert.equal(shown.cover.id, second.id, "the new cover replaced the old one");

    expectError(await upload(admin, { ownerType: "category", ownerId: category.id, purpose: "cover" }, new File([Buffer.from("not a picture")], "x.png")), 400, "FILE_NOT_IMAGE");
    expectError(await upload(admin, { ownerType: "category", ownerId: category.id, purpose: "logo" }, await picture()), 400, "VALIDATION_ERROR");
    expectError(await upload(admin, { ownerType: "category", ownerId: category.id, purpose: "cover" }), 400, "FILE_REQUIRED");
    expectError(await upload(limited, { ownerType: "offer", ownerId: category.id, purpose: "cover" }, await picture()), 400, "PERMISSION_DENIED");
    expectError(await upload(admin, { ownerType: "offer", ownerId: category.id, purpose: "cover" }, await picture()), 400, "ATTACHMENT_OWNER_NOT_FOUND");

    assert.deepEqual((await call("DELETE", `/api/v1/attachments/${second.id}`, { token: admin })).body.data, { id: second.id, removed: true });
    const after = (await call("GET", "/api/v1/categories", { token: admin })).body.data.items.find((c) => c.id === category.id);
    assert.equal(after.cover, null);
    expectError(await call("DELETE", `/api/v1/attachments/${second.id}`, { token: admin }), 400, "ATTACHMENT_NOT_FOUND");
    assert.equal((await fetch(`${API_URL}/media/../.env.local`)).status, 404);
    await call("DELETE", `/api/v1/categories/${category.id}`, { token: admin });
  });

  test("a partner's menu: a PDF (kept as it is) or a picture; a new one replaces the old", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Menus ${stamp}`, nameAr: `قوائم ${stamp}` } })).body.data;
    const partner = (await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Menu ${stamp}`, nameAr: `قائمة ${stamp}`, categoryId: category.id } })).body
      .data;
    assert.equal(partner.menu, null);
    const pdf = new File([Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n")], "menu.pdf", { type: "application/pdf" });
    const up = await upload(admin, { ownerType: "partner", ownerId: partner.id, purpose: "menu" }, pdf);
    assert.equal(up.status, 201, JSON.stringify(up.body));
    assert.deepEqual([up.body.data.mimeType, up.body.data.originalName, up.body.data.urls], ["application/pdf", "menu.pdf", null]);
    const file = await fetch(up.body.data.url);
    assert.deepEqual([file.status, file.headers.get("content-type")], [200, "application/pdf"]);
    assert.equal((await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.menu.id, up.body.data.id);

    const picture2 = (await upload(admin, { ownerType: "partner", ownerId: partner.id, purpose: "menu" }, await picture())).body.data;
    assert.equal(picture2.mimeType, "image/webp");
    assert.ok(picture2.url.endsWith("-large.webp"));
    assert.equal((await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.menu.id, picture2.id, "replaced");
    expectError(await upload(admin, { ownerType: "partner", ownerId: partner.id, purpose: "menu" }, new File([Buffer.from("hello")], "menu.txt")), 400, "FILE_NOT_MENU");
    expectError(await upload(admin, { ownerType: "offer", ownerId: partner.id, purpose: "menu" }, pdf), 400, "VALIDATION_ERROR");
    await call("DELETE", `/api/v1/attachments/${picture2.id}`, { token: admin });
    assert.equal((await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.menu, null);
    await call("DELETE", `/api/v1/partners/${partner.id}`, { token: admin });
  });
});

describe("dashboard overview and misc", () => {
  test("overview has the shape the dashboard renders", async () => {
    const { status, body } = await call("GET", "/api/v1/dashboard/overview", { token: limited });
    assert.equal(status, 200);
    const d = body.data;
    for (const key of ["totalUsers", "activatedCards", "partners", "waitingList", "monthlyRevenue"]) assert.ok(d.kpis[key], key);
    assert.equal(d.growth.length, 9);
    assert.ok(d.subscriptions.length > 0 && d.subscriptions.every((s) => s.plan && s.name && Number.isInteger(s.count)));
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

// Needs TEST_DATABASE_URL (the API's database): the test makes its own active admin and reads the
// reset rows, so the seeded accounts other tests use keep their password and sessions.
describe("admin passwords", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  let pool;
  after(() => pool?.end());
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };
  const sha256 = async (value) => (await import("node:crypto")).createHash("sha256").update(value).digest("hex");

  test("invite: emailed link sets the first password; resend; edit name and email", async () => {
    const roles = (await call("GET", "/api/v1/roles", { token: admin })).body.data;
    const roleId = roles.find((r) => r.key !== "super_admin").id;
    const email = `invite.${Date.now()}@tamelite.com`;
    const created = await call("POST", "/api/v1/users", { token: admin, body: { name: "Invited Admin", email, roleId } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.data.status, "invited");
    assert.ok(created.body.data.inviteDelivery && "sent" in created.body.data.inviteDelivery, "says whether the email went out");
    const id = created.body.data.id;
    try {
      const [link] = await sql("SELECT purpose, round(extract(epoch from expires_at - created_at) / 3600) AS hours, sent_by IS NOT NULL AS by_admin FROM admin_password_resets WHERE user_id = $1", [id]);
      assert.deepEqual({ ...link, hours: Number(link.hours) }, { purpose: "invite", hours: 48, by_admin: true });

      // Resend replaces the link; only invited admins can be re-invited
      assert.equal((await call("POST", `/api/v1/users/${id}/invite`, { token: admin })).status, 200);
      const counts = await sql("SELECT count(*) FILTER (WHERE invalidated_at IS NULL)::int AS open, count(*)::int AS total FROM admin_password_resets WHERE user_id = $1", [id]);
      assert.deepEqual({ ...counts[0] }, { open: 1, total: 2 });

      // Edit: a new email for an invited admin sends the invite there; the old link stops working
      const newEmail = `invite.moved.${Date.now()}@tamelite.com`;
      expectError(await call("PATCH", `/api/v1/users/${id}`, { token: admin, body: { email: "superadmin@tamelite.com" } }), 400, "EMAIL_ALREADY_EXISTS");
      expectError(await call("PATCH", `/api/v1/users/${id}`, { token: admin, body: { email: "nope" } }), 400, "INVALID_EMAIL");
      const moved = await call("PATCH", `/api/v1/users/${id}`, { token: admin, body: { name: "Invited Person", email: newEmail } });
      assert.equal(moved.status, 200, JSON.stringify(moved.body));
      assert.equal(moved.body.data.email, newEmail);
      assert.equal(moved.body.data.name, "Invited Person");
      assert.ok(moved.body.data.inviteDelivery, "invite re-sent to the new address");

      // Accept with a known token (the real one is only in the email)
      const token = `invite-${Date.now()}-${Math.random().toString(36).slice(2)}-token`;
      await sql("UPDATE admin_password_resets SET invalidated_at = now() WHERE user_id = $1 AND invalidated_at IS NULL", [id]);
      await sql("INSERT INTO admin_password_resets (user_id, token_hash, expires_at, purpose) VALUES ($1, $2, now() + interval '48 hours', 'invite')", [id, await sha256(token)]);
      // An invite link isn't a password-reset link
      expectError(await call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword: "Invite#Pass1" } }), 400, "RESET_LINK_INVALID");
      expectError(await call("POST", "/api/v1/auth/accept-invite", { body: { token, newPassword: "weakpass" } }), 400, "WEAK_PASSWORD");
      assert.deepEqual((await call("POST", "/api/v1/auth/accept-invite", { body: { token, newPassword: "Invite#Pass1" } })).body.data, { accepted: true });
      expectError(await call("POST", "/api/v1/auth/accept-invite", { body: { token, newPassword: "Invite#Pass1" } }), 400, "INVITE_LINK_INVALID");

      const signIn = await call("POST", "/api/v1/auth/login", { body: { email: newEmail, password: "Invite#Pass1" } });
      assert.equal(signIn.status, 200, JSON.stringify(signIn.body));
      const me = (await call("GET", "/api/v1/auth/me", { token: signIn.body.data.accessToken })).body.data;
      assert.equal(me.status, "active");
      expectError(await call("POST", `/api/v1/users/${id}/invite`, { token: admin }), 400, "ACTION_NOT_ALLOWED");
    } finally {
      await sql("UPDATE users SET status = 'suspended' WHERE id = $1", [id]);
    }
  });

  test("an admin can correct their own name, but not their own status", async () => {
    const me = (await call("GET", "/api/v1/auth/me", { token: admin })).body.data;
    const renamed = await call("PATCH", `/api/v1/users/${me.id}`, { token: admin, body: { name: `${me.name} ` } });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    expectError(await call("PATCH", `/api/v1/users/${me.id}`, { token: admin, body: { status: "suspended" } }), 400, "ACTION_NOT_ALLOWED");
  });

  test("forgot password, reset link, sign in, change password; old sessions end", async () => {
    const roles = (await call("GET", "/api/v1/roles", { token: admin })).body.data;
    const email = `pw.${Date.now()}@tamelite.com`;
    const created = await call("POST", "/api/v1/users", { token: admin, body: { name: "Password Admin", email, roleId: roles.find((r) => r.key !== "super_admin").id } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.data.id;
    try {
      // Invited admins (no password yet) get a fresh invite instead of a reset link; same answer either way
      assert.deepEqual((await call("POST", "/api/v1/auth/forgot-password", { body: { email } })).body.data, { sent: true });
      const links = await sql("SELECT purpose, invalidated_at IS NULL AS open FROM admin_password_resets WHERE user_id = $1 ORDER BY created_at", [id]);
      assert.deepEqual(links.map((l) => [l.purpose, l.open]), [["invite", false], ["invite", true]]);
      assert.deepEqual((await call("POST", "/api/v1/auth/forgot-password", { body: { email: `nobody.${Date.now()}@tamelite.com` } })).body.data, { sent: true });

      await sql("UPDATE users SET status = 'active' WHERE id = $1", [id]);
      assert.deepEqual((await call("POST", "/api/v1/auth/forgot-password", { body: { email: email.toUpperCase() } })).body.data, { sent: true });
      const [first] = await sql("SELECT expires_at - created_at AS ttl, used_at, invalidated_at FROM admin_password_resets WHERE user_id = $1 AND purpose = 'reset'", [id]);
      assert.equal(first.ttl.minutes, 30);

      // A link with a known token (the real one is only in the email); the first is replaced by it
      const token = `test-${Date.now()}-${Math.random().toString(36).slice(2)}-token`;
      await sql("UPDATE admin_password_resets SET invalidated_at = now() WHERE user_id = $1 AND invalidated_at IS NULL", [id]);
      await sql("INSERT INTO admin_password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '30 minutes')", [id, await sha256(token)]);

      const reset = (newPassword, t = token) => call("POST", "/api/v1/auth/reset-password", { body: { token: t, newPassword } });
      expectError(await reset("weakpass1"), 400, "WEAK_PASSWORD");
      expectError(await reset("Strong#Pass1", "x".repeat(40)), 400, "RESET_LINK_INVALID");
      assert.deepEqual((await reset("Strong#Pass1")).body.data, { passwordReset: true });
      expectError(await reset("Other#Pass2"), 400, "RESET_LINK_INVALID"); // works once

      const signIn = (password) => call("POST", "/api/v1/auth/login", { body: { email, password } });
      const session1 = (await signIn("Strong#Pass1")).body.data.accessToken;
      const session2 = (await signIn("Strong#Pass1")).body.data.accessToken;
      assert.ok(session1 && session2);

      const change = (body, t = session1) => call("POST", "/api/v1/auth/change-password", { token: t, body });
      expectError(await change({ currentPassword: "Wrong#Pass1", newPassword: "Newer#Pass3" }), 400, "CURRENT_PASSWORD_INCORRECT");
      expectError(await change({ currentPassword: "Strong#Pass1", newPassword: "Strong#Pass1" }), 400, "PASSWORD_UNCHANGED");
      expectError(await change({ currentPassword: "Strong#Pass1", newPassword: "nosymbol123A" }), 400, "WEAK_PASSWORD");
      expectError(await call("POST", "/api/v1/auth/change-password", { body: { currentPassword: "Strong#Pass1", newPassword: "Newer#Pass3" } }), 401, "AUTH_REQUIRED");

      const changed = await change({ currentPassword: "Strong#Pass1", newPassword: "Newer#Pass3" });
      assert.equal(changed.status, 200, JSON.stringify(changed.body));
      assert.equal(changed.body.data.passwordChanged, true);
      // The other session ends; this one continues with the new token
      expectError(await call("GET", "/api/v1/auth/me", { token: session2 }), 401, "TOKEN_INVALID");
      expectError(await call("GET", "/api/v1/auth/me", { token: session1 }), 401, "TOKEN_INVALID");
      assert.equal((await call("GET", "/api/v1/auth/me", { token: changed.body.data.accessToken })).body.data.email, email);

      expectError(await signIn("Strong#Pass1"), 400, "INVALID_CREDENTIALS");
      assert.equal((await signIn("Newer#Pass3")).status, 200);
      // A password change also cancels unused reset links
      const [row] = await sql("SELECT used_at IS NOT NULL AS used FROM admin_password_resets WHERE token_hash = $1", [await sha256(token)]);
      assert.equal(row.used, true);
    } finally {
      await sql("UPDATE users SET status = 'suspended' WHERE id = $1", [id]); // never deleted
    }
  });
});

describe("notification types, offer notifications and partner applications", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  let pool;
  after(() => pool?.end());
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };
  // A member of its own (the database may have none)
  const anyMember = async () =>
    (await sql(`INSERT INTO members (name, email, status) VALUES ('Notify Member', $1, 'active') RETURNING id`, [`notify.${Date.now()}.${Math.random()}@example.com`]))[0].id;

  test("the super admin switches types on / off; messages skip members who turned their type off", async () => {
    const types = (await call("GET", "/api/v1/notifications/types", { token: admin })).body.data.items;
    assert.deepEqual(
      types.map((t) => [t.key, t.memberCanTurnOff]),
      [
        ["new_offers", true],
        ["expiring_savings", true],
        ["partner_news", true],
        ["account", false],
        ["announcements", false],
      ],
    );
    expectError(await call("PATCH", "/api/v1/notifications/types/partner_news", { token: limited, body: { isActive: false } }), 400, "PERMISSION_DENIED");
    const off = (await call("PATCH", "/api/v1/notifications/types/partner_news", { token: admin, body: { isActive: false } })).body.data;
    assert.equal(off.isActive, false);
    try {
      const member = await anyMember();
      const query = (type) => `/api/v1/notifications/audience?type=${type}&audience=member&memberId=${member}`;
      expectError(await call("GET", query("partner_news"), { token: admin }), 400, "NOTIFICATION_TYPE_INACTIVE");
      // A member who turned "New Deals & Offers" off is skipped; announcements always reach them
      await sql(
        `INSERT INTO member_notification_settings (member_id, type_key, enabled) VALUES ($1, 'new_offers', false)
         ON CONFLICT (member_id, type_key) DO UPDATE SET enabled = false`,
        [member],
      );
      const size = (await call("GET", query("new_offers"), { token: admin })).body.data;
      assert.deepEqual([size.recipients, size.skipped], [0, 1]);
      assert.equal((await call("GET", query("announcements"), { token: admin })).body.data.recipients, 1);
      const sent = (
        await call("POST", "/api/v1/notifications", {
          token: admin,
          body: { titleEn: "Deal", titleAr: "عرض", bodyEn: "New deal", bodyAr: "عرض جديد", type: "new_offers", audience: "member", memberId: member },
        })
      ).body.data;
      assert.deepEqual([sent.type.key, sent.recipients, sent.skipped], ["new_offers", 0, 1]);
      await sql("UPDATE member_notification_settings SET enabled = true WHERE member_id = $1 AND type_key = 'new_offers'", [member]);
    } finally {
      await call("PATCH", "/api/v1/notifications/types/partner_news", { token: admin, body: { isActive: true } });
    }
    const renamed = (await call("PATCH", "/api/v1/notifications/types/new_offers", { token: admin, body: { nameEn: "New Deals & Offers", defaultOn: true } })).body.data;
    assert.deepEqual([renamed.name, renamed.defaultOn], ["New Deals & Offers", true]);
  });

  test("Expiring Savings and New Deals & Offers are sent by the hourly job, once", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Grills ${stamp}`, nameAr: `مشاوي ${stamp}` } })).body.data;
    const partner = await livePartner({ nameEn: `Grill House ${stamp}`, nameAr: `بيت المشاوي ${stamp}`, categoryId: category.id });
    const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar" }).format(new Date(Date.now() + 86_400_000));
    const offer = (
      await call("POST", "/api/v1/offers", { token: admin, body: { partnerId: partner.id, titleEn: `Mixed grill ${stamp}`, titleAr: `مشاوي ${stamp}`, validTo: tomorrow } })
    ).body.data;
    const member = await anyMember();
    // Saved in My List, and interested in the category
    await sql("INSERT INTO member_favorite_offers (member_id, offer_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [member, offer.id]);
    await sql("INSERT INTO member_usage_events (member_id, kind, category_id) VALUES ($1, 'category', $2)", [member, category.id]);
    const run = (await call("POST", "/api/v1/jobs/membership", { token: admin })).body.data;
    assert.ok(run.offerNotifications.expiring >= 1, JSON.stringify(run.offerNotifications));
    const mine = () =>
      sql(
        "SELECT kind, title_en FROM notifications WHERE member_id = $1 AND (data->>'offerId' = $2 OR data->>'offerIds' LIKE '%' || $2 || '%') ORDER BY created_at",
        [member, offer.id],
      );
    let got = await mine();
    assert.deepEqual(got.map((n) => n.kind).sort(), ["expiring_offer", "new_offers"], JSON.stringify(got));
    assert.ok(got.find((n) => n.kind === "expiring_offer").title_en.startsWith("Ending soon:"));
    // Again: nothing new
    await call("POST", "/api/v1/jobs/membership", { token: admin });
    got = await mine();
    assert.equal(got.length, 2, "each is sent once");
    await call("DELETE", `/api/v1/partners/${partner.id}`, { token: admin });
  });

  test("partner applications: approve makes an inactive partner; reject with a reason; decided once", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Marine ${stamp}`, nameAr: `بحري ${stamp}` } })).body.data;
    const apply = async (name) =>
      (
        await sql(
          `INSERT INTO partner_applications (business_name, category_id, locations_count, contact_name, phone, email, website, about)
           VALUES ($1, $2, 3, 'Sara Ali', '+974 5512 3344', 'sara@vela.example', 'www.vela.qa', 'Boat trips around Doha') RETURNING id`,
          [name, category.id],
        )
      )[0].id;
    const first = await apply(`Vela Doha Marine ${stamp}`);
    const second = await apply(`Second ${stamp}`);
    const pending = (await call("GET", `/api/v1/partner-applications?status=pending&search=${encodeURIComponent(String(stamp))}`, { token: admin })).body.data;
    assert.deepEqual(pending.items.map((a) => a.id).sort(), [first, second].sort());
    assert.ok(pending.counts.pending >= 2);
    expectError(await call("GET", "/api/v1/partner-applications", { token: limited }), 400, "PERMISSION_DENIED");

    const approved = (await call("POST", `/api/v1/partner-applications/${first}/approve`, { token: admin, body: {} })).body.data;
    assert.equal(approved.status, "approved");
    const partner = (await call("GET", `/api/v1/partners/${approved.partner.id}`, { token: admin })).body.data;
    assert.deepEqual(
      [partner.nameEn, partner.isActive, partner.category.id, partner.email, partner.descriptionEn],
      [`Vela Doha Marine ${stamp}`, false, category.id, "sara@vela.example", "Boat trips around Doha"],
    );
    // Listed in Partners (inactive tab, waiting for branches and offers), marked as from an application; no partner code (QR codes are used)
    assert.deepEqual([approved.partner.isActive, partner.fromApplication, partner.inactiveReason, "code" in partner, "code" in approved.partner], [false, true, "no_branches", false, false]);
    const byName = (await call("GET", `/api/v1/partners?status=inactive&name=${encodeURIComponent(`Vela Doha Marine ${stamp}`)}`, { token: admin })).body.data.items;
    assert.deepEqual(byName.map((p) => [p.id, p.fromApplication]), [[partner.id, true]]);
    const another = (await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Other ${stamp}`, nameAr: `آخر ${stamp}`, categoryId: category.id } })).body.data;
    assert.equal(another.fromApplication, false);
    await call("DELETE", `/api/v1/partners/${another.id}`, { token: admin });
    expectError(await call("POST", `/api/v1/partner-applications/${first}/reject`, { token: admin, body: {} }), 400, "APPLICATION_ALREADY_DECIDED");

    const rejected = (await call("POST", `/api/v1/partner-applications/${second}/reject`, { token: admin, body: { note: "Not in Qatar yet" } })).body.data;
    assert.deepEqual([rejected.status, rejected.reviewNote, rejected.partner], ["rejected", "Not in Qatar yet", null]);
    expectError(await call("GET", "/api/v1/partner-applications/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "APPLICATION_NOT_FOUND");
  });
});

// Push notifications against a Firebase stand-in: run the API with
//   FIREBASE_SERVICE_ACCOUNT_FILE=<a test key whose token_uri is http://127.0.0.1:$TEST_FCM_PORT/token>
//   FCM_API_BASE=http://127.0.0.1:$TEST_FCM_PORT
// and pass TEST_FCM_PORT (and TEST_DATABASE_URL) here.
describe("push notifications (Firebase stand-in)", { skip: (!process.env.TEST_FCM_PORT || !process.env.TEST_DATABASE_URL) && "set TEST_FCM_PORT and TEST_DATABASE_URL" }, () => {
  const sent = []; // what Firebase was asked to push
  let server;
  let pool;
  before(async () => {
    server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/token") return res.end(JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }));
        const { message } = JSON.parse(raw);
        if (message.token.startsWith("dead-")) {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }));
        }
        sent.push({ ...message, auth: req.headers.authorization });
        res.end(JSON.stringify({ name: `projects/tamelite-test/messages/${sent.length}` }));
      });
    });
    await new Promise((resolve) => server.listen(Number(process.env.TEST_FCM_PORT), "127.0.0.1", resolve));
  });
  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool?.end();
  });
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };
  // A member with no other phones, so only this test's devices are pushed to
  let member;
  const quietMember = async () =>
    (member ??= (
      await sql(
        `SELECT id FROM members m WHERE status = 'active'
         AND NOT EXISTS (SELECT 1 FROM member_devices d WHERE d.member_id = m.id AND d.is_active) ORDER BY created_at LIMIT 1`,
      )
    )[0]);
  const device = async (memberId, token, platform = "ios", locale = "en") =>
    (
      await sql(
        `INSERT INTO member_devices (member_id, device_id, platform, os_version, app_version, fcm_token, fcm_token_updated_at, locale)
         VALUES ($1, $2, $3, '17.5', '2.4.1', $4, now(), $5) RETURNING id`,
        [memberId, `test-${token}`, platform, token, locale],
      )
    )[0].id;

  test("a test push reaches each phone; an uninstalled app's phone is switched off", async () => {
    const stamp = Date.now();
    await quietMember();
    await device(member.id, `good-${stamp}`, "ios", "ar");
    const dead = await device(member.id, `dead-${stamp}`, "android");
    const res = (await call("POST", "/api/v1/notifications/test", { token: admin, body: { memberId: member.id } })).body.data;
    assert.equal(res.pushConfigured, true);
    const onPlatform = (platform) => res.devices.find((d) => d.platform === platform && d.lastSeenAt);
    assert.deepEqual([onPlatform("ios").outcome, onPlatform("android").outcome], ["sent", "invalid_token"]);
    const push = sent.find((m) => m.token === `good-${stamp}`);
    assert.deepEqual([push.notification.title, push.data.kind, push.auth], ["إشعار تجريبي من TAM Elite", "test", "Bearer test-access-token"], "in the phone's language");
    const [off] = await sql("SELECT is_active, inactive_reason FROM member_devices WHERE id = $1", [dead]);
    assert.deepEqual([off.is_active, off.inactive_reason], [false, "token_invalid"]);
    expectError(await call("POST", "/api/v1/notifications/test", { token: admin, body: {} }), 400, "VALIDATION_ERROR");
  });

  test("messages are pushed with the unread count as the iPhone badge; failed pushes are tried again", async () => {
    await quietMember();
    const before = sent.length;
    const message = (
      await call("POST", "/api/v1/notifications", {
        token: admin,
        body: { titleEn: "Hello", titleAr: "مرحبًا", bodyEn: "Push test", bodyAr: "اختبار", audience: "member", memberId: member.id },
      })
    ).body.data;
    for (let i = 0; i < 50 && sent.length === before; i++) await new Promise((r) => setTimeout(r, 100));
    const push = sent.slice(before).find((m) => m.notification.body === "اختبار" || m.notification.body === "Push test");
    assert.ok(push, "pushed");
    const [unread] = await sql("SELECT count(*)::int AS n FROM notifications WHERE member_id = $1 AND read_at IS NULL", [member.id]);
    assert.equal(push.apns.payload.aps.badge, unread.n);
    assert.equal(push.data.screen, "notifications");
    assert.ok(push.data.notificationId);
    // A push that failed earlier (e.g. a network error) is sent by the hourly job
    const [failed] = await sql(
      `INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, push_status, push_attempts)
       VALUES ($1, 'admin_message', 'Retry', 'إعادة', 'Retry me', 'أعد المحاولة', 'failed', 1) RETURNING id`,
      [member.id],
    );
    const run = (await call("POST", "/api/v1/jobs/membership", { token: admin })).body.data;
    assert.ok(run.pushRetries.retried >= 1 && run.pushRetries.pushed >= 1, JSON.stringify(run.pushRetries));
    const [after] = await sql("SELECT push_status, push_attempts FROM notifications WHERE id = $1", [failed.id]);
    assert.deepEqual([after.push_status, after.push_attempts], ["sent", 2]);
    assert.ok(message.id);
  });
});

describe("Help & Support and trending categories", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  let pool;
  after(() => pool?.end());
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };

  test("questions: add, edit, hide, reorder, delete (kept); the Contact Support screen is saved", async () => {
    const stamp = Date.now();
    const body = (n) => ({ questionEn: `Q${n} ${stamp}?`, questionAr: `س${n} ${stamp}؟`, answerEn: `A${n}`, answerAr: `ج${n}`, isActive: true });
    expectError(await call("GET", "/api/v1/support/articles", { token: limited }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", "/api/v1/support/articles", { token: admin, body: { ...body(0), answerAr: " " } }), 400, "VALIDATION_ERROR");
    const one = (await call("POST", "/api/v1/support/articles", { token: admin, body: body(1) })).body.data;
    const two = (await call("POST", "/api/v1/support/articles", { token: admin, body: body(2) })).body.data;
    const edited = (await call("PATCH", `/api/v1/support/articles/${one.id}`, { token: admin, body: { answerEn: "Edited", isActive: false } })).body.data;
    assert.deepEqual([edited.answerEn, edited.isActive, edited.questionEn], ["Edited", false, `Q1 ${stamp}?`]);

    const ids = (await call("GET", "/api/v1/support/articles", { token: admin })).body.data.items.map((a) => a.id);
    assert.deepEqual(ids.slice(-2), [one.id, two.id]);
    const reordered = [two.id, one.id, ...ids.filter((id) => id !== one.id && id !== two.id)];
    await call("PUT", "/api/v1/support/articles/order", { token: admin, body: { ids: reordered } });
    assert.deepEqual((await call("GET", "/api/v1/support/articles", { token: admin })).body.data.items.map((a) => a.id), reordered);

    await call("DELETE", `/api/v1/support/articles/${two.id}`, { token: admin });
    const after = (await call("GET", "/api/v1/support/articles", { token: admin })).body.data.items.map((a) => a.id);
    assert.ok(!after.includes(two.id) && after.includes(one.id));
    const [kept] = await sql("SELECT deleted_at FROM help_articles WHERE id = $1", [two.id]);
    assert.ok(kept.deleted_at, "deleted questions are kept");
    await sql("UPDATE help_articles SET deleted_at = now() WHERE id = $1", [one.id]);

    const before = (await call("GET", "/api/v1/support/contact", { token: admin })).body.data;
    expectError(await call("PUT", "/api/v1/support/contact", { token: admin, body: { ...before, email: "nope" } }), 400, "VALIDATION_ERROR");
    const saved = (await call("PUT", "/api/v1/support/contact", { token: admin, body: { ...before, tipsEn: ["One", "Two"] } })).body.data;
    assert.deepEqual(saved.tipsEn, ["One", "Two"]);
    await call("PUT", "/api/v1/support/contact", { token: admin, body: before });
  });

  test("trending: pinned first in the admin's order, hidden left out, auto again", async () => {
    const list = async () => (await call("GET", "/api/v1/trending-categories", { token: admin })).body.data;
    const start = await list();
    assert.ok(start.items.length >= 3, "needs at least 3 categories");
    const [a, b, c] = start.items.slice(-3).map((i) => i.category.id);
    try {
      await call("PUT", `/api/v1/trending-categories/${a}`, { token: admin, body: { mode: "pinned" } });
      await call("PUT", `/api/v1/trending-categories/${b}`, { token: admin, body: { mode: "pinned" } });
      let now = await list();
      assert.deepEqual(now.items.slice(0, 2).map((i) => [i.category.id, i.mode, i.shownAt]), [[a, "pinned", 1], [b, "pinned", 2]]);
      now = (await call("PUT", "/api/v1/trending-categories/order", { token: admin, body: { ids: [b, a] } })).body.data;
      assert.deepEqual(now.items.slice(0, 2).map((i) => i.category.id), [b, a]);

      now = (await call("PUT", `/api/v1/trending-categories/${c}`, { token: admin, body: { mode: "hidden" } })).body.data;
      assert.ok(!now.items.some((i) => i.category.id === c));
      assert.ok(now.hidden.some((i) => i.category.id === c));
      expectError(await call("PUT", `/api/v1/trending-categories/${c}`, { token: admin, body: { mode: "nope" } }), 400, "VALIDATION_ERROR");
    } finally {
      for (const id of [a, b, c]) await call("PUT", `/api/v1/trending-categories/${id}`, { token: admin, body: { mode: "auto" } });
    }
    const end = await list();
    assert.ok(end.items.every((i) => i.mode === "auto") && end.hidden.length === start.hidden.length);
  });
});

describe("offer redemptions", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  let pool;
  after(() => pool?.end());
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };

  test("listed with who, what, where and when; searched; voided once (kept) with a reason", async () => {
    const [m] = await sql(
      `INSERT INTO members (name, email, status, card_number) VALUES ('Redeem Member', $1, 'active', next_card_number()) RETURNING id, name, card_number`,
      [`redeem.${Date.now()}@example.com`],
    );
    const [o] = await sql("SELECT o.id, o.title_en, o.partner_id, p.name_en FROM offers o JOIN partners p ON p.id = o.partner_id ORDER BY o.created_at LIMIT 1");
    const stamp = Date.now();
    const [r] = await sql(
      `INSERT INTO offer_redemptions (status, member_id, member_name, card_number, offer_id, offer_title_en, offer_title_ar, original_price, offer_price, savings,
         partner_id, partner_name, latitude, longitude, distance_m, device_id, platform, app_version, redeemed_at, available_again_at)
       VALUES ('redeemed', $1, $2, $3, $4, $5, $5, 100, 70, 30, $6, $7, 25.3, 51.5, 40, $8, 'ios', '2.5.0', now(), now() + interval '1 month') RETURNING id`,
      [m.id, m.name, m.card_number, o.id, `Test ${stamp}`, o.partner_id, o.name_en, `dev-${stamp}`],
    );
    const reference = r.id.slice(0, 8).toUpperCase();
    expectError(await call("GET", "/api/v1/redemptions", { token: limited }), 400, "PERMISSION_DENIED");
    const list = (await call("GET", `/api/v1/redemptions?search=${encodeURIComponent(`Test ${stamp}`)}`, { token: admin })).body.data;
    assert.deepEqual(list.items.map((i) => i.id), [r.id]);
    assert.equal(list.totalSavings, 30);
    assert.ok(list.counts.redeemed >= 1);
    const item = list.items[0];
    assert.deepEqual(
      [item.reference, item.member.cardNumber, item.partner.id, item.savings, item.location.distanceM, item.device.platform, item.device.appVersion],
      [reference, m.card_number, o.partner_id, 30, 40, "ios", "2.5.0"],
    );
    assert.equal((await call("GET", `/api/v1/redemptions?search=${reference.toLowerCase()}`, { token: admin })).body.data.items[0].id, r.id);

    expectError(await call("POST", `/api/v1/redemptions/${r.id}/void`, { token: admin, body: { reason: "" } }), 400, "VALIDATION_ERROR");
    const voided = (await call("POST", `/api/v1/redemptions/${r.id}/void`, { token: admin, body: { reason: "Scanned twice by mistake" } })).body.data;
    assert.deepEqual([voided.status, voided.voidReason, voided.voidedBy !== null], ["void", "Scanned twice by mistake", true]);
    expectError(await call("POST", `/api/v1/redemptions/${r.id}/void`, { token: admin, body: { reason: "Again" } }), 400, "REDEMPTION_NOT_REDEEMED");
    const voidTab = (await call("GET", `/api/v1/redemptions?status=void&search=${encodeURIComponent(`Test ${stamp}`)}`, { token: admin })).body.data;
    assert.deepEqual(voidTab.items.map((i) => i.id), [r.id]);
    const [kept] = await sql("SELECT status FROM offer_redemptions WHERE id = $1", [r.id]);
    assert.equal(kept.status, "void", "kept, never deleted");
    expectError(await call("GET", "/api/v1/redemptions/00000000-0000-0000-0000-000000000000", { token: admin }), 400, "REDEMPTION_NOT_FOUND");
  });
});

describe("QR redeeming: staff accounts, block rules, member QR, reports", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  let pool;
  after(() => pool?.end());
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };

  test("the super admin adds, edits and switches off a partner's partner app accounts (kept)", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Scan ${stamp}`, nameAr: `مسح ${stamp}` } })).body.data;
    const partner = await livePartner({ nameEn: `Till ${stamp}`, nameAr: `صندوق ${stamp}`, categoryId: category.id });
    const branch = partner.branches[0];
    const url = `/api/v1/partners/${partner.id}/staff`;
    const body = { name: "Cashier One", email: `Cashier.${stamp}@till.qa`, password: "Cashier#2026", branchId: branch.id };
    expectError(await call("POST", url, { token: limited, body }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", url, { token: admin, body: { ...body, password: "weak" } }), 400, "VALIDATION_ERROR");
    const made = await call("POST", url, { token: admin, body });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const staff = made.body.data;
    assert.deepEqual([staff.email, staff.branch.id, staff.isActive, staff.scans], [body.email.toLowerCase(), branch.id, true, 0]);
    expectError(await call("POST", url, { token: admin, body: { ...body, name: "Again" } }), 400, "PARTNER_USER_EMAIL_TAKEN");
    const [{ password_hash: hash }] = await sql("SELECT password_hash FROM partner_users WHERE id = $1", [staff.id]);
    assert.ok(hash.startsWith("$2") && !hash.includes("Cashier"), "the password is stored hashed");

    await sql(
      `INSERT INTO partner_user_sessions (partner_user_id, family_id, token_hash, expires_at) VALUES ($1, gen_random_uuid(), $2, now() + interval '7 days')`,
      [staff.id, `hash-${stamp}`],
    );
    const edited = (await call("PATCH", `${url}/${staff.id}`, { token: admin, body: { name: "Cashier Two", branchId: null, password: "NewPass#2026" } })).body.data;
    assert.deepEqual([edited.name, edited.branch], ["Cashier Two", null]);
    const [session] = await sql("SELECT revoked_reason FROM partner_user_sessions WHERE token_hash = $1", [`hash-${stamp}`]);
    assert.equal(session.revoked_reason, "admin", "a new password signs them out");
    const off = (await call("DELETE", `${url}/${staff.id}`, { token: admin })).body.data;
    assert.equal(off.isActive, false);
    assert.deepEqual((await call("GET", url, { token: admin })).body.data.items.map((s) => [s.id, s.isActive]), [[staff.id, false]], "kept");
  });

  test("every card type gets a block rule (1 month), new ones too; the super admin changes it", async () => {
    const nameEn = `Rule ${Date.now()}`;
    const type = (await call("POST", "/api/v1/card-types", { token: admin, body: { nameEn, nameAr: "قاعدة", prices: [{ periodKey: "1_month", price: 99 }] } })).body.data;
    expectError(await call("GET", "/api/v1/redemption-rules", { token: limited }), 400, "PERMISSION_DENIED");
    const rules = (await call("GET", "/api/v1/redemption-rules", { token: admin })).body.data.items;
    const rule = rules.find((r) => r.cardType.key === type.key);
    assert.deepEqual([rule.amount, rule.unit], [1, "month"], "added by itself");
    const types = (await call("GET", "/api/v1/card-types", { token: admin })).body.data;
    assert.ok(types.every((t) => rules.some((r) => r.cardType.key === t.key)), "every card type has one");
    const saved = (await call("PUT", `/api/v1/redemption-rules/${type.key}`, { token: admin, body: { amount: 2, unit: "week" } })).body.data;
    assert.deepEqual([saved.amount, saved.unit, saved.updatedBy !== null], [2, "week", true]);
    expectError(await call("PUT", `/api/v1/redemption-rules/${type.key}`, { token: admin, body: { amount: 2, unit: "hour" } }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", "/api/v1/redemption-rules/nope-x", { token: admin, body: { amount: 1, unit: "day" } }), 400, "CARD_TYPE_NOT_FOUND");
    const [{ until }] = await sql(`SELECT redeem_available_again($1, '2026-01-01T00:00:00Z') AS until`, [type.key]);
    assert.equal(new Date(until).toISOString(), "2026-01-15T00:00:00.000Z");
  });

  const upload = async (token, fields, file) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    if (file) form.set("file", file);
    const res = await fetch(`${API_URL}/api/v1/attachments`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const picture = async (width = 1200, height = 800) => {
    const { default: sharp } = await import("sharp");
    const png = await sharp({ create: { width, height, channels: 3, background: { r: 150, g: 70, b: 60 } } }).png().toBuffer();
    return new File([png], "picture.png", { type: "image/png" });
  };

  test("each card type's default card artwork: front and back pictures, replaced (kept)", async () => {
    const type = (await call("POST", "/api/v1/card-types", { token: admin, body: { nameEn: `Art ${Date.now()}`, nameAr: "تصميم", isFree: true } })).body.data;
    expectError(await upload(limited, { ownerType: "card_type", ownerId: type.id, purpose: "card_front" }, await picture(1200, 760)), 400, "PERMISSION_DENIED");
    expectError(await upload(admin, { ownerType: "card_type", ownerId: type.id, purpose: "cover" }, await picture(1200, 760)), 400, "VALIDATION_ERROR");
    const front = await upload(admin, { ownerType: "card_type", ownerId: type.id, purpose: "card_front" }, await picture(1200, 760));
    assert.equal(front.status, 201, JSON.stringify(front.body));
    await upload(admin, { ownerType: "card_type", ownerId: type.id, purpose: "card_back" }, await picture(1200, 760));
    const listed = (await call("GET", "/api/v1/card-types", { token: admin })).body.data.find((t) => t.id === type.id);
    assert.deepEqual([listed.frontImage.id, Boolean(listed.backImage?.id)], [front.body.data.id, true]);
    // A new front replaces the old one (kept, marked removed)
    const newer = (await upload(admin, { ownerType: "card_type", ownerId: type.id, purpose: "card_front" }, await picture(1200, 760))).body.data;
    assert.equal((await call("GET", "/api/v1/card-types", { token: admin })).body.data.find((t) => t.id === type.id).frontImage.id, newer.id);
    const rows = await sql("SELECT status FROM attachments WHERE owner_type = 'card_type' AND owner_id = $1 AND purpose = 'card_front' ORDER BY created_at", [type.id]);
    assert.deepEqual(rows.map((r) => r.status), ["removed", "active"]);
  });

  test("a card side as one SVG: its background and details layers become the artwork and the overlay", async () => {
    const type = (await call("POST", "/api/v1/card-types", { token: admin, body: { nameEn: `Svg ${Date.now()}`, nameAr: "تصميم", isFree: true } })).body.data;
    const send = async (token, fields, text, name = "VIP_front.svg") => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      if (text !== undefined) form.set("file", new File([text], name, { type: "image/svg+xml" }));
      const res = await fetch(`${API_URL}/api/v1/attachments/card-svg`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
      return { status: res.status, body: await res.json() };
    };
    const { default: sharp } = await import("sharp");
    const jpeg = (await sharp({ create: { width: 64, height: 40, channels: 3, background: { r: 40, g: 30, b: 20 } } }).jpeg().toBuffer()).toString("base64");
    // Shaped like a design tool's export: an embedded picture clipped to the card, outlined text with a shadow
    const card = ({ background = 'id="background"', details = 'id="details"', extra = "" } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<svg width="856" height="540" viewBox="0 0 856 540" fill="none" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<g ${background} clip-path="url(#card_clip)"><image width="856" height="540" preserveAspectRatio="none" xlink:href="data:image/jpeg;base64,${jpeg}"/></g>
<g ${details}><g filter="url(#shadow)"><path d="M68 68H106V116H68Z" fill="#FFF9EE"/></g><rect x="618" y="425" width="168" height="49" stroke="#96704A"/></g>${extra}
<defs><filter id="shadow" x="56" y="58" width="80" height="72" filterUnits="userSpaceOnUse"><feOffset dx="1.5" dy="2.5"/><feGaussianBlur stdDeviation="2.5"/></filter>
<clipPath id="card_clip"><rect width="856" height="540" rx="36"/></clipPath></defs></svg>`;
    const fields = { cardTypeId: type.id, side: "front" };

    expectError(await send(limited, fields, card()), 400, "PERMISSION_DENIED");
    expectError(await send(admin, { ...fields, side: "top" }, card()), 400, "VALIDATION_ERROR");
    expectError(await send(admin, fields, "not an svg"), 400, "SVG_NOT_VALID");
    expectError(await send(admin, fields, card({ background: "" })), 400, "SVG_LAYERS_INVALID");
    expectError(await send(admin, fields, card({ extra: '<image href="https://example.com/a.png"/>' })), 400, "SVG_UNSAFE");
    expectError(await send(admin, fields, card({ extra: "<script>alert(1)</script>" })), 400, "SVG_UNSAFE");
    expectError(await send(admin, fields, card({ extra: '<rect onload="alert(1)"/>' })), 400, "SVG_UNSAFE");

    const res = await send(admin, fields, card());
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { artwork, overlay } = res.body.data;
    assert.deepEqual([artwork.purpose, overlay.purpose, artwork.originalName, artwork.width], ["card_front", "card_front_overlay", "VIP_front.svg", 1632]);
    // The artwork has the picture (dark) but not the details; the overlay is transparent but for the details
    const pixels = async (picture, x, y) => {
      const file = Buffer.from(await (await fetch(picture.urls.large)).arrayBuffer());
      const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const at = (Math.round(y * (info.height / 540)) * info.width + Math.round(x * (info.width / 856))) * 4;
      return [...data.subarray(at, at + 4)];
    };
    const logo = [85, 90];
    assert.ok((await pixels(artwork, ...logo))[0] < 100, "the artwork has no details");
    assert.ok((await pixels(overlay, ...logo))[0] > 200, "the overlay has the details");
    assert.equal((await pixels(overlay, 400, 250))[3], 0, "the overlay is transparent elsewhere");
    // The card is rounded where it's shown: the artwork fills the corners the SVG clipped
    assert.equal((await pixels(artwork, 1, 1))[3], 255, "the artwork fills the card's corners");

    // The template uses both; a new SVG without details replaces the artwork and removes the overlay
    const template = (await call("GET", "/api/v1/card-templates", { token: admin })).body.data.items.find((i) => i.cardType.id === type.id);
    if (template) assert.deepEqual([template.frontImage.id, template.frontOverlay.id], [artwork.id, overlay.id]);
    const plain = await send(admin, fields, card({ details: "" }));
    assert.equal(plain.status, 201, JSON.stringify(plain.body));
    assert.equal(plain.body.data.overlay, null);
    const rows = await sql(
      "SELECT purpose, status FROM attachments WHERE owner_type = 'card_type' AND owner_id = $1 ORDER BY purpose, created_at",
      [type.id],
    );
    assert.deepEqual(rows.map((r) => `${r.purpose}:${r.status}`), ["card_front:removed", "card_front:active", "card_front_overlay:removed"]);
  });

  test("each member has one QR; replacing it keeps the old one (marked replaced)", async () => {
    // A member of its own (gets a QR automatically when created)
    const [m] = await sql(`INSERT INTO members (name, email, status) VALUES ('QR Member', $1, 'active') RETURNING id`, [`qr.${Date.now()}@example.com`]);
    const qr = (await call("GET", `/api/v1/members/${m.id}/qr`, { token: admin })).body.data;
    assert.match(qr.qr, /\/m\/[0-9a-f]{32}$/);
    expectError(await call("POST", `/api/v1/members/${m.id}/qr/replace`, { token: limited, body: { reason: "Lost card" } }), 400, "PERMISSION_DENIED");
    const after = (await call("POST", `/api/v1/members/${m.id}/qr/replace`, { token: admin, body: { reason: "Lost card" } })).body.data;
    assert.notEqual(after.qr, qr.qr);
    assert.equal(after.replaced[0].reason, "Lost card");
    const rows = await sql("SELECT status FROM member_qr_codes WHERE member_id = $1 ORDER BY issued_at", [m.id]);
    assert.equal(rows.filter((r) => r.status === "active").length, 1);
    assert.ok(rows.length >= 2, "the old one is kept");
  });

  test("scans and per-partner totals", async () => {
    const scans = await call("GET", "/api/v1/redemptions/scans", { token: admin });
    assert.equal(scans.status, 200, JSON.stringify(scans.body));
    assert.ok(Array.isArray(scans.body.data.items));
    const partners = (await call("GET", "/api/v1/redemptions/partners", { token: admin })).body.data;
    assert.ok(partners.totals.scans >= 0 && Array.isArray(partners.items));
    if (partners.items[0]) assert.deepEqual(Object.keys(partners.items[0]).sort(), ["lastScanAt", "membersSaved", "partner", "redemptions", "refused", "scans", "staff"]);
    expectError(await call("GET", "/api/v1/redemptions/scans", { token: limited }), 400, "PERMISSION_DENIED");
  });
});

// The "Welcome to TAM Elite" email on approval, against a mail catcher: run the API with
//   SMTP_HOST=127.0.0.1 SMTP_PORT=$TEST_SMTP_PORT
// and pass TEST_SMTP_PORT (and TEST_DATABASE_URL) here.
describe("partner application approved email (mail catcher)", { skip: (!process.env.TEST_SMTP_PORT || !process.env.TEST_DATABASE_URL) && "set TEST_SMTP_PORT and TEST_DATABASE_URL" }, () => {
  const inbox = []; // { to, raw }
  let server;
  let admin;
  let pool;
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };

  before(async () => {
    server = net.createServer((socket) => {
      let buffer = "";
      let inData = false;
      let to = "";
      socket.write("220 test\r\n");
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        for (;;) {
          if (inData) {
            const end = buffer.indexOf("\r\n.\r\n");
            if (end === -1) return;
            inbox.push({ to, raw: buffer.slice(0, end) });
            buffer = buffer.slice(end + 5);
            inData = false;
            socket.write("250 ok\r\n");
            continue;
          }
          const nl = buffer.indexOf("\r\n");
          if (nl === -1) return;
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 2);
          const cmd = line.slice(0, 4).toUpperCase();
          if (cmd === "EHLO") socket.write("250-test\r\n250 8BITMIME\r\n");
          else if (cmd === "RCPT") {
            to = (line.match(/<([^>]+)>/) || [])[1]?.toLowerCase() ?? "";
            socket.write("250 ok\r\n");
          } else if (cmd === "DATA") {
            inData = true;
            socket.write("354 go\r\n");
          } else if (cmd === "QUIT") {
            socket.write("221 bye\r\n");
            socket.end();
          } else socket.write("250 ok\r\n");
        }
      });
    });
    await new Promise((resolve) => server.listen(Number(process.env.TEST_SMTP_PORT), "127.0.0.1", resolve));
    admin = await login(SUPER);
  });
  after(async () => {
    server?.close();
    await pool?.end();
  });

  test("approving emails the contact a welcome; rejecting sends none", async () => {
    const stamp = Date.now();
    const email = `owner.${stamp}@vela.example`;
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Yachts ${stamp}`, nameAr: `يخوت ${stamp}` } })).body.data;
    const apply = async (name, to) =>
      (
        await sql(
          `INSERT INTO partner_applications (business_name, category_id, locations_count, contact_name, phone, email, about)
           VALUES ($1, $2, 2, 'Omar Khalid', '+974 5512 3344', $3, 'Yacht trips') RETURNING id`,
          [name, category.id, to],
        )
      )[0].id;
    const id = await apply(`Pearl Yachts ${stamp}`, email);
    const approved = (await call("POST", `/api/v1/partner-applications/${id}/approve`, { token: admin, body: {} })).body.data;
    assert.equal(approved.status, "approved");

    for (let i = 0; i < 50 && !inbox.some((m) => m.to === email); i++) await new Promise((r) => setTimeout(r, 100));
    const mails = inbox.filter((m) => m.to === email);
    assert.equal(mails.length, 1, "one welcome email");
    const raw = mails[0].raw.replace(/=\r?\n/g, "");
    assert.ok(raw.includes("Welcome to TAM Elite!"), "the welcome title");
    for (const part of ["Hello Omar Khalid", `Pearl Yachts ${stamp}`, `Yachts ${stamp}`, id.slice(0, 8).toUpperCase(), "What happens next", "Kind regards,"]) {
      assert.ok(raw.includes(part), `the email has ${part}`);
    }

    const other = `no.${stamp}@vela.example`;
    const second = await apply(`Rejected ${stamp}`, other);
    await call("POST", `/api/v1/partner-applications/${second}/reject`, { token: admin, body: {} });
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(inbox.filter((m) => m.to === other).length, 0, "no welcome email on reject");
  });

  test("every push to one member is also emailed (when that moment has no email of its own)", async () => {
    const stamp = Date.now();
    const email = `copy.${stamp}@member.example`;
    const [member] = await sql(`INSERT INTO members (name, email, status) VALUES ('Lina Saleh', $1, 'active') RETURNING id`, [email]);
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Copies ${stamp}`, nameAr: `نسخ ${stamp}` } })).body.data;
    const apply = async (name) =>
      (
        await sql(
          `INSERT INTO partner_applications (member_id, business_name, category_id, locations_count, contact_name, phone, email, about)
           VALUES ($1, $2, $3, 1, 'Lina Saleh', '+974 5512 3344', $4, 'Flowers') RETURNING id`,
          [member.id, name, category.id, `contact.${stamp}@vela.example`],
        )
      )[0].id;
    // Rejected: the member's inbox + push, and the same as an email to the member
    const rejected = await apply(`Rose ${stamp}`);
    await call("POST", `/api/v1/partner-applications/${rejected}/reject`, { token: admin, body: { note: "Not yet" } });
    for (let i = 0; i < 50 && !inbox.some((m) => m.to === email); i++) await new Promise((r) => setTimeout(r, 100));
    const mails = inbox.filter((m) => m.to === email);
    assert.equal(mails.length, 1, "one email copy");
    const raw = mails[0].raw.replace(/=\r?\n/g, "");
    for (const part of ["About your partner application", `Rose ${stamp}`, "Not yet", "Hello Lina Saleh", "Kind regards,"]) assert.ok(raw.includes(part), `the email has ${part}`);
    await new Promise((r) => setTimeout(r, 300));
    const [n] = await sql(`SELECT email_status, emailed_at FROM notifications WHERE member_id = $1 AND kind = 'partner_application'`, [member.id]);
    assert.deepEqual([n.email_status, n.emailed_at !== null], ["sent", true]);

    // Approved: the welcome email goes to the application's contact; no copy to the member
    const approved = await apply(`Tulip ${stamp}`);
    await call("POST", `/api/v1/partner-applications/${approved}/approve`, { token: admin, body: {} });
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(inbox.filter((m) => m.to === email).length, 1, "still one");
    const statuses = (await sql(`SELECT email_status FROM notifications WHERE member_id = $1 ORDER BY created_at`, [member.id])).map((r) => r.email_status);
    assert.deepEqual(statuses, ["sent", "skipped"]);
  });
});

describe("partner promotions and card type priority", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  let pool;
  const sql = async (text, values) => {
    const { default: pg } = await import("pg");
    pool ??= new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    return (await pool.query(text, values)).rows;
  };
  after(() => pool?.end());
  const upload = async (token, fields, file) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    if (file) form.set("file", file);
    const res = await fetch(`${API_URL}/api/v1/attachments`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const picture = async (width = 1600, height = 800) => {
    const { default: sharp } = await import("sharp");
    const png = await sharp({ create: { width, height, channels: 3, background: { r: 20, g: 90, b: 140 } } }).png().toBuffer();
    return new File([png], "promo.png", { type: "image/png" });
  };
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  test("promotions: active partners only, picture, live / scheduled / ended / inactive, removed (kept)", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Promo ${stamp}`, nameAr: `ترويج ${stamp}` } })).body.data;
    const partner = await livePartner({ nameEn: `Promo Partner ${stamp}`, nameAr: `شريك ${stamp}`, categoryId: category.id });
    await call("POST", "/api/v1/offers", { token: admin, body: { partnerId: partner.id, titleEn: `Deal ${stamp}`, titleAr: `عرض ${stamp}` } });
    const sleeping = (await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Sleeping ${stamp}`, nameAr: `نائم ${stamp}`, categoryId: category.id } })).body.data;

    // The dropdown: active partners only
    const options = (await call("GET", "/api/v1/promotions/partners", { token: admin })).body.data.items;
    assert.ok(options.some((p) => p.id === partner.id) && !options.some((p) => p.id === sleeping.id));
    expectError(await call("GET", "/api/v1/promotions", { token: limited }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: sleeping.id, startsOn: day(0), endsOn: day(5) } }), 400, "PARTNER_INACTIVE");
    expectError(await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: partner.id, startsOn: day(5), endsOn: day(1) } }), 400, "PROMOTION_DATES_INVALID");
    expectError(await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: partner.id, startsOn: day(-5), endsOn: day(-1) } }), 400, "PROMOTION_ENDED");

    const live = (await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: partner.id, startsOn: day(0), endsOn: day(10) } })).body.data;
    assert.deepEqual([live.state, live.isActive, live.isShownInApp, live.picture], ["live", true, false, null], "no picture yet: not in the app");
    expectError(await upload(limited, { ownerType: "promotion", ownerId: live.id, purpose: "cover" }, await picture()), 400, "PERMISSION_DENIED");
    const pic = await upload(admin, { ownerType: "promotion", ownerId: live.id, purpose: "cover" }, await picture());
    assert.equal(pic.status, 201, JSON.stringify(pic.body));
    const withPicture = (await call("GET", `/api/v1/promotions/${live.id}`, { token: admin })).body.data;
    assert.deepEqual([withPicture.picture.id, withPicture.isShownInApp], [pic.body.data.id, true]);

    const scheduled = (await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: partner.id, startsOn: day(3), endsOn: day(9) } })).body.data;
    assert.equal(scheduled.state, "scheduled");
    // Made inactive by the super admin, and back
    const off = (await call("PATCH", `/api/v1/promotions/${scheduled.id}`, { token: admin, body: { isActive: false } })).body.data;
    assert.deepEqual([off.state, off.isActive], ["inactive", false]);
    assert.equal((await call("PATCH", `/api/v1/promotions/${scheduled.id}`, { token: admin, body: { isActive: true } })).body.data.state, "scheduled");

    // The day after its end date it becomes inactive by itself (the hourly job)
    const ending = (await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: partner.id, startsOn: day(0), endsOn: day(0) } })).body.data;
    await sql(`UPDATE partner_promotions SET starts_on = CURRENT_DATE - 3, ends_on = CURRENT_DATE - 1 WHERE id = $1`, [ending.id]);
    assert.equal((await call("GET", `/api/v1/promotions/${ending.id}`, { token: admin })).body.data.state, "ended", "ended even before the job");
    await call("POST", "/api/v1/jobs/membership", { token: admin });
    const [row] = await sql(`SELECT status, inactive_reason FROM partner_promotions WHERE id = $1`, [ending.id]);
    assert.deepEqual([row.status, row.inactive_reason], ["inactive", "ended"]);
    expectError(await call("PATCH", `/api/v1/promotions/${ending.id}`, { token: admin, body: { isActive: true } }), 400, "PROMOTION_ENDED");
    assert.equal((await call("PATCH", `/api/v1/promotions/${ending.id}`, { token: admin, body: { endsOn: day(4), isActive: true } })).body.data.state, "live", "a later end date");

    // Tabs and filters
    const mine = (await call("GET", `/api/v1/promotions?partnerId=${partner.id}`, { token: admin })).body.data;
    assert.equal(mine.total, 3);
    assert.deepEqual(mine.items.map((p) => p.state), ["live", "live", "scheduled"], "live first");
    assert.deepEqual((await call("GET", `/api/v1/promotions?partnerId=${partner.id}&state=scheduled`, { token: admin })).body.data.items.map((p) => p.id), [scheduled.id]);

    // Deleted: kept in the database, no longer listed
    assert.equal((await call("DELETE", `/api/v1/promotions/${scheduled.id}`, { token: admin })).status, 200);
    expectError(await call("GET", `/api/v1/promotions/${scheduled.id}`, { token: admin }), 400, "PROMOTION_NOT_FOUND");
    assert.equal((await sql(`SELECT status FROM partner_promotions WHERE id = $1`, [scheduled.id]))[0].status, "removed");
    assert.equal((await call("GET", `/api/v1/promotions?partnerId=${partner.id}`, { token: admin })).body.data.total, 2);
  });

  test("promotions sort by every column", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Sorted ${stamp}`, nameAr: `مرتب ${stamp}` } })).body.data;
    const make = async (name) => {
      const partner = await livePartner({ nameEn: `${name} ${stamp}`, nameAr: `${name} ${stamp}`, categoryId: category.id });
      await call("POST", "/api/v1/offers", { token: admin, body: { partnerId: partner.id, titleEn: `Deal ${name}`, titleAr: `عرض ${name}` } });
      return partner;
    };
    const [a, b] = [await make("Aaa"), await make("Bbb")];
    const first = (await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: b.id, startsOn: day(0), endsOn: day(3) } })).body.data;
    const second = (await call("POST", "/api/v1/promotions", { token: admin, body: { partnerId: a.id, startsOn: day(1), endsOn: day(9) } })).body.data;
    const order = async (sortBy, sortDir) =>
      (await call("GET", `/api/v1/promotions?sortBy=${sortBy}&sortDir=${sortDir}&pageSize=100`, { token: admin })).body.data.items.map((p) => p.id).filter((id) => [first.id, second.id].includes(id));
    assert.deepEqual(await order("partner", "asc"), [second.id, first.id]);
    assert.deepEqual(await order("partner", "desc"), [first.id, second.id]);
    assert.deepEqual(await order("startsOn", "asc"), [first.id, second.id]);
    assert.deepEqual(await order("endsOn", "desc"), [second.id, first.id]);
    assert.deepEqual(await order("state", "asc"), [first.id, second.id], "live before scheduled");
    assert.deepEqual(await order("createdAt", "desc"), [second.id, first.id]);
    assert.equal((await call("GET", "/api/v1/promotions?sortBy=picture&sortDir=asc", { token: admin })).status, 200);
    expectError(await call("GET", "/api/v1/promotions?sortBy=nope", { token: admin }), 400, "VALIDATION_ERROR");
  });

  test("popular locations: add, edit, sort, active / inactive, delete (kept); a branch's optional location", async () => {
    const stamp = Date.now();
    expectError(await call("GET", "/api/v1/locations", { token: limited }), 400, "PERMISSION_DENIED");
    const vendome = (await call("POST", "/api/v1/locations", { token: admin, body: { nameEn: `Place Vendome ${stamp}`, nameAr: `بلاس فاندوم ${stamp}` } })).body.data;
    assert.deepEqual([vendome.isActive, vendome.branchCount, vendome.picture], [true, 0, null]);
    expectError(await call("POST", "/api/v1/locations", { token: admin, body: { nameEn: `place vendome ${stamp}`, nameAr: "x" } }), 400, "LOCATION_ALREADY_EXISTS");
    const pearl = (await call("POST", "/api/v1/locations", { token: admin, body: { nameEn: `A Pearl ${stamp}`, nameAr: `اللؤلؤة ${stamp}` } })).body.data;
    const pic = await upload(admin, { ownerType: "location", ownerId: pearl.id, purpose: "cover" }, await picture(800, 600));
    assert.equal(pic.status, 201, JSON.stringify(pic.body));
    // A branch in it (optional)
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Malls ${stamp}`, nameAr: `مجمعات ${stamp}` } })).body.data;
    const partner = await livePartner({ nameEn: `Shop ${stamp}`, nameAr: `متجر ${stamp}`, categoryId: category.id });
    const hours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots: [{ opens: "09:00", closes: "22:00" }] }));
    const inMall = (await call("POST", `/api/v1/partners/${partner.id}/branches`, { token: admin, body: { nameEn: "In the mall", nameAr: "في المجمع", openingHours: hours, locationId: vendome.id } })).body.data;
    assert.deepEqual(inMall.location, { id: vendome.id, name: `Place Vendome ${stamp}`, isActive: true });
    assert.equal(partner.branches[0].location, null, "none by default");
    await call("POST", "/api/v1/offers", { token: admin, body: { partnerId: partner.id, titleEn: `Mall deal ${stamp}`, titleAr: `عرض ${stamp}` } });
    const options = (await call("GET", "/api/v1/locations/options", { token: admin })).body.data.items;
    assert.ok(options.some((o) => o.id === vendome.id));
    // Sorting: by name, by branches
    const mine = async (sortBy, sortDir) =>
      (await call("GET", `/api/v1/locations?search=${stamp}&sortBy=${sortBy}&sortDir=${sortDir}`, { token: admin })).body.data.items.map((l) => l.id);
    assert.deepEqual(await mine("name", "asc"), [pearl.id, vendome.id]);
    assert.deepEqual(await mine("branches", "desc"), [vendome.id, pearl.id]);
    assert.equal((await call("GET", `/api/v1/locations/${vendome.id}`, { token: admin })).body.data.branchCount, 1);
    // Inactive: not offered for new branches; a branch already in it can't be moved into another inactive one
    const off = (await call("PATCH", `/api/v1/locations/${pearl.id}`, { token: admin, body: { isActive: false } })).body.data;
    assert.equal(off.isActive, false);
    assert.ok(!(await call("GET", "/api/v1/locations/options", { token: admin })).body.data.items.some((o) => o.id === pearl.id));
    expectError(await call("PATCH", `/api/v1/partners/${partner.id}/branches/${inMall.id}`, { token: admin, body: { locationId: pearl.id } }), 400, "LOCATION_INACTIVE");
    // Clearing it
    assert.equal((await call("PATCH", `/api/v1/partners/${partner.id}/branches/${inMall.id}`, { token: admin, body: { locationId: null } })).body.data.location, null);
    // Deleted: kept, no longer listed
    assert.equal((await call("DELETE", `/api/v1/locations/${vendome.id}`, { token: admin })).status, 200);
    expectError(await call("GET", `/api/v1/locations/${vendome.id}`, { token: admin }), 400, "LOCATION_NOT_FOUND");
    assert.equal((await sql(`SELECT status FROM popular_locations WHERE id = $1`, [vendome.id]))[0].status, "removed");
    // Its name can be used again
    assert.equal((await call("POST", "/api/v1/locations", { token: admin, body: { nameEn: `Place Vendome ${stamp}`, nameAr: "x" } })).status, 201);
  });

  test("adding (or reopening) a branch switches its partner on, even one made inactive, so offers can be added", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Switch ${stamp}`, nameAr: `تشغيل ${stamp}` } })).body.data;
    const partner = (await call("POST", "/api/v1/partners", { token: admin, body: { nameEn: `Switch ${stamp}`, nameAr: `تشغيل ${stamp}`, categoryId: category.id } })).body.data;
    const hours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots: [{ opens: "09:00", closes: "22:00" }] }));
    const add = (name) => call("POST", `/api/v1/partners/${partner.id}/branches`, { token: admin, body: { nameEn: name, nameAr: name, openingHours: hours } });
    const first = (await add("First")).body.data;
    // Made inactive by an admin (as old live data was marked), with its branch still open
    await call("DELETE", `/api/v1/partners/${partner.id}`, { token: admin });
    let state = (await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data;
    assert.deepEqual([state.isActive, state.inactiveReason], [false, "manual"]);
    // A new branch switches it on, and offers can be added
    const second = (await add("Second")).body.data;
    assert.equal(second.partnerActivated, true);
    state = (await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data;
    assert.deepEqual([state.isActive, state.inactiveReason, state.isShownInApp], [true, null, false], "active, but not in the app: no offer yet");
    assert.ok((await call("GET", "/api/v1/partners/options", { token: admin })).body.data.some((p) => p.id === partner.id), "in the offer form");
    assert.equal((await call("POST", "/api/v1/offers", { token: admin, body: { partnerId: partner.id, titleEn: `Deal ${stamp}`, titleAr: `عرض ${stamp}` } })).status, 201);
    assert.equal((await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.isShownInApp, true, "in the app with a live offer");
    // Reopening a closed branch does the same
    await call("DELETE", `/api/v1/partners/${partner.id}/branches/${second.id}`, { token: admin });
    await call("DELETE", `/api/v1/partners/${partner.id}`, { token: admin });
    assert.equal((await call("PATCH", `/api/v1/partners/${partner.id}/branches/${second.id}`, { token: admin, body: { isActive: true } })).body.data.isActive, true);
    assert.equal((await call("GET", `/api/v1/partners/${partner.id}`, { token: admin })).body.data.isActive, true);
    assert.ok(first.id);
  });

  test("a member's page: profile with counts, and every tab in pages, newest first", async () => {
    const stamp = Date.now();
    const [m] = await sql(`INSERT INTO members (name, email, status) VALUES ('Page Member', $1, 'active') RETURNING id`, [`page.${stamp}@example.com`]);
    await sql(`INSERT INTO member_sign_ins (member_id, method, success, email_attempted) SELECT $1, 'password', true, 'x' FROM generate_series(1, 3)`, [m.id]);
    await sql(`INSERT INTO member_recent_searches (member_id, query, query_key) VALUES ($1, 'pizza', 'pizza')`, [m.id]);
    const profile = (await call("GET", `/api/v1/members/${m.id}/profile`, { token: admin })).body.data;
    assert.deepEqual([profile.member.name, profile.counts.signIns, profile.counts.searches, profile.counts.redemptions, profile.totalSaved], ["Page Member", 3, 1, 0, 0]);
    assert.ok("card" in profile && "notificationsOff" in profile);
    const signIns = (await call("GET", `/api/v1/members/${m.id}/history/signIns?pageSize=2`, { token: admin })).body.data;
    assert.deepEqual([signIns.total, signIns.items.length, signIns.hasMore, signIns.items[0].method], [3, 2, true, "password"]);
    const sections = ["redemptions", "memberships", "requests", "interests", "likedOffers", "likedBranches", "likedPartners", "devices", "sessions", "notifications", "searches", "activity", "scans", "applications", "cardRequests"];
    for (const section of sections) {
      const res = await call("GET", `/api/v1/members/${m.id}/history/${section}`, { token: admin });
      assert.equal(res.body.success, true, `${section}: ${JSON.stringify(res.body)}`);
    }
    expectError(await call("GET", `/api/v1/members/${m.id}/history/nope`, { token: admin }), 400, "SECTION_NOT_FOUND");
    expectError(await call("GET", "/api/v1/members/00000000-0000-0000-0000-000000000000/profile", { token: admin }), 400, "MEMBER_NOT_FOUND");
  });

  test("card type priority: 1 = the highest; new ones last or at a chosen place; moving one shifts the ones between", async () => {
    const stamp = Date.now();
    const order = async () => (await call("GET", "/api/v1/card-types", { token: admin })).body.data.sort((a, b) => a.priority - b.priority);
    const before = await order();
    const all = async () => (await sql(`SELECT id, priority FROM card_types ORDER BY priority`)).map((r) => r.priority);
    // Unique and without gaps, 1 = the highest (inactive card types count too)
    let priorities = await all();
    assert.deepEqual(priorities, priorities.map((_, i) => i + 1));
    const top = (await call("POST", "/api/v1/card-types", { token: admin, body: { nameEn: `Top ${stamp}`, nameAr: "أعلى", isFree: true } })).body.data;
    assert.equal(top.priority, priorities.length + 1, "a new card type goes last (the lowest)");
    const lowest = (await sql(`SELECT id FROM card_types WHERE priority = 2`))[0].id;
    const second = (await call("POST", "/api/v1/card-types", { token: admin, body: { nameEn: `Second ${stamp}`, nameAr: "ثاني", isFree: true, priority: 2 } })).body.data;
    assert.equal(second.priority, 2);
    priorities = await all();
    assert.deepEqual(priorities, priorities.map((_, i) => i + 1), "still without gaps");
    assert.equal((await sql(`SELECT priority FROM card_types WHERE id = $1`, [lowest]))[0].priority, 3, "the old second moved down one place");
    // To 1 (the top): the ones above it move down by one
    const first = (await sql(`SELECT id FROM card_types WHERE priority = 1`))[0].id;
    await call("PATCH", `/api/v1/card-types/${top.id}`, { token: admin, body: { priority: 1 } });
    assert.deepEqual((await sql(`SELECT id FROM card_types WHERE priority <= 3 ORDER BY priority`)).map((r) => r.id), [top.id, first, second.id]);
    // Past the last: becomes the last
    await call("PATCH", `/api/v1/card-types/${top.id}`, { token: admin, body: { priority: 999 } });
    priorities = await all();
    assert.deepEqual(priorities, priorities.map((_, i) => i + 1));
    assert.equal((await sql(`SELECT priority FROM card_types WHERE id = $1`, [top.id]))[0].priority, priorities.length);
    assert.ok(before.length > 0);
    expectError(await call("PATCH", `/api/v1/card-types/${top.id}`, { token: admin, body: { priority: 0 } }), 400, "VALIDATION_ERROR");
    for (const t of [top, second]) await call("DELETE", `/api/v1/card-types/${t.id}`, { token: admin });
  });

  test("card types drag and drop / up and down: the active ones get 1, 2, 3... in the new order, inactive ones after", async () => {
    const active = (await call("GET", "/api/v1/card-types", { token: admin })).body.data;
    const ids = active.map((c) => c.id);
    const flipped = [...ids].reverse();
    const saved = await call("PUT", "/api/v1/card-types/order", { token: admin, body: { ids: flipped } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const now = (await call("GET", "/api/v1/card-types", { token: admin })).body.data;
    assert.deepEqual(now.map((c) => c.id), flipped, "listed by priority, 1 on top");
    assert.deepEqual(now.map((c) => c.priority), flipped.map((_, i) => i + 1));
    const inactiveMin = (await sql(`SELECT min(priority)::int AS n FROM card_types WHERE NOT is_active`))[0].n;
    assert.ok(inactiveMin === null || inactiveMin > flipped.length, "inactive ones after the active ones");
    expectError(await call("PUT", "/api/v1/card-types/order", { token: admin, body: { ids: ids.slice(1) } }), 400, "CARD_TYPES_ORDER_INVALID");
    expectError(await call("PUT", "/api/v1/card-types/order", { token: limited, body: { ids } }), 400, "PERMISSION_DENIED");
    // Back as it was
    await call("PUT", "/api/v1/card-types/order", { token: admin, body: { ids } });
  });

  test("offers: each card type its own discount (a percent or the price to pay); the others aren't included", async () => {
    const stamp = Date.now();
    const category = (await call("POST", "/api/v1/categories", { token: admin, body: { nameEn: `Priced ${stamp}`, nameAr: `أسعار ${stamp}` } })).body.data;
    const partner = await livePartner({ nameEn: `Priced ${stamp}`, nameAr: `أسعار ${stamp}`, categoryId: category.id });
    const base = { partnerId: partner.id, titleEn: `Dinner ${stamp}`, titleAr: `عشاء ${stamp}` };
    const offer = (
      await call("POST", "/api/v1/offers", {
        token: admin,
        body: {
          ...base,
          originalPrice: 100,
          cardPrices: [
            { cardType: "vip", discountKind: "percent", discountPercent: 50 },
            { cardType: "premium", discountKind: "price", offerPrice: 70 },
          ],
        },
      })
    ).body.data;
    const byKey = Object.fromEntries(offer.cardPrices.map((p) => [p.cardType.key, p]));
    assert.deepEqual([byKey.vip.offerPrice, byKey.vip.discountPercent, byKey.vip.discountKind, byKey.vip.savings], [50, 50, "percent", 50]);
    assert.deepEqual([byKey.premium.offerPrice, byKey.premium.discountPercent, byKey.premium.discountKind], [70, 30, "price"]);
    assert.equal(byKey.free, undefined, "not ticked: not included");
    assert.equal(offer.offerPrice, 50, "the offer's price is the best one");
    // A new original price: each kept the way it was entered (percent re-worked, price kept)
    const repriced = (await call("PATCH", `/api/v1/offers/${offer.id}`, { token: admin, body: { originalPrice: 200 } })).body.data;
    const again = Object.fromEntries(repriced.cardPrices.map((p) => [p.cardType.key, p]));
    assert.deepEqual([again.vip.offerPrice, again.premium.offerPrice, again.premium.discountPercent], [100, 70, 65]);
    // Taking a card type off: kept in the database, switched off
    const only = (await call("PATCH", `/api/v1/offers/${offer.id}`, { token: admin, body: { cardPrices: [{ cardType: "vip", discountKind: "percent", discountPercent: 10 }] } })).body.data;
    assert.deepEqual(only.cardPrices.map((p) => [p.cardType.key, p.offerPrice]), [["vip", 180]]);
    assert.deepEqual((await sql(`SELECT is_active FROM offer_card_prices WHERE offer_id = $1 AND card_type_key = 'premium'`, [offer.id]))[0], { is_active: false });
    // Rules
    const bad = (cardPrices, extra = {}) => call("POST", "/api/v1/offers", { token: admin, body: { ...base, originalPrice: 100, cardPrices, ...extra } });
    expectError(await bad([]), 400, "VALIDATION_ERROR");
    expectError(await bad([{ cardType: "vip", discountKind: "price", offerPrice: 150 }]), 400, "OFFER_PRICE_ABOVE_ORIGINAL");
    expectError(await bad([{ cardType: "vip", discountKind: "percent", discountPercent: 120 }]), 400, "VALIDATION_ERROR");
    expectError(await bad([{ cardType: "vip", discountKind: "percent" }]), 400, "OFFER_CARD_PRICE_REQUIRED");
    expectError(await bad([{ cardType: "nope-card", discountKind: "percent", discountPercent: 5 }]), 400, "CARD_TYPE_NOT_FOUND");
    // Without prices ("Buy 1 get 1"): only which card types
    const noPrice = (await bad([{ cardType: "vip", discountKind: "percent" }], { originalPrice: null })).body.data;
    assert.deepEqual(noPrice.cardPrices.map((p) => [p.cardType.key, p.offerPrice]), [["vip", null]]);
    // The older single price (no cardPrices): every active card type at it
    const single = (await call("POST", "/api/v1/offers", { token: admin, body: { ...base, originalPrice: 80, offerPrice: 60 } })).body.data;
    const activeKeys = (await call("GET", "/api/v1/card-types", { token: admin })).body.data.map((c) => c.key);
    assert.deepEqual(single.cardPrices.map((p) => p.cardType.key).sort(), [...activeKeys].sort());
    assert.ok(single.cardPrices.every((p) => p.offerPrice === 60 && p.discountPercent === 25));
  });
});
