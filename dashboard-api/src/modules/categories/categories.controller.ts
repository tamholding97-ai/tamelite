import { ok, created } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { addCategory, editCategory, getCategories, getCategoryIcons, getTopScreens, reorderCategories } from "./categories.service";
import { createCategoryBody, reorderCategoriesBody, updateCategoryBody } from "./categories.validation";

const manage = { permission: "categories.manage" };

// GET /api/v1/categories  -> { plans, items } (the whole tree, depth-first, with effective plans and 30-day usage)
export const list = route(async ({ locale }) => ok(await getCategories(locale)), { permission: "members.view" });

// POST /api/v1/categories  { parentId?, nameEn, nameAr, descriptionEn?, descriptionAr?, icon?, isActive?, restricted?, cardTypes? }
export const create = route(async ({ req, user, locale }) => created(await addCategory(await parseBody(req, createCategoryBody), user.id, locale)), manage);

// PATCH /api/v1/categories/:id  { parentId?, nameEn?, nameAr?, descriptionEn?, descriptionAr?, icon?, isActive?, restricted?, cardTypes? }
export const update = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await editCategory(params.id, await parseBody(req, updateCategoryBody), user.id, locale)),
  manage,
);

// DELETE /api/v1/categories/:id  -> made inactive (never removed); its children are hidden with it
export const remove = route<{ id: string }>(
  async ({ params, user, locale }) => ok(await editCategory(params.id, { isActive: false }, user.id, locale)),
  manage,
);

// POST /api/v1/categories/reorder  { parentId, ids }  -> the new order of one parent's children
export const reorder = route(async ({ req, locale }) => {
  const body = await parseBody(req, reorderCategoriesBody);
  return ok(await reorderCategories(body.parentId, body.ids, locale));
}, manage);

// GET /api/v1/categories/icons  -> { defaultKey, icons: [{ key, label, svg }] } (for main categories)
export const icons = route(async () => ok(getCategoryIcons()), { permission: "members.view" });

// GET /api/v1/categories/screens  -> the app screens members opened most (30 days)
export const screens = route(async () => ok(await getTopScreens()), { permission: "members.view" });
