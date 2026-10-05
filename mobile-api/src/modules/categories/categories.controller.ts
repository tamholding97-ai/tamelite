import { pageOf } from "@/lib/list-options";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { pageQuery } from "@/modules/offers/offers.validation";
import { z } from "zod";
import { CATEGORY_SORTS, getForYou, getInterests, getMainCategories, getSubCategories, getTrendingCategories, INTERESTS } from "./categories.service";

// ?sort=default (the member's most used first) | asc | desc | popular (most opened by all members)
const sortQuery = z.object({ sort: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.enum(CATEGORY_SORTS).default("default")) });

// GET /api/v1/categories?page=&pageSize=  (signed in) -> { items, total, page, pageSize, hasMore }
// The main categories only, in the member's language, most used first, 10 a page unless asked (the
// home screen asks for a few, "View all" pages through them). Locked ones (not in their plan) are
// included with `isLocked` and `availableOn`. `hasSubCategories`: open it with the next one.
export const list = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getMainCategories(member.id, locale, page, pageSize, parseQuery(req, sortQuery).sort));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/categories/{id}  (signed in) -> { category, subCategories }
// The sub-categories directly under one category (one level; open those the same way).
export const subCategories = route<{ id: string }>(
  async ({ req, member, params, locale }) => ok(await getSubCategories(member.id, params.id, locale, parseQuery(req, sortQuery).sort)),
  { empty: { category: null, subCategories: [] } },
);

// GET /api/v1/categories/{id}/sub-categories?page=&pageSize=  (signed in) -> { category, items, total, page, pageSize, hasMore }
// Step 2 of category -> sub-category -> partners: the sub-categories directly under a category.
export const subCategoryList = route<{ id: string }>(
  async ({ req, member, params, locale }) => {
    const { category, subCategories } = await getSubCategories(member.id, params.id, locale, parseQuery(req, sortQuery).sort);
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok({ category, ...pageOf(subCategories, page, pageSize) });
  },
  { empty: { category: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/categories/for-you  (signed in) -> { items }
// The member's most-used unlocked categories at any level (up to 6), each with its path.
export const forYou = route(async ({ member, locale }) => ok(await getForYou(member.id, locale)), {
  empty: { items: [] },
});

const interestsQuery = z.object({
  limit: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().int().min(1).max(20).default(INTERESTS)),
});

// GET /api/v1/categories/interests?limit=  (signed in) -> { personalized, items }
// "Your Interests!": the member's most-used sub-categories (or main categories without any) of the
// last 3 months, filled with what's popular, then what has the most offers. 10 unless asked (up to 20).
export const interests = route(async ({ req, member, locale }) => ok(await getInterests(member.id, locale, parseQuery(req, interestsQuery).limit)), {
  empty: { personalized: false, items: [] },
});

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const trendingQuery = z.object({
  limit: z.preprocess(blank, z.coerce.number().int().min(1).max(30).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).optional()),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).optional()),
});

// "Trending Categories": pinned by the admin first, then the most used by all members (last 30 days).
// GET /api/v1/categories/trending?limit=8             (home section)  -> { items, total }
// GET /api/v1/categories/trending?page=1&pageSize=10  ("View all")    -> { items, total, page, pageSize, hasMore }
// items: [{ id, name, parentName, image, icon, iconSvg, offerCount, isLocked, isPinned }]
export const trending = route(
  async ({ req, member, locale }) => {
    const q = parseQuery(req, trendingQuery);
    const paging = q.page !== undefined || q.pageSize !== undefined ? { page: q.page ?? 1, pageSize: q.pageSize ?? 10 } : { limit: q.limit ?? 8 };
    return ok(await getTrendingCategories(member.id, locale, paging));
  },
  { empty: { items: [], total: 0 } },
);
