import { requirePermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import { changeUser, getUsers, inviteUser } from "./users.service";
import { createUserBody, listUsersQuery, updateUserBody } from "./users.validation";

// GET /api/v1/users?page&pageSize&search&roleId&status
export const list = route(
  async ({ req, locale }) => ok(await getUsers(parseQuery(req, listUsersQuery), locale)),
  { permission: "users.view" },
);

// POST /api/v1/users  { name, email, roleId }  -> invited admin
export const create = route(
  async ({ req, locale }) => {
    const body = await parseBody(req, createUserBody, { email: "INVALID_EMAIL" });
    return created(await inviteUser(body, locale));
  },
  { permission: "users.create" },
);

// PATCH /api/v1/users/:id  { status?, roleId? }
export const update = route<{ id: string }>(async ({ req, params, locale, user }) => {
  const body = await parseBody(req, updateUserBody);
  // Suspending and changing roles are separate permissions
  if (body.status) requirePermission(user, "users.suspend");
  if (body.roleId) requirePermission(user, "users.edit");
  return ok(await changeUser(user.id, params.id, body, locale));
});
