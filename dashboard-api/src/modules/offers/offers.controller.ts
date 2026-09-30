import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addOffer, editOffer, getOffers } from "./offers.service";
import { createOfferBody, listOffersQuery, updateOfferBody } from "./offers.validation";

const manage = { permission: "offers.manage" };

// GET /api/v1/offers?status=active|inactive&search=&categoryId=&partnerId=&branchId=&page=&pageSize=&sortBy=&sortDir=
//   -> { items, total, page, pageSize, counts: { active, inactive } }
export const list = route(async ({ req, locale }) => ok(await getOffers(parseQuery(req, listOffersQuery), locale)), manage);

// POST /api/v1/offers  { partnerId, titleEn, titleAr, descriptionEn?, descriptionAr?, termsEn?: [points], termsAr?: [points],
//                        originalPrice?, offerPrice?, currency?, validFrom?, validTo?, isActive?,
//                        allBranches? (default true), branchIds? (when not all branches) }
export const create = route(async ({ req, user, locale }) => created(await addOffer(await parseBody(req, createOfferBody), user.id, locale)), manage);

// PATCH /api/v1/offers/:id  (any of the same fields)
export const update = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await editOffer(params.id, await parseBody(req, updateOfferBody), user.id, locale)),
  manage,
);

// DELETE /api/v1/offers/:id  -> inactive (kept; members who liked it see it as no longer available)
export const remove = route<{ id: string }>(async ({ params, user, locale }) => ok(await editOffer(params.id, { isActive: false }, user.id, locale)), manage);
