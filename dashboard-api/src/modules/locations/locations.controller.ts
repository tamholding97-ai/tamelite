import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addLocation, editLocation, getLocation, getLocationBranches, getLocationOptions, getLocations, removeLocation } from "./locations.service";
import { createLocationBody, listLocationsQuery, updateLocationBody } from "./locations.validation";

const manage = { permission: "locations.manage" };

// GET /api/v1/locations?status=active|inactive&search=&page=&pageSize=&sortBy=name|branches|createdAt|updatedAt&sortDir=asc|desc
//   -> { items, total, page, pageSize, counts: { active, inactive } }
export const list = route(async ({ req, locale }) => ok(await getLocations(parseQuery(req, listLocationsQuery), locale)), manage);

// GET /api/v1/locations/options -> { items: [{ id, name }] }   the active ones: the branch form's dropdown
export const options = route(async ({ locale }) => ok(await getLocationOptions(locale)), { permission: "partners.manage" });

// POST /api/v1/locations  { nameEn, nameAr, isActive? }
// Its picture (optional): POST /api/v1/attachments (ownerType=location, ownerId, purpose=cover)
export const create = route(async ({ req, user, locale }) => created(await addLocation(await parseBody(req, createLocationBody), user.id, locale)), manage);

// GET /api/v1/locations/:id
export const detail = route<{ id: string }>(async ({ params, locale }) => ok(await getLocation(params.id, locale)), manage);

// GET /api/v1/locations/:id/branches
//   -> { partners: [{ id, name, logo, isActive, branches: [{ id, name, address, category, isActive, phones, latitude, longitude, liveOffers }] }],
//        totals: { partners, branches, activeBranches, liveOffers } }
export const branches = route<{ id: string }>(async ({ params, locale }) => ok(await getLocationBranches(params.id, locale)), manage);

// PATCH /api/v1/locations/:id  { nameEn?, nameAr?, isActive? }
export const update = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await editLocation(params.id, await parseBody(req, updateLocationBody), user.id, locale)),
  manage,
);

// DELETE /api/v1/locations/:id -> removed (kept in the database)
export const remove = route<{ id: string }>(async ({ params, user }) => ok(await removeLocation(params.id, user.id)), manage);
