import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { flatBranch } from "@/lib/flat";
import { pageOf } from "@/lib/list-options";
import { picturesFor } from "@/lib/media";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { branchCards } from "@/modules/branches/branches.service";
import { listOpenBranchesByIds } from "@/modules/branches/branches.repository";
import { accessView } from "@/modules/categories/categories.service";
import { nearQuery, pageQuery } from "@/modules/offers/offers.validation";
import type { Near } from "@/modules/offers/offers.service";

// Popular Locations: places the super admin adds in the dashboard (malls, areas, hotels...), each with
// the branches in it. Every active one is sent (with how many branches the app shows there); the
// branches of one come by its id.

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

/** Every active location with its open branches (among the categories the app shows; none = an empty list). */
async function branchIdsByLocation(categoryIds: string[], locationId: string | null = null) {
  return queryRows<{ location_id: string; name_en: string; name_ar: string; branch_ids: string[] }>(
    `SELECT l.id AS location_id, l.name_en, l.name_ar,
            COALESCE(array_agg(b.id) FILTER (WHERE b.id IS NOT NULL), '{}') AS branch_ids
     FROM popular_locations l
     LEFT JOIN (partner_branches b JOIN partners p ON p.id = b.partner_id AND p.status = 'active')
       ON b.location_id = l.id AND b.status = 'active' AND COALESCE(b.category_id, p.category_id) = ANY($1::uuid[])
     WHERE l.status = 'active' AND ($2::uuid IS NULL OR l.id = $2)
     GROUP BY l.id
     ORDER BY count(b.id) DESC, lower(l.name_en)`,
    [categoryIds, locationId],
  );
}

/** GET /popular-locations: every active popular location, the ones with the most branches first. */
export async function getLocations(memberId: string, locale: Locale, page: number, pageSize: number) {
  const access = await accessView(memberId, locale);
  const rows = await branchIdsByLocation(access.visible.map((c) => c.id));
  const list = pageOf(rows, page, pageSize);
  const pictures = await picturesFor(
    "location",
    list.items.map((r) => r.location_id),
  );
  return {
    ...list,
    items: list.items.map((r) => {
      const picture = pictures.get(r.location_id)?.cover;
      return {
        id: r.location_id,
        name: pick(r.name_en, r.name_ar, locale),
        /** Its picture (optional) */
        image: picture?.medium ?? picture?.small ?? null,
        branchCount: r.branch_ids.length,
      };
    }),
  };
}

/** GET /popular-locations/{id}/branches: the branches in one location, the nearest first (with lat / lng), else by name. */
export async function getLocationBranches(memberId: string, locale: Locale, id: string, page: number, pageSize: number, near: Near) {
  const exists = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<{ name_en: string; name_ar: string }>(`SELECT name_en, name_ar FROM popular_locations WHERE id = $1 AND status = 'active'`, [id]) : null;
  if (!exists) throw new AppError("LOCATION_NOT_FOUND", "This location isn't available");
  const access = await accessView(memberId, locale);
  const visible = access.visible.map((c) => c.id);
  const [row] = await branchIdsByLocation(visible, id);
  const rows = await listOpenBranchesByIds(row?.branch_ids ?? [], visible);
  const cards = (await branchCards(rows, access, locale, near)).sort(
    (a, b) => (near ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) : 0) || `${a.partner.name} ${a.name}`.localeCompare(`${b.partner.name} ${b.name}`),
  );
  const list = pageOf(cards, page, pageSize);
  return { location: { id, name: pick(exists.name_en, exists.name_ar, locale) }, ...list, items: list.items.map(flatBranch) };
}

// GET /api/v1/popular-locations?page=&pageSize=  (signed in) -> { items: [{ id, name, image, branchCount }], total, page, pageSize, hasMore }
// Every active popular location (branchCount can be 0).
export const listLocations = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getLocations(member.id, locale, page, pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);

// GET /api/v1/popular-locations/{id}/branches?page=&pageSize=&lat=&lng=  (signed in)
// The branches of the location with this id.
//   -> { location: { id, name }, items: [branch...], total, page, pageSize, hasMore }
export const locationBranches = route<{ id: string }>(
  async ({ req, params, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getLocationBranches(member.id, locale, params.id, page, pageSize, parseQuery(req, nearQuery)));
  },
  { empty: { location: null, items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);
