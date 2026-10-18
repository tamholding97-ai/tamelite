import type { Locale } from "@/config/constants";
import { db, isUniqueViolation, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { sameName } from "@/lib/names";
import { picturesFor } from "@/modules/attachments/attachments.service";
import { isUuid, likePattern } from "@/utils/validation";
import type { CreateLocationBody, ListLocationsQuery, UpdateLocationBody } from "./locations.validation";

// Popular Locations (super admin): places members look for, such as malls, areas and hotels
// ("Place Vendome", "The Pearl"). A branch can belong to one (optional, in the branch form). Never
// deleted: "delete" marks it removed (its branches keep the link, but it's no longer shown).
// The app shows only active ones; searching a location's name finds its branches.

interface LocationRow {
  id: string;
  name_en: string;
  name_ar: string;
  status: "active" | "inactive";
  branch_count: number;
  created_at: Date;
  updated_at: Date;
  updated_by_name: string | null;
}

const SELECT = `
  SELECT l.id, l.name_en, l.name_ar, l.status, l.created_at, l.updated_at, u.name AS updated_by_name,
         (SELECT count(*)::int FROM partner_branches b WHERE b.location_id = l.id AND b.status = 'active') AS branch_count
  FROM popular_locations l LEFT JOIN users u ON u.id = COALESCE(l.updated_by, l.created_by)`;

// Sorting runs on the outer query (x), so the branch count can be used
const SORT_SQL: Record<ListLocationsQuery["sortBy"], string> = {
  name: "lower(x.name_en)",
  branches: "x.branch_count",
  createdAt: "x.created_at",
  updatedAt: "x.updated_at",
};

const notFound = () => new AppError("LOCATION_NOT_FOUND", "Popular location not found");
const nameTaken = () => new AppError("LOCATION_ALREADY_EXISTS", "A popular location with this name already exists");
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

async function present(rows: LocationRow[], locale: Locale) {
  const pictures = await picturesFor(
    "location",
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({
    id: r.id,
    name: pick(r.name_en, r.name_ar, locale),
    nameEn: r.name_en,
    nameAr: r.name_ar,
    /** Its picture (optional) */
    picture: pictures.get(r.id)?.cover ?? null,
    isActive: r.status === "active",
    /** Active branches in it */
    branchCount: r.branch_count,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    updatedBy: r.updated_by_name,
  }));
}

export async function getLocations(filters: ListLocationsQuery, locale: Locale) {
  const values: unknown[] = [filters.status];
  const where = ["l.status = $1"];
  if (filters.search) {
    values.push(likePattern(filters.search));
    where.push(`(l.name_en ILIKE $${values.length} OR l.name_ar ILIKE $${values.length})`);
  }
  const filter = `WHERE ${where.join(" AND ")}`;
  const dir = filters.sortDir === "desc" ? "DESC" : "ASC";
  const [rows, total, counts] = await Promise.all([
    queryRows<LocationRow>(
      `SELECT * FROM (${SELECT} ${filter}) x ORDER BY ${SORT_SQL[filters.sortBy]} ${dir}, lower(x.name_en), x.id
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.pageSize, (filters.page - 1) * filters.pageSize],
    ),
    queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM popular_locations l ${filter}`, values),
    queryOne<{ active: number; inactive: number }>(
      `SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'inactive')::int AS inactive FROM popular_locations`,
    ),
  ]);
  return {
    items: await present(rows, locale),
    total: total?.n ?? 0,
    page: filters.page,
    pageSize: filters.pageSize,
    /** How many in each tab */
    counts: counts ?? { active: 0, inactive: 0 },
  };
}

async function findRow(id: string) {
  return isUuid(id) ? queryOne<LocationRow>(`${SELECT} WHERE l.id = $1 AND l.status <> 'removed'`, [id]) : null;
}

export async function getLocation(id: string, locale: Locale) {
  const row = await findRow(id);
  if (!row) throw notFound();
  return (await present([row], locale))[0];
}

interface LocationBranchRow {
  id: string;
  name_en: string;
  name_ar: string;
  address_en: string;
  address_ar: string;
  status: "active" | "inactive";
  phones: string[];
  latitude: string | null;
  longitude: string | null;
  partner_id: string;
  partner_en: string;
  partner_ar: string;
  partner_status: "active" | "inactive";
  category_en: string | null;
  category_ar: string | null;
  live_offers: number;
}

/**
 * GET /locations/{id}/branches: every branch in the location (active or not), grouped by partner
 * (partners by name, their branches in the partner's order), each with its offers available now.
 */
export async function getLocationBranches(id: string, locale: Locale) {
  if (!(await findRow(id))) throw notFound();
  const rows = await queryRows<LocationBranchRow>(
    `SELECT b.id, b.name_en, b.name_ar, b.address_en, b.address_ar, b.status, b.phones, b.latitude::text, b.longitude::text,
            p.id AS partner_id, p.name_en AS partner_en, p.name_ar AS partner_ar, p.status AS partner_status,
            c.name_en AS category_en, c.name_ar AS category_ar,
            (SELECT count(*)::int FROM offers o
             WHERE o.partner_id = b.partner_id AND o.status = 'active'
               AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)
               AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = b.id))) AS live_offers
     FROM partner_branches b
     JOIN partners p ON p.id = b.partner_id
     LEFT JOIN categories c ON c.id = COALESCE(b.category_id, p.category_id)
     WHERE b.location_id = $1
     ORDER BY lower(p.name_en), p.id, b.sort_order, lower(b.name_en), b.id`,
    [id],
  );
  const partnerIds = [...new Set(rows.map((r) => r.partner_id))];
  const logos = await picturesFor("partner", partnerIds);
  const partners = new Map<string, { id: string; name: string; logo: unknown; isActive: boolean; branches: unknown[] }>();
  for (const r of rows) {
    if (!partners.has(r.partner_id)) {
      partners.set(r.partner_id, {
        id: r.partner_id,
        name: pick(r.partner_en, r.partner_ar, locale),
        logo: logos.get(r.partner_id)?.logo ?? null,
        isActive: r.partner_status === "active",
        branches: [],
      });
    }
    partners.get(r.partner_id)!.branches.push({
      id: r.id,
      name: pick(r.name_en, r.name_ar, locale),
      address: pick(r.address_en, r.address_ar, locale),
      /** The branch's category, else its partner's */
      category: r.category_en ? pick(r.category_en, r.category_ar ?? "", locale) : null,
      isActive: r.status === "active",
      phones: r.phones,
      latitude: r.latitude === null ? null : Number(r.latitude),
      longitude: r.longitude === null ? null : Number(r.longitude),
      /** Offers available at this branch now */
      liveOffers: r.live_offers,
    });
  }
  return {
    partners: [...partners.values()],
    totals: {
      partners: partners.size,
      branches: rows.length,
      activeBranches: rows.filter((r) => r.status === "active").length,
      liveOffers: rows.reduce((sum, r) => sum + r.live_offers, 0),
    },
  };
}

/** The branch form's dropdown: the active locations by name. */
export async function getLocationOptions(locale: Locale) {
  const rows = await queryRows<{ id: string; name_en: string; name_ar: string }>(
    `SELECT id, name_en, name_ar FROM popular_locations WHERE status = 'active' ORDER BY lower(name_en)`,
  );
  return { items: rows.map((r) => ({ id: r.id, name: pick(r.name_en, r.name_ar, locale) })) };
}

/** No two popular locations with the same English or Arabic name (removed ones don't count). */
async function checkName(names: { en: string; ar: string }, exceptId: string | null) {
  if (await sameName("popular_locations", names, { exceptId, scope: "status <> 'removed'" })) throw nameTaken();
}

export async function addLocation(input: CreateLocationBody, userId: string, locale: Locale) {
  await checkName({ en: input.nameEn, ar: input.nameAr }, null);
  let id: string;
  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO popular_locations (name_en, name_ar, status, created_by, updated_by) VALUES ($1, $2, $3, $4, $4) RETURNING id`,
      [input.nameEn, input.nameAr, input.isActive ? "active" : "inactive", userId],
    );
    id = row!.id;
  } catch (error) {
    if (isUniqueViolation(error)) throw nameTaken();
    throw error;
  }
  return getLocation(id, locale);
}

export async function editLocation(id: string, changes: UpdateLocationBody, userId: string, locale: Locale) {
  const current = await findRow(id);
  if (!current) throw notFound();
  if (changes.nameEn !== undefined || changes.nameAr !== undefined) {
    await checkName({ en: changes.nameEn ?? current.name_en, ar: changes.nameAr ?? current.name_ar }, id);
  }
  try {
    await db.query(`UPDATE popular_locations SET name_en = $2, name_ar = $3, status = $4, updated_by = $5 WHERE id = $1`, [
      id,
      changes.nameEn ?? current.name_en,
      changes.nameAr ?? current.name_ar,
      changes.isActive === undefined ? current.status : changes.isActive ? "active" : "inactive",
      userId,
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw nameTaken();
    throw error;
  }
  return getLocation(id, locale);
}

/** "Delete": marked removed (kept in the database), no longer listed or shown; its branches keep the link. */
export async function removeLocation(id: string, userId: string) {
  if (!(await findRow(id))) throw notFound();
  await db.query(`UPDATE popular_locations SET status = 'removed', removed_at = now(), removed_by = $2, updated_by = $2 WHERE id = $1`, [id, userId]);
  return { id, removed: true };
}
