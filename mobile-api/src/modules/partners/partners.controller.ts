import { z } from "zod";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { nearQuery, pageQuery } from "@/modules/offers/offers.validation";
import { getPartner, getPartners } from "./partners.service";

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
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
    if (!z.string().uuid().safeParse(params.id).success) throw new AppError("PARTNER_NOT_FOUND", "This place isn't available anymore");
    return ok(await getPartner(member.id, params.id, locale, parseQuery(req, nearQuery)));
  },
  { empty: null },
);
