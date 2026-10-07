import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { memberView } from "./categories.service";
import type { CategoryRow } from "./categories.repository";
import { BRANCH_HAS_OFFER } from "@/modules/offers/offers.repository";

// "Your interests": the categories the member picks themselves in the app (stored in
// member_selected_interests): sub-categories, and main categories that have no sub-categories. GET
// gives their own list back, GET /options everything to pick from (grouped by main category, the
// picked ones marked), PUT saves the new list. Never deleted: one taken out is marked removed.
// Only categories that are active (shown) and have something in them (an open branch of an active
// partner, or a live offer) can be picked and are sent; one that becomes empty or hidden later stays
// stored but isn't sent until it has something again.

const MAX = 50;

type View = Awaited<ReturnType<typeof memberView>>;

/** A sub-category as a short item. */
async function items(view: View, rows: CategoryRow[], selectedAt: Map<string, Date> | null = null) {
  const cards = await view.present(rows);
  return cards.map((card, i) => {
    const parent = rows[i].parent_id ? view.byId.get(rows[i].parent_id!) : undefined;
    return {
      id: card.id,
      name: card.name,
      /** The main category it's under (null: it's a main category without sub-categories) */
      parentId: rows[i].parent_id,
      parentName: parent ? view.nameOf(parent) : null,
      /** The picture (about 900 px wide), or null: then show `icon` (emoji) or `iconSvg` */
      image: card.image?.medium ?? card.image?.small ?? null,
      icon: card.icon,
      iconSvg: card.iconSvg,
      offerCount: card.offerCount,
      /** Its offers aren't in the member's card (they can still pick it) */
      isLocked: card.isLocked,
      ...(selectedAt ? { selectedAt: selectedAt.get(card.id)?.toISOString() ?? null } : {}),
    };
  });
}

/** Categories with an open branch of an active partner (the branch's own category, else its partner's). */
async function categoriesWithBranches() {
  const rows = await queryRows<{ category_id: string }>(
    `SELECT DISTINCT COALESCE(b.category_id, p.category_id) AS category_id
     FROM partner_branches b JOIN partners p ON p.id = b.partner_id
     WHERE b.status = 'active' AND p.status = 'active' AND ${BRANCH_HAS_OFFER} AND COALESCE(b.category_id, p.category_id) IS NOT NULL`,
  );
  return new Set(rows.map((r) => r.category_id));
}

/**
 * What can be picked: a shown category with nothing under it (a sub-category, or a main category
 * without sub-categories) that has something in it (an open branch or a live offer).
 */
async function pickable(view: View) {
  const [branches, cards] = await Promise.all([categoriesWithBranches(), view.present(view.visible)]);
  const offers = new Map(cards.map((c) => [c.id, c.offerCount]));
  const ok = new Set(
    view.visible
      .filter((row) => (view.childrenOf.get(row.id) ?? []).length === 0 && (branches.has(row.id) || (offers.get(row.id) ?? 0) > 0))
      .map((row) => row.id),
  );
  return (row: CategoryRow | undefined): row is CategoryRow => Boolean(row && ok.has(row.id));
}

function selectedRows(memberId: string) {
  return queryRows<{ category_id: string; selected_at: Date }>(
    `SELECT category_id, selected_at FROM member_selected_interests WHERE member_id = $1 AND removed_at IS NULL ORDER BY selected_at, category_id`,
    [memberId],
  );
}

/** GET /your-interests: the member's own picked sub-categories, in the order they picked them. */
export async function getYourInterests(memberId: string, locale: Locale) {
  const [view, picked] = await Promise.all([memberView(memberId, locale), selectedRows(memberId)]);
  const canPick = await pickable(view);
  const rows = picked.map((p) => view.byId.get(p.category_id)).filter(canPick);
  const list = await items(view, rows, new Map(picked.map((p) => [p.category_id, p.selected_at])));
  return { total: list.length, items: list };
}

/**
 * GET /your-interests/options: everything to pick from, by main category (both by name). A main category
 * with sub-categories lists the ones that can be picked; one without sub-categories can be picked itself
 * (`isPickable`). Main categories with nothing to pick are left out.
 */
export async function getYourInterestOptions(memberId: string, locale: Locale) {
  const [view, picked] = await Promise.all([memberView(memberId, locale), selectedRows(memberId)]);
  const canPick = await pickable(view);
  const chosen = new Set(picked.map((p) => p.category_id));
  const groups = await Promise.all(
    view.sortedUnder(null, "asc").map(async (main) => {
      const [card] = await items(view, [main]);
      const hasSubs = (view.childrenOf.get(main.id) ?? []).length > 0;
      const subs = hasSubs ? view.sortedUnder(main.id, "asc").filter(canPick) : [];
      const self = !hasSubs && canPick(main);
      return {
        ...card,
        /** No sub-categories: pick the main category itself */
        isPickable: self,
        isSelected: self && chosen.has(main.id),
        subCategories: (await items(view, subs)).map((x) => ({ ...x, isSelected: chosen.has(x.id) })),
      };
    }),
  );
  const shown = groups.filter((g) => g.isPickable || g.subCategories.length > 0);
  const selectedCount = picked.filter((p) => canPick(view.byId.get(p.category_id))).length;
  return { selectedCount, max: MAX, items: shown };
}

/** PUT /your-interests { categoryIds }: the member's new list (replaces the old one; [] clears it). */
export async function saveYourInterests(memberId: string, categoryIds: string[], locale: Locale) {
  const ids = [...new Set(categoryIds)];
  const view = await memberView(memberId, locale);
  const canPick = await pickable(view);
  for (const id of ids) {
    if (!canPick(view.byId.get(id))) throw new AppError("INTEREST_NOT_AVAILABLE", "One of the chosen categories isn't available");
  }
  await withTransaction(async (tx) => {
    for (const id of ids) {
      // New, or picked again after being taken out (then from now)
      await tx.query(
        // clock_timestamp(): each its own time, so the list keeps the order they were sent in
        `INSERT INTO member_selected_interests (member_id, category_id, selected_at) VALUES ($1, $2, clock_timestamp())
         ON CONFLICT (member_id, category_id) DO UPDATE
           SET selected_at = CASE WHEN member_selected_interests.removed_at IS NULL THEN member_selected_interests.selected_at ELSE clock_timestamp() END,
               removed_at = NULL`,
        [memberId, id],
      );
    }
    await tx.query(`UPDATE member_selected_interests SET removed_at = now() WHERE member_id = $1 AND removed_at IS NULL AND NOT (category_id = ANY($2::uuid[]))`, [
      memberId,
      ids,
    ]);
  });
  return getYourInterests(memberId, locale);
}

// ---------------------------------------------------------------- routes

const saveBody = z.object({
  /** The categories picked (sub-categories, or main categories without sub-categories); [] clears the list */
  categoryIds: z.array(z.string().uuid("Invalid category")).max(MAX, `Up to ${MAX} interests`),
});

// GET /api/v1/your-interests  (signed in) -> { total, items: [{ id, name, parentId, parentName, image, icon, iconSvg, offerCount, isLocked, selectedAt }] }
export const yourInterests = route(async ({ member, locale }) => ok(await getYourInterests(member.id, locale)), { empty: { total: 0, items: [] } });

// GET /api/v1/your-interests/options  (signed in)
//   -> { selectedCount, max, items: [{ ...main category, isPickable, isSelected, subCategories: [{ ...sub-category, isSelected }] }] }
export const yourInterestOptions = route(async ({ member, locale }) => ok(await getYourInterestOptions(member.id, locale)), {
  empty: { selectedCount: 0, max: MAX, items: [] },
});

// PUT /api/v1/your-interests  { categoryIds: [...] }  (signed in) -> the saved list, as GET
export const saveYourInterestsRoute = route(async ({ req, member, locale }) => ok(await saveYourInterests(member.id, (await parseBody(req, saveBody)).categoryIds, locale)));
