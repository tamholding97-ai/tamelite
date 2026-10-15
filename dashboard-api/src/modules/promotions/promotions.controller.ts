import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addPromotion, editPromotion, getPromotion, getPromotionPartners, getPromotions, removePromotion } from "./promotions.service";
import { createPromotionBody, listPromotionsQuery, updatePromotionBody } from "./promotions.validation";

const manage = { permission: "promotions.manage" };

// GET /api/v1/promotions?state=live|scheduled|ended|inactive&partnerId=<id>|other&page=&pageSize=
//   &sortBy=partner|picture|startsOn|endsOn|state|createdAt|updatedAt&sortDir=asc|desc
//   -> { items, total, page, pageSize, counts: { live, scheduled, ended, inactive } }
export const list = route(async ({ req, locale }) => ok(await getPromotions(parseQuery(req, listPromotionsQuery), locale)), manage);

// GET /api/v1/promotions/partners -> { items: [{ id, name }] }   the active partners (the add form's dropdown)
export const partners = route(async ({ locale }) => ok(await getPromotionPartners(locale)), manage);

// POST /api/v1/promotions  { partnerId, startsOn, endsOn, isActive? }   partnerId null = "Other": with titleEn, titleAr, linkUrl?
// Then upload its picture: POST /api/v1/attachments (ownerType=promotion, ownerId, purpose=cover)
export const create = route(async ({ req, user, locale }) => created(await addPromotion(await parseBody(req, createPromotionBody), user.id, locale)), manage);

// GET /api/v1/promotions/:id
export const detail = route<{ id: string }>(async ({ params, locale }) => ok(await getPromotion(params.id, locale)), manage);

// PATCH /api/v1/promotions/:id  { partnerId?, titleEn?, titleAr?, linkUrl?, startsOn?, endsOn?, isActive? }   isActive: false = made inactive by the super admin
export const update = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await editPromotion(params.id, await parseBody(req, updatePromotionBody), user.id, locale)),
  manage,
);

// DELETE /api/v1/promotions/:id -> removed (kept in the database, no longer listed)
export const remove = route<{ id: string }>(async ({ params, user }) => ok(await removePromotion(params.id, user.id)), manage);
