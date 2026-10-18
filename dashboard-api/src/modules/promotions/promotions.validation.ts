import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { isoDate, optionalQuery, queryWithDefault } from "@/utils/validation";

/** live: shown in the app now · scheduled: waiting for its start date · ended: its end date passed · inactive: made inactive by the super admin */
export const PROMOTION_STATES = ["live", "scheduled", "ended", "inactive"] as const;

/** Every column: partner name, picture (with one first), start date, end date, state (live, scheduled, inactive, ended), created / updated */
export const PROMOTION_SORTS = ["partner", "picture", "startsOn", "endsOn", "state", "createdAt", "updatedAt"] as const;

export const listPromotionsQuery = z.object({
  state: optionalQuery(z.enum(PROMOTION_STATES)),
  // A partner's id, or "other" (promotions not for a partner)
  partnerId: optionalQuery(z.union([z.string().uuid(), z.literal("other")])),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
  sortBy: queryWithDefault(z.enum(PROMOTION_SORTS), "state"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "asc"),
});

const title = z.string().trim().min(1).max(80).nullable().optional();

const promotionFields = z.object({
  /** An active partner, or null: "Other" (not for a partner: a title instead, and an optional link) */
  partnerId: z.string().uuid("Choose a partner").nullable(),
  /** "Other" only: shown instead of a partner's name (both languages) */
  titleEn: title,
  titleAr: title,
  /** "Other" only: opened when the promotion is tapped (none: nothing opens) */
  linkUrl: z
    .string()
    .trim()
    .max(500)
    .url("A full link")
    .refine((u) => u.startsWith("https://"), "The link starts with https://")
    .nullable()
    .optional(),
  /** Shown in the app from this day (server date) */
  startsOn: isoDate,
  /** Shown up to and including this day; the day after, it becomes inactive by itself */
  endsOn: isoDate,
  isActive: z.boolean().default(true),
});

export const createPromotionBody = promotionFields
  .extend({
    /** Sent after the dashboard's warning: add it although the partner already has a live or scheduled promotion */
    confirmOtherActive: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
  if (v.partnerId === null && (!v.titleEn || !v.titleAr)) {
    ctx.addIssue({ code: "custom", path: [v.titleEn ? "titleAr" : "titleEn"], message: "Add the title in English and Arabic" });
  }
});

/** Any of the fields; switching to or from "Other" is checked against the saved promotion */
export const updatePromotionBody = promotionFields.partial().refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type ListPromotionsQuery = z.infer<typeof listPromotionsQuery>;
export type CreatePromotionBody = z.infer<typeof createPromotionBody>;
export type UpdatePromotionBody = z.infer<typeof updatePromotionBody>;
