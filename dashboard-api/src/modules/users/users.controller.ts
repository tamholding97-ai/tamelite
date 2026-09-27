import { requirePermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import { addUser, changeUser, getUsers, inviteUser, resendInvite, setAdminPassword } from "./users.service";
import { addUserBody, createUserBody, listUsersQuery, setUserPasswordBody, updateUserBody } from "./users.validation";

// GET /api/v1/users?page&pageSize&search&roleId&status
export const list = route(
  async ({ req, locale }) => ok(await getUsers(parseQuery(req, listUsersQuery), locale)),
  { permission: "users.view" },
);

// POST /api/v1/users  { name, email, roleId }  -> invited admin, emailed a link to set their password
// (+ inviteDelivery: whether the email went out)
export const create = route(
  async ({ req, locale, user }) => {
    const body = await parseBody(req, createUserBody, { email: "INVALID_EMAIL" });
    return created(await inviteUser(body, { id: user.id, name: user.name }, locale));
  },
  { permission: "users.create" },
);

// POST /api/v1/users/add  { name, email, roleId, password }  -> active admin (201), nothing emailed.
// Super admin only by default (users.addDirect).
export const add = route(
  async ({ req, locale }) => created(await addUser(await parseBody(req, addUserBody, { email: "INVALID_EMAIL", password: "WEAK_PASSWORD" }), locale)),
  { permission: "users.addDirect" },
);

// POST /api/v1/users/:id/password  { password }  -> that admin's new password; they're signed out everywhere.
// Super admin only by default (users.addDirect); not for your own account.
export const setPassword = route<{ id: string }>(
  async ({ req, params, locale, user }) =>
    ok(await setAdminPassword(user.id, params.id, await parseBody(req, setUserPasswordBody, { password: "WEAK_PASSWORD" }), locale)),
  { permission: "users.addDirect" },
);

// POST /api/v1/users/:id/invite  -> a new invite link for an admin who hasn't accepted yet
export const reinvite = route<{ id: string }>(
  async ({ params, locale, user }) => ok(await resendInvite(params.id, { id: user.id, name: user.name }, locale)),
  { permission: "users.create" },
);

// PATCH /api/v1/users/:id  { status?, roleId?, name?, email? }
export const update = route<{ id: string }>(async ({ req, params, locale, user }) => {
  const body = await parseBody(req, updateUserBody, { email: "INVALID_EMAIL" });
  // Suspending is its own permission; role, name and email changes need users.edit
  if (body.status) requirePermission(user, "users.suspend");
  if (body.roleId || body.name || body.email) requirePermission(user, "users.edit");
  return ok(await changeUser({ id: user.id, name: user.name }, params.id, body, locale));
});
