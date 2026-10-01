import { z } from "zod";
import { listOptions, listOptionsQuery } from "@/lib/list-options";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { nearQuery, pageQuery } from "@/modules/offers/offers.validation";
import {
  addBranchToMyList,
  branchNotFound,
  getBranch,
  getBranches,
  getBranchOffers,
  getMyBranches,
  removeBranchFromMyList,
} from "./branches.service";

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const listQuery = z.object({
  categoryId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
  search: z.preprocess(blankToUndefined, z.string().trim().max(80).optional()),
});
const branchId = (value: string) => {
  if (!z.string().uuid().safeParse(value).success) throw branchNotFound();
  return value;
};

// GET /api/v1/branches?categoryId=&search=&page=&pageSize=&lat=&lng=&sort=&new=&openNow=  (signed in) -> { items, total, page, pageSize, hasMore }
// Every open branch (e.g. for a map), nearest first with lat / lng, else by partner; categoryId includes its sub-categories.
export const list = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const near = parseQuery(req, nearQuery);
    return ok(await getBranches(member.id, locale, { ...parseQuery(req, listQuery), page, pageSize }, near, listOptions(parseQuery(req, listOptionsQuery), near)));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/branches/{id}?lat=&lng=  (signed in) -> the branch with its partner and offer count
export const detail = route<{ id: string }>(
  async ({ req, params, member, locale }) => ok(await getBranch(member.id, branchId(params.id), locale, parseQuery(req, nearQuery))),
  { empty: null },
);

// GET /api/v1/branches/{id}/offers?page=&pageSize=&lat=&lng=&sort=&new=&openNow=  (signed in) -> { branch, items, total, page, pageSize, hasMore }
// The flow branch -> offers: the branch's place page (title, call, menu, info, description) and the offers available there now.
export const offers = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const near = parseQuery(req, nearQuery);
    return ok(await getBranchOffers(member.id, branchId(params.id), locale, page, pageSize, near, listOptions(parseQuery(req, listOptionsQuery), near)));
  },
  { empty: { branch: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

const likeBranchBody = z.object({ branchId: z.string().uuid() });

// GET /api/v1/my-list/branches?page=&pageSize=&lat=&lng=  (signed in) -> the liked branches that are open now, the last liked first
export const myBranches = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getMyBranches(member.id, locale, page, pageSize, parseQuery(req, nearQuery)));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// POST /api/v1/my-list/branches  { branchId }  (signed in) -> { branchId, isLiked: true }
export const likeBranchRoute = route(async ({ req, member, locale }) =>
  ok(await addBranchToMyList(member.id, (await parseBody(req, likeBranchBody)).branchId, locale)),
);

// DELETE /api/v1/my-list/branches/{branchId}  (signed in) -> { branchId, isLiked: false }
export const unlikeBranchRoute = route<{ branchId: string }>(async ({ params, member }) =>
  ok(await removeBranchFromMyList(member.id, branchId(params.branchId))),
);
