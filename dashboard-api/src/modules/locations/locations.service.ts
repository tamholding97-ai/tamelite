import type { Locale } from "@/config/constants";
import { db, isUniqueViolation, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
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

/** The branch form's dropdown: the active locations by name. */
export async function getLocationOptions(locale: Locale) {
  const rows = await queryRows<{ id: string; name_en: string; name_ar: string }>(
    `SELECT id, name_en, name_ar FROM popular_locations WHERE status = 'active' ORDER BY lower(name_en)`,
  );
  return { items: rows.map((r) => ({ id: r.id, name: pick(r.name_en, r.name_ar, locale) })) };
}

export async function addLocation(input: CreateLocationBody, userId: string, locale: Locale) {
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
