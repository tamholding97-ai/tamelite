import { queryOne } from "@/lib/db";

// Groups of members to act on (Members -> quick filters, Notifications -> send to a segment). Each is
// a condition on `members m`, worked out when asked (never stored), so it's always current.
export const MEMBER_SEGMENTS = ["inactive", "expiring", "neverRedeemed", "topSavers"] as const;
export type MemberSegment = (typeof MEMBER_SEGMENTS)[number];

const REDEEMED = `SELECT 1 FROM offer_redemptions r WHERE r.member_id = m.id AND r.status = 'redeemed'`;

export const SEGMENT_SQL: Record<MemberSegment, string> = {
  // Active, but no app use for 30 days (or never): may not renew
  inactive: `m.status = 'active' AND (m.last_active_at IS NULL OR m.last_active_at < now() - interval '30 days')`,
  // Membership ends within 30 days: remind them to renew
  expiring: `m.status = 'active' AND m.membership_end BETWEEN CURRENT_DATE AND CURRENT_DATE + 30`,
  // On a paid card but never used an offer: haven't seen the value yet
  neverRedeemed: `m.status = 'active' AND EXISTS (SELECT 1 FROM card_types t WHERE t.key = m.plan AND NOT t.is_free) AND NOT EXISTS (${REDEEMED})`,
  // Have saved with offers (the list sorts them by what they saved)
  topSavers: `m.status = 'active' AND EXISTS (${REDEEMED})`,
};

/** What a member has saved with offers (for sorting top savers). */
export const SAVED_SQL = `(SELECT COALESCE(sum(r.savings), 0) FROM offer_redemptions r WHERE r.member_id = m.id AND r.status = 'redeemed')`;

/** How many members are in each segment now. */
export async function segmentCounts() {
  const row = await queryOne<Record<MemberSegment, number>>(
    `SELECT ${MEMBER_SEGMENTS.map((s) => `count(*) FILTER (WHERE ${SEGMENT_SQL[s]})::int AS "${s}"`).join(", ")} FROM members m`,
  );
  return Object.fromEntries(MEMBER_SEGMENTS.map((s) => [s, row?.[s] ?? 0])) as Record<MemberSegment, number>;
}
