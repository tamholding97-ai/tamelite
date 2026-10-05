import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { isoDate, optionalQuery, queryWithDefault } from "@/utils/validation";

/** live: shown in the app now · scheduled: waiting for its start date · ended: its end date passed · inactive: made inactive by the super admin */
export const PROMOTION_STATES = ["live", "scheduled", "ended", "inactive"] as const;

/** Every column: partner name, picture (with one first), start date, end date, state (live, scheduled, inactive, ended), created / updated */
export const PROMOTION_SORTS = ["partner", "picture", "startsOn", "endsOn", "state", "createdAt", "updatedAt"] as const;

export const listPromotionsQuery = z.object({
  state: optionalQuery(z.enum(PROMOTION_STATES)),
  partnerId: optionalQuery(z.string().uuid()),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
  sortBy: queryWithDefault(z.enum(PROMOTION_SORTS), "state"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "asc"),
});

export const createPromotionBody = z.object({
  /** An active partner */
  partnerId: z.string().uuid("Choose a partner"),
  /** Shown in the app from this day (server date) */
  startsOn: isoDate,
  /** Shown up to and including this day; the day after, it becomes inactive by itself */
  endsOn: isoDate,
  isActive: z.boolean().default(true),
});

export const updatePromotionBody = createPromotionBody
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type ListPromotionsQuery = z.infer<typeof listPromotionsQuery>;
export type CreatePromotionBody = z.infer<typeof createPromotionBody>;
export type UpdatePromotionBody = z.infer<typeof updatePromotionBody>;
