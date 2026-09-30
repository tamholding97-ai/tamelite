import { z } from "zod";

const name = z.string().trim().min(1, "Name is required").max(80);
const description = z.string().trim().max(500);
const parentId = z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable());
const iconKey = z.preprocess((v) => (v === "" || v === "auto" ? null : v), z.string().trim().max(40).nullable());
const cardTypes = z.array(z.string().trim().toLowerCase().min(1).max(40)).max(50);

// Access: restricted = false -> the same plans as the parent (every plan at the top);
// restricted = true -> only `cardTypes`, which must all be open on the parent.
export const createCategoryBody = z.object({
  parentId: parentId.default(null),
  nameEn: name,
  nameAr: name,
  descriptionEn: description.default(""),
  descriptionAr: description.default(""),
  icon: z.string().trim().max(16).default(""),
  isActive: z.boolean().default(true),
  restricted: z.boolean().default(false),
  cardTypes: cardTypes.default([]),
  // Kept for older clients and ignored: only main categories have sub-categories
  allowsChildren: z.boolean().default(false),
  // Main categories: an icon from GET /categories/icons; left out or null = chosen from the name
  iconKey: iconKey.default(null),
});

export const updateCategoryBody = z
  .object({
    parentId,
    nameEn: name,
    nameAr: name,
    descriptionEn: description,
    descriptionAr: description,
    icon: z.string().trim().max(16),
    isActive: z.boolean(),
    restricted: z.boolean(),
    cardTypes,
    allowsChildren: z.boolean(),
    // null = automatic again (chosen from the name)
    iconKey,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

// The new order of one parent's children (every child, once)
export const reorderCategoriesBody = z.object({
  parentId: parentId.default(null),
  ids: z.array(z.string().uuid()).min(1).max(500),
});

export type CreateCategoryBody = z.infer<typeof createCategoryBody>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBody>;
