import { queryRows } from "@/lib/db";

// "Popular": what members open and find in searches (member_usage_events, all members, the last 90
// days). Recording never gets in the way of an answer: a failure is only logged.

const WINDOW = `occurred_at > now() - interval '90 days'`;

async function quietly(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    console.error("[usage] not recorded:", error instanceof Error ? error.message : error);
  }
}

/** The member opened a partner, a branch or an offer. The same one again within 10 seconds is dropped. */
export function recordOpen(event: { memberId: string; kind: "partner" | "branch" | "offer"; partnerId: string; branchId?: string | null; offerId?: string | null }) {
  return quietly(() =>
    queryRows(
      `INSERT INTO member_usage_events (member_id, kind, partner_id, branch_id, offer_id)
       SELECT $1, $2, $3, $4, $5
       WHERE NOT EXISTS (
         SELECT 1 FROM member_usage_events
         WHERE member_id = $1 AND kind = $2 AND partner_id = $3 AND branch_id IS NOT DISTINCT FROM $4 AND offer_id IS NOT DISTINCT FROM $5
           AND occurred_at > now() - interval '10 seconds'
       )`,
      [event.memberId, event.kind, event.partnerId, event.branchId ?? null, event.offerId ?? null],
    ),
  );
}

/** What a search found (the first page, up to 10), with the words. The same search again within 10 seconds is dropped. */
export function recordSearch(memberId: string, text: string, found: { partnerId: string | null; offerId?: string | null }[]) {
  const hits = found.slice(0, 10);
  if (hits.length === 0) return Promise.resolve();
  return quietly(() =>
    queryRows(
      `INSERT INTO member_usage_events (member_id, kind, search_text, partner_id, offer_id)
       SELECT $1, 'search', $2, h.partner_id, h.offer_id FROM unnest($3::uuid[], $4::uuid[]) AS h(partner_id, offer_id)
       WHERE NOT EXISTS (
         SELECT 1 FROM member_usage_events
         WHERE member_id = $1 AND kind = 'search' AND search_text = $2 AND occurred_at > now() - interval '10 seconds'
       )`,
      [memberId, text.slice(0, 80), hits.map((h) => h.partnerId), hits.map((h) => h.offerId ?? null)],
    ),
  );
}

/**
 * How popular each one is: every open and search hit in the last 90 days. A partner counts
 * everything about it (itself, its branches, its offers); a branch its opens and offers opened
 * there; an offer its own.
 */
export async function popularity(column: "partner_id" | "branch_id" | "offer_id", ids: string[]) {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await queryRows<{ id: string; n: number }>(
    `SELECT ${column} AS id, count(*)::int AS n FROM member_usage_events
     WHERE ${column} = ANY($1::uuid[]) AND ${WINDOW}
     GROUP BY ${column}`,
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** Category opens by all members (each category on its own; the caller adds up sub-categories). */
export async function categoryOpens() {
  const rows = await queryRows<{ id: string; n: number }>(
    `SELECT category_id AS id, count(*)::int AS n FROM member_usage_events
     WHERE kind = 'category' AND ${WINDOW}
     GROUP BY category_id`,
  );
  return new Map(rows.map((r) => [r.id, r.n]));
}
