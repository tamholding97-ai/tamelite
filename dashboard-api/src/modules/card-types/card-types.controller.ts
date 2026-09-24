import { hasPermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import { addCardType, editCardType, getCardTypes, removeCardType } from "./card-types.service";
import { createCardTypeBody, listCardTypesQuery, updateCardTypeBody } from "./card-types.validation";

// GET /api/v1/card-types[?includeInactive=true]
// Any signed-in admin (the add-card-request form needs the list); inactive ones only for managers.
export const list = route(async ({ req, locale, user }) => {
  const { includeInactive } = parseQuery(req, listCardTypesQuery);
  return ok(await getCardTypes(locale, includeInactive && hasPermission(user, "cardTypes.manage")));
});

// POST /api/v1/card-types  { nameEn, nameAr, price?, descriptionEn?, descriptionAr?, isActive?, key?, sortOrder? }
export const create = route(async ({ req, locale }) => created(await addCardType(await parseBody(req, createCardTypeBody), locale)), {
  permission: "cardTypes.manage",
});

// PATCH /api/v1/card-types/:id  (any of the create fields except key)
export const update = route<{ id: string }>(
  async ({ req, params, locale }) => ok(await editCardType(params.id, await parseBody(req, updateCardTypeBody), locale)),
  { permission: "cardTypes.manage" },
);

// DELETE /api/v1/card-types/:id  (refused while members or requests use it)
export const remove = route<{ id: string }>(async ({ params }) => ok(await removeCardType(params.id)), {
  permission: "cardTypes.manage",
});
