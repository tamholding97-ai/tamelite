import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { anyTextFilter, dateRangeFilter, PHONE_KEY, phoneFilter, textFilter } from "@/utils/sql-filters";
import { SAVED_SQL, SEGMENT_SQL } from "./member-segments";
import type { MemberRow, MemberStatus } from "./members.types";
import type { ListMembersQuery } from "./members.validation";

export { PHONE_KEY };

const SELECT = `
  SELECT m.id, m.name, m.email, m.phone, m.status, m.source, m.plan,
         ct.name_en AS card_type_name_en, ct.name_ar AS card_type_name_ar,
         m.card_activated_at, m.must_change_password, m.created_at, m.two_factor_enabled,
         m.status_changed_at, m.status_changed_by, sc.name AS status_changed_by_name,
         m.closed_by_member_at, m.close_reason,
         m.card_number, m.membership_period, m.membership_start::text AS membership_start,
         m.membership_end::text AS membership_end, (m.membership_end - CURRENT_DATE) AS days_left,
         (SELECT mp.note FROM membership_periods mp WHERE mp.member_id = m.id ORDER BY mp.start_date DESC, mp.created_at DESC LIMIT 1) AS membership_note,
         m.last_active_at, m.app_time_seconds::int AS app_time_seconds, ${SAVED_SQL}::text AS total_saved
  FROM members m
  LEFT JOIN card_types ct ON ct.key = m.plan
  LEFT JOIN users sc ON sc.id = m.status_changed_by`;

// Column -> SQL; only these keys reach ORDER BY. Card types sort by tier, statuses by lifecycle.
const SORT_SQL: Record<ListMembersQuery["sortBy"], string> = {
  name: "lower(m.name)",
  cardNumber: "m.card_number",
  cardType: "ct.sort_order",
  membershipStart: "m.membership_start",
  membershipEnd: "COALESCE(m.membership_end, 'infinity'::date)", // lifetime sorts last
  status: "CASE m.status WHEN 'active' THEN 1 WHEN 'waiting' THEN 2 WHEN 'suspended' THEN 3 WHEN 'expired' THEN 4 WHEN 'deactivated' THEN 5 ELSE 6 END",
  source: "m.source",
  lastActive: "m.last_active_at",
  timeOnApp: "m.app_time_seconds",
  saved: SAVED_SQL,
  createdAt: "m.created_at",
};

export async function listMembers(filters: ListMembersQuery) {
  const q = { where: [] as string[], values: [] as unknown[] };
  textFilter(q, "m.name", filters.name);
  textFilter(q, "m.email", filters.email);
  textFilter(q, "m.card_number", filters.cardNumber?.replace(/[\s-]/g, ""));
  phoneFilter(q, "m.phone", filters.phone);
  anyTextFilter(q, { name: "m.name", email: "m.email", phone: "m.phone" }, filters.search);
  dateRangeFilter(q, "m.created_at", filters.dateFrom, filters.dateTo);
  if (filters.cardType) {
    q.values.push(filters.cardType);
    q.where.push(`m.plan = $${q.values.length}`);
  }
  if (filters.status) {
    q.values.push(filters.status);
    q.where.push(`m.status = $${q.values.length}`);
  } else {
    q.where.push(`m.status NOT IN ('deactivated', 'deleted')`); // deactivated and deleted members only when asked for
  }
  if (filters.source) {
    q.values.push(filters.source);
    q.where.push(`m.source = $${q.values.length}`);
  }
  if (filters.segment) q.where.push(`(${SEGMENT_SQL[filters.segment]})`);
  const whereSql = q.where.length ? `WHERE ${q.where.join(" AND ")}` : "";
  const { values } = q;

  const total = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM members m ${whereSql}`, values);
  values.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const dir = filters.sortDir === "desc" ? "DESC" : "ASC";
  const rows = await queryRows<MemberRow>(
    `${SELECT}
     ${whereSql}
     ORDER BY ${SORT_SQL[filters.sortBy]} ${dir} NULLS LAST, m.created_at ${dir}, m.id ${dir}
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

/** Whether another current member (not `exceptId`) already has this email / phone. */
export async function findMemberConflict(email: string | null, phone: string | null, exceptId: string | null, q: Queryable = db) {
  const row = await queryOne<{ email: boolean; phone: boolean }>(
    `SELECT bool_or($1::text IS NOT NULL AND lower(email) = lower($1)) AS email,
            bool_or($2::text IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}) AS phone
     FROM members
     WHERE status <> 'deleted' AND ($3::uuid IS NULL OR id <> $3)
       AND (($1::text IS NOT NULL AND lower(email) = lower($1)) OR ($2::text IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}))`,
    [email, phone, exceptId],
    q,
  );
  return { email: Boolean(row?.email), phone: Boolean(row?.phone) };
}

export function findMemberById(id: string, q: Queryable = db) {
  return queryOne<MemberRow>(`${SELECT} WHERE m.id = $1`, [id], q);
}

export function lockMember(id: string, q: Queryable) {
  return queryOne<{
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    status: MemberStatus;
    plan: string | null;
    must_change_password: boolean;
    membership_period: string | null;
    membership_ended: boolean;
  }>(
    `SELECT id, name, email, phone, status, plan, must_change_password, membership_period,
            COALESCE(membership_end < CURRENT_DATE, false) AS membership_ended
     FROM members WHERE id = $1 FOR UPDATE`,
    [id],
    q,
  );
}

export async function updateMember(
  id: string,
  values: { name: string; email: string | null; phone: string | null; cardType: string | null },
  q: Queryable,
) {
  // A card turns on (card_activated_at) the first time an active member has a card type
  await q.query(
    `UPDATE members
     SET name = $2, email = lower($3), phone = $4, plan = $5,
         card_activated_at = CASE WHEN status = 'active' AND $5::text IS NOT NULL
                                  THEN COALESCE(card_activated_at, now()) ELSE card_activated_at END
     WHERE id = $1`,
    [id, values.name, values.email, values.phone, values.cardType],
  );
}

/** Suspend / reactivate / deactivate. The row always stays; who and when are recorded. */
/**
 * Turns off a member's two-factor authentication (they lost their phone and backup codes): the
 * secret and any pending sign-in challenge are cleared, their backup codes stop working. Records
 * which admin did it. Returns false when it was already off.
 */
export async function turnOffTwoFactor(id: string, adminId: string, q: Queryable) {
  const { rowCount } = await q.query(
    `UPDATE members SET two_factor_enabled = false, two_factor_secret = NULL, two_factor_last_step = NULL,
                        two_factor_challenge_hash = NULL, two_factor_challenge_expires_at = NULL, two_factor_challenge_context = NULL,
                        two_factor_failed_attempts = 0, two_factor_failed_since = NULL, two_factor_locked_until = NULL,
                        two_factor_changed_at = now(), two_factor_changed_by = $2
     WHERE id = $1 AND two_factor_enabled`,
    [id, adminId],
  );
  if (!rowCount) return false;
  await q.query(
    `UPDATE member_two_factor_backup_codes SET revoked_at = now() WHERE member_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
    [id],
  );
  return true;
}

/** Gives a member a card type (before their first membership period starts). */
export async function setMemberPlan(id: string, plan: string, q: Queryable) {
  await q.query(`UPDATE members SET plan = $2 WHERE id = $1`, [id, plan]);
}

export async function setMemberStatus(id: string, status: MemberStatus, changedBy: string, q: Queryable) {
  await q.query(
    `UPDATE members
     SET status = CASE WHEN $2 = 'active' AND membership_end < CURRENT_DATE THEN 'expired' ELSE $2 END,
         status_changed_at = now(), status_changed_by = $3,

         card_activated_at = CASE WHEN $2 = 'active' AND plan IS NOT NULL
                                  THEN COALESCE(card_activated_at, now()) ELSE card_activated_at END
     WHERE id = $1`,
    [id, status, changedBy],
  );
}

/** A new temporary password (hash) the member must change at next sign-in. */
export async function setTemporaryPassword(id: string, passwordHash: string, q: Queryable) {
  await q.query(`UPDATE members SET password_hash = $2, must_change_password = true WHERE id = $1`, [id, passwordHash]);
}
