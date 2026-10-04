import type { Locale } from "@/config/constants";
import { db, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { categoryLookup } from "@/modules/categories/categories.service";
import { isUuid } from "@/utils/validation";

// Trending categories (the app's home screen): the most specific categories (sub-categories, or a
// main category without any) ranked by what members did in the last 30 days (category_trending_30d:
// opens of the category and of partners, branches and offers in it; a like counts 3). The admin can
// pin categories to the top (in their order) or hide some; the rest follow automatically.

const LIKE_WEIGHT = 3;
const REDEEM_WEIGHT = 5;
export const TRENDING_SHOWN = 8;

interface Row {
  id: string;
  parent_id: string | null;
  sort_order: number;
  opens: number;
  likes: number;
  redeems: number;
  mode: "pinned" | "hidden" | null;
  position: number | null;
  has_offers: boolean;
}

/** Every category that can trend, with its numbers and the admin's choice. */
function trendingRows() {
  return queryRows<Row>(
    `SELECT c.id, c.parent_id, c.sort_order, COALESCE(t.opens, 0) AS opens, COALESCE(t.likes, 0) AS likes, COALESCE(t.redeems, 0) AS redeems, s.mode, s.position,
            EXISTS (
              SELECT 1 FROM offer_places pl JOIN offers o ON o.id = pl.offer_id JOIN partners p ON p.id = o.partner_id
              WHERE pl.category_id = c.id AND pl.is_open AND o.status = 'active' AND p.status = 'active'
                AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)
                AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob JOIN partner_branches b ON b.id = ob.branch_id
                                               WHERE ob.offer_id = o.id AND b.status = 'active'))
            ) AS has_offers
     FROM categories c
     LEFT JOIN category_trending_30d t ON t.category_id = c.id
     LEFT JOIN trending_category_settings s ON s.category_id = c.id AND s.mode <> 'auto'
     WHERE NOT EXISTS (SELECT 1 FROM categories child WHERE child.parent_id = c.id)`,
  );
}

/**
 * The order the app shows: pinned (their order), then by score, then the dashboard order; hidden left out.
 * Automatic ones need live offers to show (like the app); the rest are listed after, never shown.
 */
export function rankTrending<T extends { mode: string | null; position: number | null; score: number; sort_order: number; has_offers: boolean }>(rows: T[]) {
  const pinned = rows.filter((r) => r.mode === "pinned").sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const auto = rows.filter((r) => !r.mode).sort((a, b) => b.score - a.score || a.sort_order - b.sort_order);
  const showable = [...pinned, ...auto.filter((r) => r.has_offers)];
  return { showable, withoutOffers: auto.filter((r) => !r.has_offers) };
}

export async function getTrending(locale: Locale) {
  const [rows, categories] = await Promise.all([trendingRows(), categoryLookup(locale)]);
  const scored = rows
    .filter((r) => categories.shown.get(r.id))
    .map((r) => ({ ...r, score: r.opens + LIKE_WEIGHT * r.likes + REDEEM_WEIGHT * r.redeems }));
  const ordered = rankTrending(scored);
  const present = (r: (typeof scored)[number], position: number | null) => ({
    /** { id, name, path, isShown } */
    category: categories.present(r.id)!,
    opens: r.opens,
    likes: r.likes,
    /** Offers redeemed in it (last 30 days) */
    redeems: r.redeems,
    /** opens + 3 × likes + 5 × redemptions (last 30 days) */
    score: r.score,
    /** pinned (fixed at the top) | hidden (never shown) | auto */
    mode: r.mode ?? "auto",
    /** Where it shows in the app (1 = first); null when beyond what's shown or hidden */
    shownAt: position,
    /** Has offers now (automatic ones without offers never show) */
    hasOffers: r.has_offers,
  });
  return {
    shown: TRENDING_SHOWN,
    items: [...ordered.showable.map((r, i) => present(r, i < TRENDING_SHOWN ? i + 1 : null)), ...ordered.withoutOffers.map((r) => present(r, null))],
    hidden: scored.filter((r) => r.mode === "hidden").map((r) => present(r, null)),
  };
}

/** Pin (at the end of the pinned ones), hide, or back to automatic. */
export async function setTrendingMode(categoryId: string, mode: "pinned" | "hidden" | "auto", userId: string, locale: Locale) {
  const categories = await categoryLookup(locale);
  if (!isUuid(categoryId) || !categories.byId.has(categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "Category not found");
  // Kept as a setting (auto = ranked by use again), never deleted
  await db.query(
    `INSERT INTO trending_category_settings (category_id, mode, position, updated_by)
     VALUES ($1, $2, (SELECT COALESCE(max(position), 0) + 1 FROM trending_category_settings WHERE mode = 'pinned'), $3)
     ON CONFLICT (category_id) DO UPDATE SET mode = EXCLUDED.mode,
       position = CASE WHEN trending_category_settings.mode = EXCLUDED.mode THEN trending_category_settings.position ELSE EXCLUDED.position END,
       updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [categoryId, mode, userId],
  );
  return getTrending(locale);
}

/** The pinned categories' order (their ids, first to last). */
export async function orderPinned(ids: string[], userId: string, locale: Locale) {
  await withTransaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.query(`UPDATE trending_category_settings SET position = $2, updated_by = $3, updated_at = now() WHERE category_id = $1 AND mode = 'pinned'`, [
        id,
        i + 1,
        userId,
      ]);
    }
  });
  return getTrending(locale);
}
