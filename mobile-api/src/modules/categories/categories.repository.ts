import { BRANCH_HAS_OFFER } from "@/modules/offers/offers.repository";
import { db, queryOne, queryRows, type Queryable } from "@/lib/db";

export interface CategoryRow {
  id: string;
  parent_id: string | null;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  icon: string;
  sort_order: number;
  is_active: boolean;
  restricted: boolean;
  icon_key: string | null;
  icon_svg: string | null;
  card_types: string[];
}

export function listCategoryRows(q: Queryable = db) {
  return queryRows<CategoryRow>(
    `SELECT c.id, c.parent_id, c.name_en, c.name_ar, c.description_en, c.description_ar, c.icon, c.sort_order, c.is_active, c.restricted, c.icon_key, c.icon_svg,
            COALESCE(ARRAY(SELECT cct.card_type_key FROM category_card_types cct WHERE cct.category_id = c.id), '{}') AS card_types
     FROM categories c ORDER BY c.sort_order, c.name_en`,
    [],
    q,
  );
}

export function listActivePlans(q: Queryable = db) {
  return queryRows<{ key: string; name_en: string; name_ar: string }>(
    `SELECT key, name_en, name_ar FROM card_types WHERE is_active ORDER BY sort_order, name_en`,
    [],
    q,
  );
}

/** How often this member opened each category in the last 90 days (server time), and when last. */
export function memberCategoryUsage(memberId: string) {
  return queryRows<{ category_id: string; opens: number; last_opened: Date }>(
    `SELECT category_id, count(*)::int AS opens, max(occurred_at) AS last_opened
     FROM member_usage_events
     WHERE member_id = $1 AND kind = 'category' AND occurred_at > now() - interval '90 days'
     GROUP BY category_id`,
    [memberId],
  );
}

/** The card type that decides what the member can open; an expired member counts as on the Free card. */
/** The categories that have an open branch with a live offer (the branch's category, else its partner's). */
export async function categoriesWithContent() {
  const rows = await queryRows<{ category_id: string }>(
    `SELECT DISTINCT COALESCE(b.category_id, p.category_id) AS category_id
     FROM partner_branches b JOIN partners p ON p.id = b.partner_id
     WHERE b.status = 'active' AND p.status = 'active' AND ${BRANCH_HAS_OFFER} AND COALESCE(b.category_id, p.category_id) IS NOT NULL`,
  );
  return new Set(rows.map((r) => r.category_id));
}

export async function memberPlan(memberId: string) {
  const row = await queryOne<{ plan: string | null }>(
    `SELECT CASE WHEN status = 'expired'
                 THEN (SELECT key FROM card_types WHERE is_active AND is_free ORDER BY sort_order, created_at LIMIT 1)
                 ELSE plan END AS plan
     FROM members WHERE id = $1`,
    [memberId],
  );
  return row?.plan ?? null;
}

/**
 * Records one open. The same thing opened again within 10 seconds (screen re-drawn, double tap) is
 * dropped. Returns whether it was recorded.
 */
export async function insertUsageEvent(row: {
  memberId: string;
  kind: "category" | "screen";
  categoryId: string | null;
  screen: string | null;
  platform: string | null;
  appVersion: string | null;
}) {
  const inserted = await queryRows<{ id: string }>(
    `INSERT INTO member_usage_events (member_id, kind, category_id, screen, platform, app_version)
     SELECT $1, $2, $3, $4, $5, $6
     WHERE NOT EXISTS (
       SELECT 1 FROM member_usage_events
       WHERE member_id = $1 AND kind = $2 AND category_id IS NOT DISTINCT FROM $3 AND screen IS NOT DISTINCT FROM $4
         AND occurred_at > now() - interval '10 seconds'
     )
     RETURNING id`,
    [row.memberId, row.kind, row.categoryId, row.screen, row.platform, row.appVersion],
  );
  return inserted.length > 0;
}

/**
 * Interest in each category over the last 3 months (server time): category opens, plus opens of
 * partners, branches and offers in it (a branch's category, else its partner's; a partner counts
 * for the categories of its open branches; an offer for the branch it was opened at, else the
 * categories it's in). `memberId`: this member's; null: all members' (what's popular).
 */
export function categoryInterest(memberId: string | null) {
  return queryRows<{ category_id: string; uses: number; last_used: Date }>(
    `WITH ev AS (
       SELECT id, kind, category_id, partner_id, branch_id, offer_id, occurred_at FROM member_usage_events
       WHERE occurred_at > now() - interval '3 months' AND kind IN ('category', 'partner', 'branch', 'offer')
         AND ($1::uuid IS NULL OR member_id = $1::uuid)
     ), hits AS (
       SELECT id, occurred_at, category_id FROM ev WHERE kind = 'category'
       UNION
       SELECT ev.id, ev.occurred_at, COALESCE(b.category_id, p.category_id)
       FROM ev JOIN partner_branches b ON b.id = ev.branch_id JOIN partners p ON p.id = b.partner_id
       WHERE ev.kind IN ('branch', 'offer') AND ev.branch_id IS NOT NULL
       UNION
       SELECT ev.id, ev.occurred_at, pl.category_id
       FROM ev JOIN offer_places pl ON pl.offer_id = ev.offer_id
       WHERE ev.kind = 'offer' AND ev.branch_id IS NULL AND pl.category_id IS NOT NULL
       UNION
       SELECT ev.id, ev.occurred_at, COALESCE(b.category_id, p.category_id)
       FROM ev JOIN partners p ON p.id = ev.partner_id JOIN partner_branches b ON b.partner_id = p.id AND b.status = 'active'
       WHERE ev.kind = 'partner'
     )
     SELECT category_id, count(*)::int AS uses, max(occurred_at) AS last_used FROM hits GROUP BY category_id`,
    [memberId],
  );
}

/** Every most-specific category with its last 30 days (opens, likes) and the admin's choice (pinned / hidden). */
export function trendingRows() {
  return queryRows<{ id: string; opens: number; likes: number; redeems: number; mode: "pinned" | "hidden" | null; position: number | null }>(
    `SELECT c.id, COALESCE(t.opens, 0) AS opens, COALESCE(t.likes, 0) AS likes, COALESCE(t.redeems, 0) AS redeems, s.mode, s.position
     FROM categories c
     LEFT JOIN category_trending_30d t ON t.category_id = c.id
     LEFT JOIN trending_category_settings s ON s.category_id = c.id AND s.mode <> 'auto'
     WHERE NOT EXISTS (SELECT 1 FROM categories child WHERE child.parent_id = c.id)`,
  );
}
