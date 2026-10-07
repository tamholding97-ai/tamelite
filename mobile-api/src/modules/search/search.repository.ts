import { queryRows } from "@/lib/db";
import { BRANCH_HAS_OFFER } from "@/modules/offers/offers.repository";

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

export type MatchKind = "branch" | "location" | "partner" | "category" | "offer";

/**
 * The global search: every open branch that something matching `pattern` leads to. A branch matches
 * by its own name or address, its popular location (mall, area...), its partner's name, its category
 * (or the one above it), or a live offer valid there (title or description). One row per branch and
 * kind, with the texts that matched (to rank them). The caller keeps only branches the app shows.
 */
export function findBranchMatches(pattern: string) {
  return queryRows<{ branch_id: string; kind: MatchKind; texts: string[] }>(
    `WITH open AS (
       SELECT b.id, b.partner_id, b.name_en, b.name_ar, b.address_en, b.address_ar, b.location_id, COALESCE(b.category_id, p.category_id) AS category_id,
              p.name_en AS partner_en, p.name_ar AS partner_ar
       FROM partner_branches b JOIN partners p ON p.id = b.partner_id
       WHERE b.status = 'active' AND p.status = 'active' AND ${BRANCH_HAS_OFFER}
     )
     SELECT id AS branch_id, 'branch' AS kind, ARRAY[name_en, name_ar, address_en, address_ar] AS texts FROM open
     WHERE name_en ILIKE $1 OR name_ar ILIKE $1 OR address_en ILIKE $1 OR address_ar ILIKE $1
     UNION ALL
     SELECT o.id, 'location', ARRAY[l.name_en, l.name_ar] FROM open o JOIN popular_locations l ON l.id = o.location_id AND l.status = 'active'
     WHERE l.name_en ILIKE $1 OR l.name_ar ILIKE $1
     UNION ALL
     SELECT id, 'partner', ARRAY[partner_en, partner_ar] FROM open WHERE partner_en ILIKE $1 OR partner_ar ILIKE $1
     UNION ALL
     SELECT o.id, 'category', ARRAY[c.name_en, c.name_ar] FROM open o
     JOIN categories c ON (c.id = o.category_id OR c.id = (SELECT parent_id FROM categories WHERE id = o.category_id)) AND c.is_active
     WHERE c.name_en ILIKE $1 OR c.name_ar ILIKE $1
     UNION ALL
     SELECT b.id, 'offer', array_agg(f.title_en) || array_agg(f.title_ar) FROM open b
     JOIN offers f ON f.partner_id = b.partner_id AND f.status = 'active'
       AND (f.valid_from IS NULL OR f.valid_from <= CURRENT_DATE) AND (f.valid_to IS NULL OR f.valid_to >= CURRENT_DATE)
       AND (f.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = f.id AND ob.branch_id = b.id))
     WHERE f.title_en ILIKE $1 OR f.title_ar ILIKE $1 OR f.description_en ILIKE $1 OR f.description_ar ILIKE $1
     GROUP BY b.id`,
    [pattern],
  );
}

/** Each branch's best live offer (the biggest saving, else the newest): for search by type = offers. */
export function bestOfferByBranch(branchIds: string[]) {
  if (branchIds.length === 0) return Promise.resolve([] as { branch_id: string; title_en: string; title_ar: string }[]);
  return queryRows<{ branch_id: string; title_en: string; title_ar: string }>(
    `SELECT DISTINCT ON (b.id) b.id AS branch_id, f.title_en, f.title_ar
     FROM partner_branches b
     JOIN offers f ON f.partner_id = b.partner_id AND f.status = 'active'
       AND (f.valid_from IS NULL OR f.valid_from <= CURRENT_DATE) AND (f.valid_to IS NULL OR f.valid_to >= CURRENT_DATE)
       AND (f.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = f.id AND ob.branch_id = b.id))
     WHERE b.id = ANY($1::uuid[])
     ORDER BY b.id, (f.original_price - f.offer_price) DESC NULLS LAST, f.created_at DESC`,
    [branchIds],
  );
}
