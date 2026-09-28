import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addRole, deleteRole, editRole, getRoles } from "./roles.service";
import { createRoleBody, listRolesQuery, updateRoleBody } from "./roles.validation";

// GET /api/v1/roles?status=active|inactive  (both when left out; deleted roles never)
export const list = route(async ({ req, locale }) => ok(await getRoles(locale, parseQuery(req, listRolesQuery).status)), {
  permission: "roles.view",
});

// POST /api/v1/roles  { nameEn, nameAr, descriptionEn?, descriptionAr?, isActive?, copyPermissionsFrom? }
export const create = route(async ({ req, user, locale }) => created(await addRole(await parseBody(req, createRoleBody), user.id, locale)), {
  permission: "roles.manage",
});

// PATCH /api/v1/roles/:id  { nameEn?, nameAr?, descriptionEn?, descriptionAr?, isActive? }
export const update = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await editRole(params.id, await parseBody(req, updateRoleBody), user.id, locale)),
  { permission: "roles.manage" },
);

// DELETE /api/v1/roles/:id  -> hidden, kept in the database (only when no admin has the role)
export const remove = route<{ id: string }>(async ({ params, user }) => ok(await deleteRole(params.id, user.id)), {
  permission: "roles.manage",
});
