import { queryRows } from "@/lib/db";

// The member's search history (member_recent_searches) and what they viewed (member_usage_events).

export interface RecentSearchRow {
  id: string;
  query: string;
  searched_at: Date;
}

/** Saved (or again): the latest wording and time, one row per different search; a removed one comes back. */
export async function saveRecentSearch(memberId: string, query: string, key: string, resultCount: number) {
  await queryRows(
    `INSERT INTO member_recent_searches (member_id, query, query_key, result_count)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (member_id, query_key) DO UPDATE
       SET query = EXCLUDED.query, result_count = EXCLUDED.result_count, searched_at = now(),
           search_count = member_recent_searches.search_count + 1, removed_at = NULL`,
    [memberId, query, key, resultCount],
  );
}

export function listRecentSearches(memberId: string, limit: number) {
  return queryRows<RecentSearchRow>(
    `SELECT id, query, searched_at FROM member_recent_searches
     WHERE member_id = $1 AND removed_at IS NULL ORDER BY searched_at DESC LIMIT $2`,
    [memberId, limit],
  );
}

/** Removed from the list (kept, marked removed). `id` null: all of them ("Clear All"). Returns how many. */
export async function removeRecentSearches(memberId: string, id: string | null) {
  const rows = await queryRows<{ id: string }>(
    `UPDATE member_recent_searches SET removed_at = now()
     WHERE member_id = $1 AND removed_at IS NULL AND ($2::uuid IS NULL OR id = $2::uuid) RETURNING id`,
    [memberId, id],
  );
  return rows.length;
}

/** What members searched most in the last 14 days (searches that found something), by how many members. */
export function trendingSearches(limit: number) {
  return queryRows<{ query: string; members: number }>(
    `SELECT (array_agg(query ORDER BY searched_at DESC))[1] AS query, count(DISTINCT member_id)::int AS members
     FROM member_recent_searches
     WHERE searched_at > now() - interval '14 days' AND result_count > 0
     GROUP BY query_key ORDER BY members DESC, max(searched_at) DESC LIMIT $1`,
    [limit],
  );
}

/** The branches this member viewed (a branch page, or an offer at it), the latest first. */
export function recentlyViewedBranches(memberId: string, limit: number) {
  return queryRows<{ branch_id: string; viewed_at: Date }>(
    `SELECT branch_id, max(occurred_at) AS viewed_at FROM member_usage_events
     WHERE member_id = $1 AND kind IN ('branch', 'offer') AND branch_id IS NOT NULL AND occurred_at > now() - interval '3 months'
     GROUP BY branch_id ORDER BY viewed_at DESC LIMIT $2`,
    [memberId, limit],
  );
}
