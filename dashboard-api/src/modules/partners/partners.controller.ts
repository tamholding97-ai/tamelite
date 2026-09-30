import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addPartner, editPartner, getPartner, getPartnerOptions, getPartners } from "./partners.service";
import { createPartnerBody, listPartnersQuery, updatePartnerBody } from "./partners.validation";

const manage = { permission: "partners.manage" };

// GET /api/v1/partners?status=&name=&categoryId=&branch=&phone=&email=&page=&pageSize=&sortBy=&sortDir=
//   -> { items, total, page, pageSize, counts }
export const list = route(async ({ req, locale }) => ok(await getPartners(parseQuery(req, listPartnersQuery), locale)), manage);

// GET /api/v1/partners/options  -> active partners with their active branches, to choose on an offer
export const options = route(async ({ locale }) => ok(await getPartnerOptions(locale)), { permission: "offers.manage" });

// GET /api/v1/partners/:id  -> the partner, its branches (active and inactive), logo, cover and counts
export const detail = route<{ id: string }>(async ({ params, locale }) => ok(await getPartner(params.id, locale)), manage);

// POST /api/v1/partners  { nameEn, nameAr, categoryId, phone?, email?, isActive? }  (places: /partners/:id/branches)
export const create = route(async ({ req, user, locale }) => created(await addPartner(await parseBody(req, createPartnerBody), user.id, locale)), manage);

// PATCH /api/v1/partners/:id  { nameEn?, nameAr?, categoryId?, phone?, email?, isActive? }
export const update = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await editPartner(params.id, await parseBody(req, updatePartnerBody), user.id, locale)),
  manage,
);

// DELETE /api/v1/partners/:id  -> inactive (kept); its offers are hidden in the app
export const remove = route<{ id: string }>(async ({ params, user, locale }) => ok(await editPartner(params.id, { isActive: false }, user.id, locale)), manage);
