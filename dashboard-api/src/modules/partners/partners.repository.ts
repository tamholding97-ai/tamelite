import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { likePattern } from "@/utils/validation";
import type { ListPartnersQuery } from "./partners.validation";

export interface PartnerRow {
  id: string;
  name_en: string;
  name_ar: string;
  category_id: string | null;
  phone: string | null;
  email: string | null;
  description_en: string;
  description_ar: string;
  status: "active" | "inactive";
  inactive_reason: "manual" | "no_branches" | null;
  from_application: boolean;
  offer_count: number;
  branch_count: number;
  has_live_offer: boolean;
  created_at: Date;
  updated_at: Date;
}

const SELECT = `SELECT p.id, p.name_en, p.name_ar, p.category_id, p.phone, p.email, p.description_en, p.description_ar, p.status, p.inactive_reason, p.created_at, p.updated_at,
                       EXISTS (SELECT 1 FROM partner_applications a WHERE a.partner_id = p.id AND a.status = 'approved') AS from_application,
                       (SELECT count(*)::int FROM offers o WHERE o.partner_id = p.id AND o.status = 'active') AS offer_count,
                       (SELECT count(*)::int FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active') AS branch_count,
                       -- An open branch with a live offer (active, in its dates, for it or all branches): what the app needs to show it
                       EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active' AND EXISTS (
                         SELECT 1 FROM offers lo WHERE lo.partner_id = p.id AND lo.status = 'active'
                           AND (lo.valid_from IS NULL OR lo.valid_from <= CURRENT_DATE) AND (lo.valid_to IS NULL OR lo.valid_to >= CURRENT_DATE)
                           AND (lo.all_branches OR EXISTS (SELECT 1 FROM offer_branches lob WHERE lob.offer_id = lo.id AND lob.branch_id = b.id)))) AS has_live_offer
                FROM partners p`;

const SORT_SQL: Record<ListPartnersQuery["sortBy"], string> = {
  name: "lower(p.name_en)",
  category: "(SELECT lower(c.name_en) FROM categories c WHERE c.id = p.category_id)",
  branches: "branch_count",
  offers: "offer_count",
  createdAt: "p.created_at",
};

/** `categoryIds`: the chosen category and everything under it (the partner, or one of its branches, in it). */
export async function listPartners(filters: ListPartnersQuery, categoryIds: string[] | null) {
  const values: unknown[] = [filters.status];
  const where = ["p.status = $1"];
  const push = (value: unknown) => {
    values.push(value);
    return values.length;
  };
  if (filters.name) {
    const i = push(likePattern(filters.name));
    where.push(`(p.name_en ILIKE $${i} OR p.name_ar ILIKE $${i})`);
  }
  if (filters.branch) {
    const i = push(likePattern(filters.branch));
    where.push(`EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id
      AND (b.name_en ILIKE $${i} OR b.name_ar ILIKE $${i} OR b.address_en ILIKE $${i} OR b.address_ar ILIKE $${i}))`);
  }
  if (filters.email) {
    const i = push(likePattern(filters.email));
    where.push(`(p.email ILIKE $${i} OR EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.email ILIKE $${i}))`);
  }
  // The partner's phone or a branch's, matched on digits ("4444 0000" finds "+974 4444 0000")
  const digits = filters.phone?.replace(/\D/g, "");
  if (digits) {
    const i = push(`%${digits}%`);
    where.push(`(regexp_replace(COALESCE(p.phone, ''), '\\D', '', 'g') LIKE $${i} OR EXISTS (SELECT 1 FROM partner_branches b, unnest(b.phones) AS ph
      WHERE b.partner_id = p.id AND regexp_replace(ph, '\\D', '', 'g') LIKE $${i}))`);
  }
  if (categoryIds) {
    const i = push(categoryIds);
    where.push(`(p.category_id = ANY($${i}::uuid[]) OR EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.category_id = ANY($${i}::uuid[])))`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM partners p ${whereSql}`, values);
  values.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const dir = filters.sortDir === "desc" ? "DESC" : "ASC";
  const rows = await queryRows<PartnerRow>(
    `${SELECT} ${whereSql}
     ORDER BY ${SORT_SQL[filters.sortBy]} ${dir} NULLS LAST, lower(p.name_en), p.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

export async function partnerCounts() {
  const row = await queryOne<{ active: number; inactive: number }>(
    `SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'inactive')::int AS inactive FROM partners`,
  );
  return row ?? { active: 0, inactive: 0 };
}

export function findPartner(id: string, q: Queryable = db) {
  return queryOne<PartnerRow>(`${SELECT} WHERE p.id = $1`, [id], q);
}

/** Active partners, for choosing one on an offer. */
export function partnerOptions() {
  return queryRows<{ id: string; name_en: string; name_ar: string; category_id: string | null }>(
    `SELECT id, name_en, name_ar, category_id FROM partners WHERE status = 'active' ORDER BY lower(name_en)`,
  );
}

export async function insertPartner(
  values: {
    nameEn: string;
    nameAr: string;
    categoryId: string;
    phone: string | null;
    email: string | null;
    descriptionEn: string;
    descriptionAr: string;
    isActive: boolean;
  },
  userId: string,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO partners (name_en, name_ar, category_id, phone, email, status, created_by, updated_by, description_en, description_ar, joined_at, inactive_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, CASE WHEN $6 = 'active' THEN now() END, CASE WHEN $6 = 'active' THEN NULL ELSE 'no_branches' END)
     RETURNING id`,
    [
      values.nameEn,
      values.nameAr,
      values.categoryId,
      values.phone,
      values.email,
      values.isActive ? "active" : "inactive",
      userId,
      values.descriptionEn,
      values.descriptionAr,
    ],
  );
  return row!.id;
}

const COLUMNS: Record<string, string> = {
  nameEn: "name_en",
  nameAr: "name_ar",
  categoryId: "category_id",
  phone: "phone",
  email: "email",
  descriptionEn: "description_en",
  descriptionAr: "description_ar",
  status: "status",
  inactiveReason: "inactive_reason",
};

/** Branches whose category isn't inside `categoryIds` (the partner's new category and everything under it) move to `categoryId`. */
export async function moveBranchesInto(partnerId: string, categoryId: string, categoryIds: string[]) {
  await db.query(
    `UPDATE partner_branches SET category_id = $2 WHERE partner_id = $1 AND (category_id IS NULL OR NOT (category_id = ANY($3::uuid[])))`,
    [partnerId, categoryId, categoryIds],
  );
}

export async function updatePartner(id: string, changes: Record<string, unknown>, userId: string) {
  const sets: string[] = [];
  const values: unknown[] = [id, userId];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await db.query(`UPDATE partners SET ${sets.join(", ")}, updated_by = $2 WHERE id = $1`, values);
  // The first time it's active is when it joined ("new brands" in the app)
  await db.query(`UPDATE partners SET joined_at = now() WHERE id = $1 AND status = 'active' AND joined_at IS NULL`, [id]);
}

/**
 * Branches follow their offers and partners their branches (the database's sync_live_status): a
 * branch with no offer (active, in its dates, for it or all branches) becomes inactive, and active
 * again when it gets one; a partner with no active branch likewise. Ones an admin made inactive stay
 * so. One partner, or all of them (the daily job: offers start and end with the date).
 */
export async function syncLiveStatus(partnerId: string | null = null, q: Queryable = db) {
  const row = await queryOne<{ branches_changed: number; partners_changed: number }>(`SELECT * FROM sync_live_status($1)`, [partnerId], q);
  return { branches: row?.branches_changed ?? 0, partners: row?.partners_changed ?? 0 };
}
