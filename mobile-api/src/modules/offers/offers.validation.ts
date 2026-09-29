import { z } from "zod";

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** ?page=&pageSize= : 10 a page unless asked (the app offers 10, 20, 50, 100). */
export const pageQuery = z.object({
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100).default(10)),
});

const coordinate = (min: number, max: number) => z.preprocess(blankToUndefined, z.coerce.number().min(min).max(max).optional());

/** ?lat=&lng= : where the member is (optional, both or neither), to put the nearest branch first. Never stored. */
export const nearQuery = z
  .object({ lat: coordinate(-90, 90), lng: coordinate(-180, 180) })
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), { message: "Send lat and lng together", path: ["lat"] })
  .transform((v) => (v.lat === undefined || v.lng === undefined ? null : { lat: v.lat, lng: v.lng }));

/** ?branchId= : the branch the member chose (e.g. the one shown on the card they tapped). */
export const branchQuery = z.object({ branchId: z.preprocess(blankToUndefined, z.string().uuid().optional()) });

export const addToMyListBody = z.object({
  offerId: z.string().uuid(),
});

export const uuidParam = z.string().uuid();
