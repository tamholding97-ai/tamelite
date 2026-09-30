import { resolveMapLink } from "@/lib/map-links";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { addBranch, editBranch, getBranches } from "./branches.service";
import { createBranchBody, resolveMapLinkBody, updateBranchBody } from "./branches.validation";

const manage = { permission: "partners.manage" };

// GET /api/v1/partners/:id/branches  -> every branch (active and inactive), in order
export const list = route<{ id: string }>(async ({ params, locale }) => ok(await getBranches(params.id, locale)), manage);

// POST /api/v1/partners/:id/branches  { nameEn, nameAr, addressEn?, addressAr?, latitude?, longitude?, phones?: [..up to 5],
//   email?, openingHours?: [{ day: 1-7 (Monday first), slots: [{ opens: "HH:MM", closes: "HH:MM" }] }] x7 | null, categoryId?, isActive? }
// categoryId: the partner's category (default) or a sub-category of it
export const create = route<{ id: string }>(
  async ({ req, params, user, locale }) => created(await addBranch(params.id, await parseBody(req, createBranchBody), user.id, locale)),
  manage,
);

// PATCH /api/v1/partners/:id/branches/:branchId  (any of the same fields; latitude and longitude together)
export const update = route<{ id: string; branchId: string }>(
  async ({ req, params, user, locale }) => ok(await editBranch(params.id, params.branchId, await parseBody(req, updateBranchBody), user.id, locale)),
  manage,
);

// DELETE /api/v1/partners/:id/branches/:branchId  -> inactive (kept)
export const remove = route<{ id: string; branchId: string }>(
  async ({ params, user, locale }) => ok(await editBranch(params.id, params.branchId, { isActive: false }, user.id, locale)),
  manage,
);

// POST /api/v1/maps/resolve  { url }  -> { latitude, longitude } from a Google Maps link (short links too)
export const resolve = route(async ({ req }) => ok(await resolveMapLink((await parseBody(req, resolveMapLinkBody)).url)), manage);
