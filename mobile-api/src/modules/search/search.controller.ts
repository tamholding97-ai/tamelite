import { z } from "zod";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { nearQuery, pageQuery } from "@/modules/offers/offers.validation";
import {
  clearRecentSearches,
  getNearbyBranches,
  getNearbyOffers,
  getRecentlyViewed,
  getRecentSearches,
  getSearchHome,
  getTrending,
  branchesByType,
  SEARCH_TYPES,
  searchBranches,
} from "./search.service";

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const flag = z.preprocess(blankToUndefined, z.enum(["true", "false", "1", "0"]).optional()).transform((v) => v === "true" || v === "1");

const searchQuery = z.object({
  /** The words searched. Empty: `type` decides */
  q: z.preprocess((v) => (v === null || v === undefined ? "" : v), z.string().trim().max(80)),
  /** Without q: the branches of one kind (categories | subcategories | partners | branches | offers) */
  type: z.preprocess(blankToUndefined, z.enum(SEARCH_TYPES).optional()),
  /** true: the member pressed search / tapped a suggestion (saved in recent searches) */
  save: flag,
  /** Pages of 10 by default */
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(50).default(10)),
});
const radiusQuery = z.object({
  radiusKm: z.preprocess(blankToUndefined, z.coerce.number().min(0.5).max(50).default(15)),
  openNow: flag,
});

/** Near-you lists need the member's location. */
function location(req: Parameters<typeof parseQuery>[0]) {
  const near = parseQuery(req, nearQuery);
  if (!near) throw new AppError("VALIDATION_ERROR", "Send lat and lng (the member's location)");
  return near;
}

// GET /api/v1/search?q=&type=&page=&pageSize=&save=&lat=&lng=  (signed in)
//   -> { query, type, items: [branch... + matchedBy, matchedText], total, page, pageSize, hasMore }
// Always branches, 10 per page:
// - q: one search over everything (branch names and addresses, popular locations, partners, categories,
//   offers), best matches first; `type` is ignored. save=true when the member pressed search.
// - no q, a type: the branches of that kind (branches: every open branch), nearest first with lat / lng.
// - neither: nothing (an empty page).
export const searchAll = route(
  async ({ req, member, locale }) => {
    const { q, type, save, page, pageSize } = parseQuery(req, searchQuery);
    const near = parseQuery(req, nearQuery);
    if (q) return ok({ ...(await searchBranches(member.id, locale, q, page, pageSize, near, save)), type: null });
    if (type) return ok(await branchesByType(member.id, locale, type, page, pageSize, near));
    return ok({ query: "", type: null, items: [], total: 0, page, pageSize, hasMore: false });
  },
  { empty: { query: "", type: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/search/home?lat=&lng=  (signed in) -> { recentSearches, recentlyViewed, trending }
export const home = route(async ({ req, member, locale }) => ok(await getSearchHome(member.id, locale, parseQuery(req, nearQuery))), {
  empty: { recentSearches: [], recentlyViewed: [], trending: [] },
});

// GET /api/v1/search/recent  (signed in) -> { items: [{ id, query, searchedAt }] }
export const recent = route(async ({ member }) => ok(await getRecentSearches(member.id)), { empty: { items: [] } });

// DELETE /api/v1/search/recent  (signed in) -> { removed }   "Clear All" (kept, marked removed)
export const clearAll = route(async ({ member }) => ok(await clearRecentSearches(member.id, null)));

// DELETE /api/v1/search/recent/{id}  (signed in) -> { removed: 1 }   the × on one search
export const clearOne = route<{ id: string }>(async ({ params, member }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw new AppError("SEARCH_NOT_FOUND", "This search isn't in your recent searches");
  return ok(await clearRecentSearches(member.id, params.id));
});

// GET /api/v1/search/recently-viewed?lat=&lng=  (signed in) -> { items: [branch..., viewedAt] }
export const recentlyViewed = route(async ({ req, member, locale }) => ok(await getRecentlyViewed(member.id, locale, parseQuery(req, nearQuery))), {
  empty: { items: [] },
});

// GET /api/v1/search/trending  (signed in) -> { items: [{ text, source }] }
export const trending = route(async ({ member, locale }) => ok(await getTrending(member.id, locale)), { empty: { items: [] } });

// GET /api/v1/branches/nearby?lat=&lng=&radiusKm=&openNow=&page=&pageSize=  (signed in)
// Open branches within radiusKm (default 15) of the member, the nearest first.
export const nearbyBranches = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const { radiusKm, openNow } = parseQuery(req, radiusQuery);
    return ok(await getNearbyBranches(member.id, locale, location(req), radiusKm, page, pageSize, openNow));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false, radiusKm: 15 } },
);

// GET /api/v1/offers/nearby?lat=&lng=&radiusKm=&page=&pageSize=  (signed in)
// Offers available now at a branch within radiusKm (default 15) of the member, the nearest first.
export const nearbyOffers = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const { radiusKm } = parseQuery(req, radiusQuery);
    return ok(await getNearbyOffers(member.id, locale, location(req), radiusKm, page, pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false, radiusKm: 15 } },
);
