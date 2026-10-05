import { hasPermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import {
  addBenefit,
  addCardType,
  deactivateCardType,
  editBenefit,
  editCardType,
  getCardTypes,
  getSubscriptionPlans,
} from "./card-types.service";
import { createBenefitBody, createCardTypeBody, listCardTypesQuery, updateBenefitBody, updateCardTypeBody } from "./card-types.validation";

// GET /api/v1/card-types[?includeInactive=true]
// Any signed-in admin (the add-card-request form needs the list); inactive ones only for managers.
export const list = route(async ({ req, locale, user }) => {
  const { includeInactive } = parseQuery(req, listCardTypesQuery);
  return ok(await getCardTypes(locale, includeInactive && hasPermission(user, "cardTypes.manage")));
});

// POST /api/v1/card-types
// { nameEn, nameAr, isFree?, prices: [{ periodKey, price, discountPercent }], taglineEn?, taglineAr?, descriptionEn?,
//   descriptionAr?, icon?, cardColor?, isPopular?, isActive?, key?, sortOrder?, priority? }
export const create = route(async ({ req, locale, user }) => created(await addCardType(await parseBody(req, createCardTypeBody), user.id, locale)), {
  permission: "cardTypes.manage",
});

// PATCH /api/v1/card-types/:id  (any of the create fields except key)
export const update = route<{ id: string }>(
  async ({ req, params, locale, user }) => ok(await editCardType(params.id, await parseBody(req, updateCardTypeBody), user.id, locale)),
  { permission: "cardTypes.manage" },
);

// DELETE /api/v1/card-types/:id  -> the card type is made inactive (never removed)
export const remove = route<{ id: string }>(async ({ params, locale }) => ok(await deactivateCardType(params.id, locale)), {
  permission: "cardTypes.manage",
});

// GET /api/v1/subscription-plans  -> active card types with details, benefits and member counts
export const plans = route(async ({ locale, user }) => ok(await getSubscriptionPlans(locale, hasPermission(user, "cardTypes.manage"))), {
  permission: "members.view",
});

// POST /api/v1/card-types/:id/benefits  { icon?, titleEn, titleAr, detailEn?, detailAr? }
export const createBenefit = route<{ id: string }>(
  async ({ req, params, locale, user }) => created(await addBenefit(params.id, await parseBody(req, createBenefitBody), user.id, locale)),
  { permission: "cardTypes.manage" },
);

// PATCH /api/v1/card-type-benefits/:id  { icon?, titleEn?, titleAr?, detailEn?, detailAr?, isActive?, sortOrder? }
export const updateBenefit = route<{ id: string }>(
  async ({ req, params, locale, user }) => ok(await editBenefit(params.id, await parseBody(req, updateBenefitBody), user.id, locale)),
  { permission: "cardTypes.manage" },
);
