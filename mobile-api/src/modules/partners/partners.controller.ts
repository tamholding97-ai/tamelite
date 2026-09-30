import { z } from "zod";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { branchQuery, nearQuery, pageQuery } from "@/modules/offers/offers.validation";
import { getCategoryPartners, getPartner, getPartnerBranches, getPartnerOffers, getPartners } from "./partners.service";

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

// GET /api/v1/partners?categoryId=&search=&page=&pageSize=&lat=&lng=  (signed in) -> { items, total, page, pageSize, hasMore }
// Active partners (nearest first with lat / lng, else by name); categoryId includes its sub-categories.
export const list = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getPartners(member.id, locale, { ...parseQuery(req, listQuery), page, pageSize }, parseQuery(req, nearQuery)));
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

// GET /api/v1/categories/{id}/partners?search=&page=&pageSize=&lat=&lng=  (signed in)
//   -> { category, items, total, page, pageSize, hasMore }
// The flow category (or sub-category) -> partners: the partners in it, as GET /partners?categoryId=.
export const categoryPartners = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getCategoryPartners(member.id, params.id, locale, { ...parseQuery(req, searchQuery), page, pageSize }, parseQuery(req, nearQuery)));
  },
  { empty: { category: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/partners/{id}/branches?categoryId=&lat=&lng=  (signed in) -> { partner, items }
// The flow partner -> branches: its open branches (nearest first with lat / lng); categoryId keeps the member's category.
export const branches = route<{ id: string }>(
  async ({ req, params, member, locale }) =>
    ok(await getPartnerBranches(member.id, partnerId(params.id), locale, parseQuery(req, categoryQuery).categoryId, parseQuery(req, nearQuery))),
  { empty: { partner: null, items: [] } },
);

// GET /api/v1/partners/{id}/offers?branchId=&categoryId=&page=&pageSize=&lat=&lng=  (signed in)
//   -> { partner, items, total, page, pageSize, hasMore }
// The partner's offers available now; branchId: only those valid at that branch.
export const offers = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const query = { ...parseQuery(req, branchQuery), ...parseQuery(req, categoryQuery), page, pageSize };
    return ok(await getPartnerOffers(member.id, partnerId(params.id), locale, query, parseQuery(req, nearQuery)));
  },
  { empty: { partner: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);
