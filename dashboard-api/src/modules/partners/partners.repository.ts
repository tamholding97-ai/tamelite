import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { likePattern } from "@/utils/validation";
import type { ListPartnersQuery } from "./partners.validation";

export interface PartnerRow {
  id: string;
  name_en: string;
  name_ar: string;
  phone: string | null;
  email: string | null;
  status: "active" | "inactive";
  offer_count: number;
  created_at: Date;
  updated_at: Date;
}

const SELECT = `SELECT p.id, p.name_en, p.name_ar, p.phone, p.email, p.status, p.created_at, p.updated_at,
                       (SELECT count(*)::int FROM offers o WHERE o.partner_id = p.id AND o.status = 'active') AS offer_count
                FROM partners p`;

export async function listPartners(filters: ListPartnersQuery) {
  const values: unknown[] = [filters.status];
  const where = ["p.status = $1"];
  if (filters.search) {
    values.push(likePattern(filters.search));
    const i = values.length;
    // By name, or a branch's name or address
    where.push(`(p.name_en ILIKE $${i} OR p.name_ar ILIKE $${i} OR EXISTS (
      SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id
        AND (b.name_en ILIKE $${i} OR b.name_ar ILIKE $${i} OR b.address_en ILIKE $${i} OR b.address_ar ILIKE $${i})))`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM partners p ${whereSql}`, values);
  values.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const rows = await queryRows<PartnerRow>(
    `${SELECT} ${whereSql} ORDER BY lower(p.name_en), p.id LIMIT $${values.length - 1} OFFSET $${values.length}`,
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
  return queryRows<{ id: string; name_en: string; name_ar: string }>(
    `SELECT id, name_en, name_ar FROM partners WHERE status = 'active' ORDER BY lower(name_en)`,
  );
}

export async function insertPartner(
  values: { nameEn: string; nameAr: string; phone: string | null; email: string | null; isActive: boolean },
  userId: string,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO partners (name_en, name_ar, phone, email, status, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
    [values.nameEn, values.nameAr, values.phone, values.email, values.isActive ? "active" : "inactive", userId],
  );
  return row!.id;
}

const COLUMNS: Record<string, string> = {
  nameEn: "name_en",
  nameAr: "name_ar",
  phone: "phone",
  email: "email",
  status: "status",
};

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
}
