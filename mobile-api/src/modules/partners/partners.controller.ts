import { z } from "zod";
import { AppError } from "@/lib/errors";
import { listOptions, listOptionsQuery, pageOf } from "@/lib/list-options";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { branchQuery, nearQuery, pageQuery } from "@/modules/offers/offers.validation";
import {
  addPartnerToMyList,
  getCategoryPartners,
  getMyPartners,
  getNewPartners,
  getPartner,
  getPartnerBranches,
  getPartnerOffers,
  getPartners,
  removePartnerFromMyList,
} from "./partners.service";

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const categoryQuery = z.object({ categoryId: z.preprocess(blankToUndefined, z.string().uuid().optional()) });
const searchQuery = z.object({ search: z.preprocess(blankToUndefined, z.string().trim().max(80).optional()) });
const partnerId = (value: string) => {
  if (!z.string().uuid().safeParse(value).success) throw new AppError("PARTNER_NOT_FOUND", "This place isn't available anymore");
  return value;
};
const listQuery = z.object({
  categoryId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
  search: z.preprocess(blankToUndefined, z.string().trim().max(80).optional()),
});

// GET /api/v1/partners?categoryId=&search=&page=&pageSize=&lat=&lng=&sort=&new=&openNow=  (signed in) -> { items, total, page, pageSize, hasMore }
// Active partners (nearest first with lat / lng, else by name); categoryId includes its sub-categories.
// sort = default | asc | desc | nearby | popular; new / openNow = true to filter (see lib/list-options).
export const list = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const near = parseQuery(req, nearQuery);
    return ok(await getPartners(member.id, locale, { ...parseQuery(req, listQuery), page, pageSize }, near, listOptions(parseQuery(req, listOptionsQuery), near)));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/partners/{id}?lat=&lng=  (signed in) -> the partner, its open branches and its offers available now
export const detail = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    return ok(await getPartner(member.id, partnerId(params.id), locale, parseQuery(req, nearQuery)));
  },
  { empty: null },
);

// GET /api/v1/categories/{id}/partners?search=&page=&pageSize=&lat=&lng=&sort=&new=&openNow=  (signed in)
//   -> { category, items, total, page, pageSize, hasMore }
// The flow category (or sub-category) -> partners: the partners in it, as GET /partners?categoryId=.
export const categoryPartners = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const near = parseQuery(req, nearQuery);
    const options = listOptions(parseQuery(req, listOptionsQuery), near);
    return ok(await getCategoryPartners(member.id, params.id, locale, { ...parseQuery(req, searchQuery), page, pageSize }, near, options));
  },
  { empty: { category: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/partners/{id}/branches?categoryId=&lat=&lng=&sort=&new=&openNow=&page=&pageSize=  (signed in)
//   -> { partner, items, total, page, pageSize, hasMore }
// The flow partner -> branches: its open branches (nearest first with lat / lng); categoryId keeps the member's category.
export const branches = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const near = parseQuery(req, nearQuery);
    const options = listOptions(parseQuery(req, listOptionsQuery), near);
    const { page, pageSize } = parseQuery(req, pageQuery);
    const result = await getPartnerBranches(member.id, partnerId(params.id), locale, parseQuery(req, categoryQuery).categoryId, near, options);
    return ok({ ...result, ...pageOf(result.items, page, pageSize) });
  },
  { empty: { partner: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/partners/{id}/offers?branchId=&categoryId=&page=&pageSize=&lat=&lng=&sort=&new=&openNow=  (signed in)
//   -> { partner, items, total, page, pageSize, hasMore }
// The partner's offers available now; branchId: only those valid at that branch.
export const offers = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const query = { ...parseQuery(req, branchQuery), ...parseQuery(req, categoryQuery), page, pageSize };
    const near = parseQuery(req, nearQuery);
    return ok(await getPartnerOffers(member.id, partnerId(params.id), locale, query, near, listOptions(parseQuery(req, listOptionsQuery), near)));
  },
  { empty: { partner: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

const likePartnerBody = z.object({ partnerId: z.string().uuid() });

// GET /api/v1/my-list/partners?page=&pageSize=&lat=&lng=  (signed in) -> the liked partners that are active now, the last liked first
export const myPartners = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getMyPartners(member.id, locale, page, pageSize, parseQuery(req, nearQuery)));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// POST /api/v1/my-list/partners  { partnerId }  (signed in) -> { partnerId, isLiked: true }
export const likePartnerRoute = route(async ({ req, member, locale }) =>
  ok(await addPartnerToMyList(member.id, (await parseBody(req, likePartnerBody)).partnerId, locale)),
);

// DELETE /api/v1/my-list/partners/{partnerId}  (signed in) -> { partnerId, isLiked: false }
export const unlikePartnerRoute = route<{ partnerId: string }>(async ({ params, member }) =>
  ok(await removePartnerFromMyList(member.id, partnerId(params.partnerId))),
);

const newQuery = z.object({
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(50).optional()),
  /** The older name of pageSize (still accepted) */
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(50).optional()),
});

// GET /api/v1/partners/new-brands?page=&pageSize=  (signed in)
//   -> { items: [{ id, name, logo, image, category, offerCount, branchCount, joinedAt, isNew, isLocked, isLiked }], total, page, pageSize, hasMore }
// "New brands": the partners that joined most recently, the newest first, 10 per page.
export const newPartners = route(
  async ({ req, member, locale }) => {
    const { page, pageSize, limit } = parseQuery(req, newQuery);
    const size = pageSize ?? limit ?? 10;
    const all = await getNewPartners(member.id, locale, 500);
    return ok(pageOf(all.items, page, size));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);
