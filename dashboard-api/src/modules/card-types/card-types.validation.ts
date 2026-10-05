import { z } from "zod";
import { optionalQuery } from "@/utils/validation";

const name = z.string().trim().min(1, "Name is required").max(60);
const description = z.string().trim().max(600);
const tagline = z.string().trim().max(80);
const price = z.coerce.number().min(0, "Price can't be negative").max(100_000);
const icon = z.string().trim().max(16);
const cardColor = z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/, "Use a colour like #11718C");

// The periods a paid card is offered for, each with its actual price and discount (the discounted
// price is worked out). The list is the whole offer: periods left out are no longer offered.
const prices = z
  .array(
    z.object({
      periodKey: z.string().trim().min(1).max(40),
      price: z.coerce.number().min(0, "Price can't be negative").max(1_000_000),
      discountPercent: z.coerce.number().min(0, "Discount can't be negative").max(100, "Discount can't be more than 100%").default(0),
    }),
  )
  .max(50)
  .refine((list) => new Set(list.map((p) => p.periodKey)).size === list.length, "Each period only once");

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
  taglineEn: tagline.default(""),
  taglineAr: tagline.default(""),
  descriptionEn: description.default(""),
  descriptionAr: description.default(""),
  // Free cards have no period and no price; paid ones need at least one period with a price
  isFree: z.boolean().default(false),
  prices: prices.default([]),
  price: price.optional(),
  icon: icon.default(""),
  cardColor: cardColor.default("#11718C"),
  isPopular: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10_000).optional(),
  // Which card is higher (1 = the highest, at the top); default: the last (the lowest)
  priority: z.coerce.number().int().min(1).max(1_000).optional(),
});

export const updateCardTypeBody = z
  .object({
    nameEn: name,
    nameAr: name,
    taglineEn: tagline,
    taglineAr: tagline,
    descriptionEn: description,
    descriptionAr: description,
    price,
    isFree: z.boolean(),
    prices,
    icon,
    cardColor,
    isPopular: z.boolean(),
    isActive: z.boolean(),
    sortOrder: z.coerce.number().int().min(0).max(10_000),
    priority: z.coerce.number().int().min(1).max(1_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

// Benefits of a plan (card type)
const benefitTitle = z.string().trim().min(1, "Title is required").max(80);
const benefitDetail = z.string().trim().max(160);

export const createBenefitBody = z.object({
  icon: icon.default(""),
  titleEn: benefitTitle,
  titleAr: benefitTitle,
  detailEn: benefitDetail.default(""),
  detailAr: benefitDetail.default(""),
});

export const updateBenefitBody = z
  .object({
    icon,
    titleEn: benefitTitle,
    titleAr: benefitTitle,
    detailEn: benefitDetail,
    detailAr: benefitDetail,
    isActive: z.boolean(),
    sortOrder: z.coerce.number().int().min(0).max(100_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type CreateCardTypeBody = z.infer<typeof createCardTypeBody>;
export type UpdateCardTypeBody = z.infer<typeof updateCardTypeBody>;
export type CreateBenefitBody = z.infer<typeof createBenefitBody>;
export type UpdateBenefitBody = z.infer<typeof updateBenefitBody>;

// Drag and drop / up and down: every active card type, top (priority 1) first
export const reorderCardTypesBody = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) });
