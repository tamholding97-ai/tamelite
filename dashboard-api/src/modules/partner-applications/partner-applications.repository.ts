import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { likePattern } from "@/utils/validation";
import type { ListApplicationsQuery } from "./partner-applications.validation";

export interface ApplicationRow {
  id: string;
  member_id: string | null;
  member_name: string | null;
  business_name: string;
  category_id: string;
  locations_count: number;
  contact_name: string;
  phone: string;
  email: string;
  website: string | null;
  about: string;
  status: "pending" | "approved" | "rejected";
  review_note: string;
  reviewed_by_name: string | null;
  reviewed_at: Date | null;
  partner_id: string | null;
  partner_name: string | null;
  partner_code: string | null;
  partner_active: boolean | null;
  created_at: Date;
}

const SELECT = `
  SELECT a.id, a.member_id, mb.name AS member_name, a.business_name, a.category_id, a.locations_count, a.contact_name, a.phone,
         a.email, a.website, a.about, a.status, a.review_note, u.name AS reviewed_by_name, a.reviewed_at, a.partner_id,
         p.name_en AS partner_name, p.code AS partner_code, p.status = 'active' AS partner_active, a.created_at
  FROM partner_applications a
  LEFT JOIN members mb ON mb.id = a.member_id
  LEFT JOIN users u ON u.id = a.reviewed_by
  LEFT JOIN partners p ON p.id = a.partner_id`;

export async function listApplications(filters: ListApplicationsQuery) {
  const values: unknown[] = [filters.status];
  const where = ["a.status = $1"];
  if (filters.search) {
    values.push(likePattern(filters.search));
    const i = values.length;
    where.push(`(a.business_name ILIKE $${i} OR a.contact_name ILIKE $${i} OR a.email ILIKE $${i} OR a.phone ILIKE $${i})`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM partner_applications a ${whereSql}`, values);
  values.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const rows = await queryRows<ApplicationRow>(
    `${SELECT} ${whereSql} ORDER BY a.created_at ${filters.status === "pending" ? "ASC" : "DESC"}, a.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.n ?? 0 };
}

export async function applicationCounts() {
  const row = await queryOne<{ pending: number; approved: number; rejected: number }>(
    `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status = 'approved')::int AS approved,
            count(*) FILTER (WHERE status = 'rejected')::int AS rejected FROM partner_applications`,
  );
  return row ?? { pending: 0, approved: 0, rejected: 0 };
}

export function findApplication(id: string, q: Queryable = db) {
  return queryOne<ApplicationRow>(`${SELECT} WHERE a.id = $1`, [id], q);
}

/** Locks a pending application for the decision (null if it's already decided). */
export function lockPendingApplication(id: string, q: Queryable) {
  return queryOne<ApplicationRow>(`SELECT * FROM partner_applications WHERE id = $1 AND status = 'pending' FOR UPDATE`, [id], q);
}

export async function decideApplication(
  id: string,
  decision: { status: "approved" | "rejected"; note: string; partnerId: string | null },
  userId: string,
  q: Queryable,
) {
  await q.query(
    `UPDATE partner_applications SET status = $2, review_note = $3, partner_id = $4, reviewed_by = $5, reviewed_at = now() WHERE id = $1`,
    [id, decision.status, decision.note, decision.partnerId, userId],
  );
}

/** A new partner made from an application: inactive until it's finished (branches, logo, offers). */
export async function insertPartnerFromApplication(a: ApplicationRow, userId: string, q: Queryable) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO partners (name_en, name_ar, category_id, phone, email, description_en, status, created_by, updated_by)
     VALUES ($1, $1, $2, $3, $4, $5, 'inactive', $6, $6) RETURNING id`,
    [a.business_name, a.category_id, a.phone, a.email.toLowerCase(), a.about.slice(0, 2000), userId],
    q,
  );
  return row!.id;
}
