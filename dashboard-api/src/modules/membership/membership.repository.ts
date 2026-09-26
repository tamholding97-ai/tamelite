import { queryOne, queryRows, type Queryable } from "@/lib/db";
import type { MembershipPeriod } from "@/config/constants";

// Length of each period. Lifetime has no end date.
const PERIOD_INTERVAL: Record<MembershipPeriod, string | null> = {
  "1_month": "1 month",
  "3_months": "3 months",
  "1_year": "1 year",
  lifetime: null,
};

/**
 * Starts a membership period for a member and records it in membership_periods.
 * - Start: the day after their current end date if it hasn't passed (a renewal follows on
 *   without a gap or overlap), otherwise today.
 * - End: the day before the same date one period later (1 month from 24 Sep ends 23 Oct);
 *   none for lifetime.
 * Also gives them a card number if they don't have one, and makes an expired / waiting member
 * active again. Dates come back as YYYY-MM-DD.
 */
export async function startMembershipPeriod(
  input: {
    memberId: string;
    period: MembershipPeriod;
    source: "approval" | "renewal";
    createdBy: string;
    cardRequestId?: string | null;
  },
  q: Queryable,
) {
  const row = await queryOne<{ start_date: string; end_date: string | null; plan: string | null }>(
    `WITH current AS (
       SELECT CASE WHEN membership_end >= CURRENT_DATE THEN membership_end + 1 ELSE CURRENT_DATE END AS start_date
       FROM members WHERE id = $1
     )
     UPDATE members m
     SET membership_period = $2,
         membership_start  = current.start_date,
         membership_end    = CASE WHEN $3::interval IS NULL THEN NULL
                                  ELSE (current.start_date + $3::interval - interval '1 day')::date END,
         card_number       = COALESCE(m.card_number, next_card_number()),
         card_activated_at = COALESCE(m.card_activated_at, now()),
         status_changed_at = CASE WHEN m.status IN ('expired', 'waiting') THEN now() ELSE m.status_changed_at END,
         status_changed_by = CASE WHEN m.status IN ('expired', 'waiting') THEN $4::uuid ELSE m.status_changed_by END,
         status            = CASE WHEN m.status IN ('expired', 'waiting') THEN 'active' ELSE m.status END
     FROM current
     WHERE m.id = $1
     RETURNING m.membership_start::text AS start_date, m.membership_end::text AS end_date, m.plan`,
    [input.memberId, input.period, PERIOD_INTERVAL[input.period], input.createdBy],
    q,
  );
  if (!row) throw new Error(`Member ${input.memberId} not found`);

  await q.query(
    `INSERT INTO membership_periods (member_id, period, start_date, end_date, card_type, source, card_request_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [input.memberId, input.period, row.start_date, row.end_date, row.plan, input.source, input.cardRequestId ?? null, input.createdBy],
  );
  return { startDate: row.start_date, endDate: row.end_date };
}

// ---------------------------------------------------------------- daily job queries

/** Active memberships whose end date has passed become expired. Returns those members. */
export function expireEndedMemberships(q: Queryable) {
  return queryRows<{ id: string; membership_end: string }>(
    `UPDATE members
     SET status = 'expired', status_changed_at = now(), status_changed_by = NULL
     WHERE status = 'active' AND membership_end < CURRENT_DATE
     RETURNING id, membership_end::text AS membership_end`,
    [],
    q,
  );
}

export interface ReminderCandidate {
  member_id: string;
  name: string;
  email: string | null;
  card_number: string | null;
  membership_end: string;
  days_left: number;
  card_type_name_en: string | null;
  card_type_name_ar: string | null;
}

/** Active members whose membership ends within the next 15 days (today included). */
export function findMembershipsEndingSoon(q: Queryable) {
  return queryRows<ReminderCandidate>(
    `SELECT m.id AS member_id, m.name, m.email, m.card_number, m.membership_end::text AS membership_end,
            (m.membership_end - CURRENT_DATE) AS days_left,
            ct.name_en AS card_type_name_en, ct.name_ar AS card_type_name_ar
     FROM members m
     LEFT JOIN card_types ct ON ct.key = m.plan
     WHERE m.status = 'active' AND m.membership_end BETWEEN CURRENT_DATE AND CURRENT_DATE + 15`,
    [],
    q,
  );
}

export type ReminderKind = "renewal_15_days" | "renewal_last_day";

/**
 * Claims the right to send one reminder. True for the first attempt, or for a retry of a failed
 * one (up to 3 attempts); false if it was already sent or is being sent by another run.
 */
export async function claimReminder(memberId: string, kind: ReminderKind, periodEnd: string, q: Queryable) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO membership_notifications (member_id, kind, period_end, status)
     VALUES ($1, $2, $3, 'sending')
     ON CONFLICT (member_id, kind, period_end) DO UPDATE
       SET status = 'sending', attempts = membership_notifications.attempts + 1, error = NULL
       WHERE membership_notifications.status = 'failed' AND membership_notifications.attempts < 3
     RETURNING id`,
    [memberId, kind, periodEnd],
    q,
  );
  return row?.id ?? null;
}

export async function finishReminder(id: string, result: { sent: boolean; error?: string }, q: Queryable) {
  await q.query(
    `UPDATE membership_notifications
     SET status = $2, error = $3, sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
     WHERE id = $1`,
    [id, result.sent ? "sent" : "failed", result.error ?? null],
  );
}
