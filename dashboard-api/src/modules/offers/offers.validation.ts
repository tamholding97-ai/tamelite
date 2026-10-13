import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { isoDate, optionalQuery, queryWithDefault } from "@/utils/validation";

const title = z.string().trim().min(1, "Title is required").max(120);
const longText = z.string().trim().max(2000);
// Terms and conditions: points, in order (empty ones dropped)
const points = z
  .array(z.string().trim().max(300, "Each point: up to 300 characters"))
  .transform((list) => list.filter(Boolean))
  .pipe(z.array(z.string()).max(20, "Up to 20 points"));
const nullable = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), schema.nullable());
const price = nullable(z.coerce.number().min(0).max(99_999_999).multipleOf(0.01, "At most 2 decimals"));
const date = nullable(isoDate);
// One card type the offer is for: its discount as a percent, or as the price to pay (the other is worked out)
const cardPrice = z.object({
  cardType: z.string().trim().min(1).max(60),
  discountKind: z.enum(["percent", "price"]).default("percent"),
  discountPercent: nullable(z.coerce.number().min(0, "Discount can't be negative").max(100, "Discount can't be more than 100%").multipleOf(0.01, "At most 2 decimals")).optional(),
  offerPrice: price.optional(),
});

export const OFFER_SORTS = ["createdAt", "title", "offerPrice", "validTo", "likes", "views", "redemptions"] as const;

export const listOffersQuery = z.object({
  status: queryWithDefault(z.enum(["active", "inactive"]), "active"),
  // Title or partner
  search: optionalQuery(z.string().trim().max(120)),
  // This category and everything under it
  categoryId: optionalQuery(z.string().uuid()),
  partnerId: optionalQuery(z.string().uuid()),
  // Valid at this branch (all its partner's branches, or chosen for it)
  branchId: optionalQuery(z.string().uuid()),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
  sortBy: queryWithDefault(z.enum(OFFER_SORTS), "createdAt"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "desc"),
});

const fields = {
  // The category comes from the partner's branches (or the partner)
  partnerId: z.string().uuid("Choose a partner"),
  titleEn: title,
  titleAr: title,
  descriptionEn: longText,
  descriptionAr: longText,
  termsEn: points,
  termsAr: points,
  // Both or neither (e.g. "20% off the bill" has no prices); the offer price is at most the original
  originalPrice: price,
  // The older single price for every card type; with `cardPrices` it's worked out (the best of them)
  offerPrice: price,
  // The card types it's for, each with its own discount (the others see it locked). Left out when adding:
  // every active card type at `offerPrice`
  cardPrices: z.array(cardPrice).min(1, "Choose at least one card type").max(50),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "A 3-letter currency code"),
  validFrom: date,
  validTo: date,
  isActive: z.boolean(),
  // Valid at every branch of the partner (default), or only at `branchIds`
  allBranches: z.boolean(),
  branchIds: z.array(z.string().uuid()).max(200),
};

export const createOfferBody = z.object({
  ...fields,
  descriptionEn: longText.default(""),
  descriptionAr: longText.default(""),
  termsEn: points.default([]),
  termsAr: points.default([]),
  originalPrice: price.default(null),
  offerPrice: price.default(null),
  cardPrices: fields.cardPrices.optional(),
  currency: fields.currency.default("QAR"),
  validFrom: date.default(null),
  validTo: date.default(null),
  isActive: z.boolean().default(true),
  allBranches: z.boolean().default(true),
  branchIds: fields.branchIds.default([]),
});

export const updateOfferBody = z
  .object(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type ListOffersQuery = z.infer<typeof listOffersQuery>;
export type CreateOfferBody = z.infer<typeof createOfferBody>;
export type UpdateOfferBody = z.infer<typeof updateOfferBody>;
