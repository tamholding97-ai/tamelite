import type { MembershipPeriod } from "@/config/constants";
import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { anyTextFilter, dateRangeFilter, PHONE_KEY, phoneFilter, textFilter } from "@/utils/sql-filters";
import type { ListCardRequestsQuery } from "./card-requests.validation";
import type { CardRequestRow, CardRequestStatus } from "./card-requests.types";

const SELECT = `
  SELECT cr.id, cr.member_id, cr.name, cr.email, cr.phone, cr.card_type, cr.membership_period,
         ct.name_en AS card_type_name_en, ct.name_ar AS card_type_name_ar,
         cr.status, cr.note,
         cr.requested_by, rq.name AS requested_by_name,
         cr.reviewed_by, rv.name AS reviewed_by_name, cr.reviewed_at, cr.requested_at,
         cr.deleted_by, dl.name AS deleted_by_name, cr.deleted_at,
         mb.status AS member_status, mb.must_change_password AS member_must_change_password
  FROM card_requests cr
  LEFT JOIN members mb ON mb.id = cr.member_id
  LEFT JOIN card_types ct ON ct.key = cr.card_type
  LEFT JOIN users rq ON rq.id = cr.requested_by
  LEFT JOIN users rv ON rv.id = cr.reviewed_by
  LEFT JOIN users dl ON dl.id = cr.deleted_by`;

// Column -> SQL. Only these keys are ever put into ORDER BY. Card types sort by tier (their
// sort order: Free, Premium, VIP…), statuses by workflow order.
const SORT_SQL: Record<ListCardRequestsQuery["sortBy"], string> = {
  name: "lower(cr.name)",
  cardType: "ct.sort_order",
  requestedAt: "cr.requested_at",
  status: "CASE cr.status WHEN 'pending' THEN 1 WHEN 'approved' THEN 2 WHEN 'rejected' THEN 3 ELSE 4 END",
};

export async function listCardRequests(filters: ListCardRequestsQuery) {
  const q = { where: [] as string[], values: [] as unknown[] };
  if (filters.status) {
    q.values.push(filters.status);
    q.where.push(`cr.status = $${q.values.length}`);
  } else {
    q.where.push(`cr.status <> 'deleted'`); // deleted ones only when asked for
  }
  if (filters.cardType) {
    q.values.push(filters.cardType);
    q.where.push(`cr.card_type = $${q.values.length}`);
  }
  textFilter(q, "cr.name", filters.name);
  textFilter(q, "cr.email", filters.email);
  phoneFilter(q, "cr.phone", filters.phone);
  dateRangeFilter(q, "cr.requested_at", filters.dateFrom, filters.dateTo);
  anyTextFilter(q, { name: "cr.name", email: "cr.email", phone: "cr.phone" }, filters.search);
  const { where, values } = q;
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM card_requests cr ${whereSql}`, values);
  values.push(filters.limit, filters.offset);
  const dir = filters.sortDir === "desc" ? "DESC" : "ASC";
  const rows = await queryRows<CardRequestRow>(
    `${SELECT} ${whereSql}
     ORDER BY ${filters.pendingFirst ? "(cr.status = 'pending') DESC, " : ""}${SORT_SQL[filters.sortBy]} ${dir} NULLS LAST,
              cr.requested_at ${dir}, cr.id ${dir}
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

export function findCardRequestById(id: string, q: Queryable = db) {
  return queryOne<CardRequestRow>(`${SELECT} WHERE cr.id = $1`, [id], q);
}

/** Locks the request row so two reviewers can't approve it at the same time. */
export function lockCardRequest(id: string, q: Queryable) {
  return queryOne<{
    id: string;
    status: CardRequestStatus;
    member_id: string | null;
    name: string;
    email: string;
    phone: string | null;
    card_type: string;
    membership_period: MembershipPeriod | null;
  }>(
    `SELECT id, status, member_id, name, email, phone, card_type, membership_period FROM card_requests WHERE id = $1 FOR UPDATE`,
    [id],
    q,
  );
}


/** Whether this email / phone is already on a pending card request (other than `exceptId`). */
export async function findPendingConflict(email: string, phone: string | null, exceptId: string | null = null, q: Queryable = db) {
  const row = await queryOne<{ email: boolean; phone: boolean }>(
    `SELECT bool_or(lower(email) = lower($1)) AS email, bool_or(${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}) AS phone
     FROM card_requests WHERE status = 'pending' AND ($3::uuid IS NULL OR id <> $3)`,
    [email, phone, exceptId],
    q,
  );
  return { email: Boolean(row?.email), phone: Boolean(row?.phone) };
}

export async function insertCardRequest(input: {
  memberId?: string;
  name: string;
  email: string;
  phone?: string | null;
  cardType: string;
  membershipPeriod: MembershipPeriod;
  note?: string;
  requestedBy: string;
}) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO card_requests (member_id, name, email, phone, card_type, membership_period, note, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      input.memberId ?? null,
      input.name,
      input.email,
      input.phone || null,
      input.cardType,
      input.membershipPeriod,
      input.note || null,
      input.requestedBy,
    ],
  );
  return row!.id;
}

export async function updateCardRequest(
  id: string,
  values: { name: string; email: string; phone: string | null; cardType: string; membershipPeriod: MembershipPeriod; note?: string },
  q: Queryable,
) {
  await q.query(
    `UPDATE card_requests
     SET name = $2, email = $3, phone = $4, card_type = $5, membership_period = $6, note = COALESCE($7, note)
     WHERE id = $1`,
    [id, values.name, values.email, values.phone, values.cardType, values.membershipPeriod, values.note ?? null],
  );
}

/** Soft delete: the row stays, marked deleted with who and when. */
export async function markCardRequestDeleted(id: string, deletedBy: string, q: Queryable) {
  await q.query(`UPDATE card_requests SET status = 'deleted', deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, deletedBy]);
}

export async function markReviewed(
  id: string,
  change: { status: "approved" | "rejected"; note?: string; reviewedBy: string; memberId?: string | null },
  q: Queryable,
) {
  await q.query(
    `UPDATE card_requests
     SET status = $2, note = COALESCE($3, note), reviewed_by = $4, reviewed_at = now(),
         member_id = COALESCE($5, member_id)
     WHERE id = $1`,
    [id, change.status, change.note || null, change.reviewedBy, change.memberId ?? null],
  );
}

export function memberExists(id: string) {
  return queryOne<{ id: string }>(`SELECT id FROM members WHERE id = $1 AND status NOT IN ('deactivated', 'deleted')`, [id]);
}

type MemberLookup = { id: string; name: string; email: string; status: string };

export function lockMemberById(id: string, q: Queryable) {
  return queryOne<MemberLookup>(`SELECT id, name, email, status FROM members WHERE id = $1 FOR UPDATE`, [id], q);
}


/** Gives an existing member the requested card type (the period is started separately). */
export async function activateMemberCard(memberId: string, cardType: string, q: Queryable) {
  await q.query(`UPDATE members SET status = 'active', plan = $2 WHERE id = $1`, [memberId, cardType]);
}

/** Registers a member from an approved dashboard request, with a temporary password to change on first sign-in. */
export async function insertMemberFromRequest(
  input: { name: string; email: string; phone: string | null; cardType: string; passwordHash: string },
  q: Queryable,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO members (name, email, phone, status, plan, password_hash, must_change_password, source)
     VALUES ($1, lower($2), $3, 'active', $4, $5, true, 'admin_request')
     RETURNING id`,
    [input.name, input.email, input.phone, input.cardType, input.passwordHash],
    q,
  );
  return row!.id;
}
