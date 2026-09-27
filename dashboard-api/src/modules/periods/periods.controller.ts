import { parseBody, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import { addPeriod, editPeriod, getPeriods } from "./periods.service";
import { createPeriodBody, updatePeriodBody } from "./periods.validation";

// GET /api/v1/periods  -> every period (active, inactive and the system "none"), for names and forms
export const list = route(async ({ locale }) => ok(await getPeriods(locale)));

// POST /api/v1/periods  { nameEn, nameAr, months (null = never ends), key?, isActive?, sortOrder? }
export const create = route(async ({ req, user, locale }) => created(await addPeriod(await parseBody(req, createPeriodBody), user.id, locale)), {
  permission: "cardTypes.manage",
});

// PATCH /api/v1/periods/:key  { nameEn?, nameAr?, months?, isActive?, sortOrder? }
export const update = route<{ key: string }>(
  async ({ req, params, user, locale }) => ok(await editPeriod(params.key, await parseBody(req, updatePeriodBody), user.id, locale)),
  { permission: "cardTypes.manage" },
);

// DELETE /api/v1/periods/:key  -> made inactive (never removed)
export const remove = route<{ key: string }>(async ({ params, user, locale }) => ok(await editPeriod(params.key, { isActive: false }, user.id, locale)), {
  permission: "cardTypes.manage",
});
