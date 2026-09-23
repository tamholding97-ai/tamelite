import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import type { CardRequestRow, CardRequestStatus, CardType } from "./card-requests.types";

const SELECT = `
  SELECT cr.id, cr.member_id, cr.name, cr.email, cr.phone, cr.card_type, cr.status, cr.note,
         cr.reviewed_by, u.name AS reviewed_by_name, cr.reviewed_at, cr.requested_at
  FROM card_requests cr
  LEFT JOIN users u ON u.id = cr.reviewed_by`;

export async function listCardRequests(filters: { status?: CardRequestStatus; cardType?: CardType; limit: number; offset: number }) {
  const where: string[] = [];
  const values: unknown[] = [];
  if (filters.status) {
    values.push(filters.status);
    where.push(`cr.status = $${values.length}`);
  }
  if (filters.cardType) {
    values.push(filters.cardType);
    where.push(`cr.card_type = $${values.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM card_requests cr ${whereSql}`, values);
  values.push(filters.limit, filters.offset);
  const rows = await queryRows<CardRequestRow>(
    `${SELECT} ${whereSql}
     ORDER BY cr.requested_at DESC, cr.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

export function findCardRequestById(id: string, q: Queryable = db, { lock = false } = {}) {
  return queryOne<CardRequestRow>(`${SELECT} WHERE cr.id = $1 ${lock ? "FOR UPDATE OF cr" : ""}`, [id], q);
}

export function findPendingByEmail(email: string) {
  return queryOne<{ id: string }>(
    `SELECT id FROM card_requests WHERE lower(email) = lower($1) AND status = 'pending' LIMIT 1`,
    [email],
  );
}

export async function insertCardRequest(input: {
  memberId?: string;
  name: string;
  email: string;
  phone?: string;
  cardType: CardType;
  note?: string;
}) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO card_requests (member_id, name, email, phone, card_type, note)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [input.memberId ?? null, input.name, input.email, input.phone || null, input.cardType, input.note || null],
  );
  return row!.id;
}

export async function markReviewed(
  id: string,
  change: { status: "approved" | "rejected"; note?: string; reviewedBy: string },
  q: Queryable,
) {
  await q.query(
    `UPDATE card_requests
     SET status = $2, note = COALESCE($3, note), reviewed_by = $4, reviewed_at = now()
     WHERE id = $1`,
    [id, change.status, change.note || null, change.reviewedBy],
  );
}

export function memberExists(id: string) {
  return queryOne<{ id: string }>(`SELECT id FROM members WHERE id = $1`, [id]);
}

/** Approval turns the member's card on with the requested plan. */
export async function activateMemberCard(memberId: string, cardType: CardType, q: Queryable) {
  await q.query(
    `UPDATE members
     SET status = 'active', plan = $2, card_activated_at = COALESCE(card_activated_at, now())
     WHERE id = $1 AND status <> 'suspended'`,
    [memberId, cardType],
  );
}
