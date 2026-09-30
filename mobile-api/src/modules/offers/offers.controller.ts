import { AppError } from "@/lib/errors";
import { listOptions, listOptionsQuery } from "@/lib/list-options";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { z } from "zod";
import { addToMyList, getCategoryOffers, getMyList, getOffer, getOfferMenu, getOffers, removeFromMyList } from "./offers.service";
import { addToMyListBody, branchQuery, nearQuery, pageQuery, uuidParam } from "./offers.validation";

const offerId = (value: string) => {
  if (!uuidParam.safeParse(value).success) throw new AppError("OFFER_NOT_FOUND", "This offer isn't available anymore");
  return value;
};

// GET /api/v1/categories/{id}/offers?page=&pageSize=&lat=&lng=&sort=&new=&openNow=  (signed in) -> { category, items, total, page, pageSize, hasMore }
// The offers in a category and every category under it; with lat / lng each shows its nearest branch.
// sort = default | asc | desc | nearby | popular; new / openNow = true to filter (see lib/list-options).
export const categoryOffers = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const near = parseQuery(req, nearQuery);
    return ok(await getCategoryOffers(member.id, params.id, locale, page, pageSize, near, listOptions(parseQuery(req, listOptionsQuery), near)));
  },
  { empty: { category: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

const searchQuery = z.object({ search: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(80).optional()) });

// GET /api/v1/offers?search=&page=&pageSize=&lat=&lng=&sort=&new=&openNow=  (signed in) -> { items, total, page, pageSize, hasMore }
// Every offer available now (search: title or partner name).
export const list = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const near = parseQuery(req, nearQuery);
    return ok(await getOffers(member.id, locale, { ...parseQuery(req, searchQuery), page, pageSize }, near, listOptions(parseQuery(req, listOptionsQuery), near)));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/offers/{id}?branchId=&lat=&lng=  (signed in) -> the offer with description, terms, gallery, partner and branches
export const detail = route<{ id: string }>(
  async ({ req, params, member, locale }) =>
    ok(await getOffer(member.id, offerId(params.id), locale, parseQuery(req, nearQuery), parseQuery(req, branchQuery).branchId ?? null)),
  { empty: null },
);

// GET /api/v1/offers/{id}/menu?branchId=&page=&pageSize=&lat=&lng=  (signed in) -> { branch, items, total, page, pageSize, hasMore }
// The place's offers: the opened one first, then the partner's others at the same branch.
export const menu = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(
      await getOfferMenu(member.id, offerId(params.id), locale, page, pageSize, parseQuery(req, nearQuery), parseQuery(req, branchQuery).branchId ?? null),
    );
  },
  { empty: { branch: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/my-list?page=&pageSize=&lat=&lng=  (signed in) -> the liked offers, last liked first
export const myList = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getMyList(member.id, locale, page, pageSize, parseQuery(req, nearQuery)));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// POST /api/v1/my-list  { offerId }  (signed in) -> { offerId, isLiked: true }
export const like = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, addToMyListBody);
  return ok(await addToMyList(member.id, body.offerId, locale));
});

// DELETE /api/v1/my-list/{offerId}  (signed in) -> { offerId, isLiked: false }
export const unlike = route<{ offerId: string }>(async ({ params, member }) => ok(await removeFromMyList(member.id, offerId(params.offerId))));
