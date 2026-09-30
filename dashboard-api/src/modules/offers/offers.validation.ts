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

export const OFFER_SORTS = ["createdAt", "title", "offerPrice", "validTo", "likes"] as const;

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
  offerPrice: price,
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
