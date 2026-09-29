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

export async function memberPlan(memberId: string) {
  const row = await queryOne<{ plan: string | null }>(`SELECT plan FROM members WHERE id = $1`, [memberId]);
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
