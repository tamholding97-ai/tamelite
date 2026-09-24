import { z } from "zod";
import { optionalQuery } from "@/utils/validation";

const name = z.string().trim().min(1, "Name is required").max(60);
const description = z.string().trim().max(300);
const price = z.coerce.number().min(0, "Price can't be negative").max(100_000);

export const listCardTypesQuery = z.object({
  includeInactive: optionalQuery(z.enum(["true", "false"])).transform((v) => v === "true"),
});

export const createCardTypeBody = z.object({
  // Optional: derived from the English name when left out. Can't be changed later.
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "Use lowercase letters, numbers, - or _")
    .optional(),
  nameEn: name,
  nameAr: name,
  descriptionEn: description.default(""),
  descriptionAr: description.default(""),
  price: price.default(0),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10_000).optional(),
});

export const updateCardTypeBody = z
  .object({
    nameEn: name,
    nameAr: name,
    descriptionEn: description,
    descriptionAr: description,
    price,
    isActive: z.boolean(),
    sortOrder: z.coerce.number().int().min(0).max(10_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type CreateCardTypeBody = z.infer<typeof createCardTypeBody>;
export type UpdateCardTypeBody = z.infer<typeof updateCardTypeBody>;
