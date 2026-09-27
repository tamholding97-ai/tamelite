import { z } from "zod";

const name = z.string().trim().min(1, "Name is required").max(40);
// Length in months (1 month .. 10 years); null = never ends
const months = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().int().min(1).max(120).nullable());

export const createPeriodBody = z.object({
  // Optional: derived from the length ("6_months", "2_years") or the English name
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "Use lowercase letters, numbers, - or _")
    .optional(),
  nameEn: name,
  nameAr: name,
  months,
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10_000).optional(),
});

export const updatePeriodBody = z
  .object({ nameEn: name, nameAr: name, months, isActive: z.boolean(), sortOrder: z.coerce.number().int().min(0).max(10_000) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type CreatePeriodBody = z.infer<typeof createPeriodBody>;
export type UpdatePeriodBody = z.infer<typeof updatePeriodBody>;
