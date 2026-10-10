import type { Locale } from "@/config/constants";
import { categoryOpens } from "@/lib/popularity";
import { matchRank, searchKey } from "@/lib/flat";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { picturesFor, type Picture } from "@/lib/media";
import { pageOf } from "@/lib/list-options";
import { cached, catalogTtl, usageTtl } from "@/lib/cache";
import { livePlaces } from "@/modules/offers/offers.repository";
import { categoriesWithContent, categoryInterest, listActivePlans, listCategoryRows, memberCategoryUsage, memberPlan, trendingRows, type CategoryRow } from "./categories.repository";

// Categories in the app, one level at a time: the main categories (a page at a time; the home screen
// asks for the first few), then a category's sub-categories when it's opened, its offers, and
// "For you" on its own. Each category is marked locked or not for the member's plan (locked ones
// stay visible with the plans that include them, for an upgrade prompt), and the member's most-used
// come first at every level (a parent counts everything under it).

const FOR_YOU = 6;

/** How category lists can be sorted (nearby / new / open now don't apply to categories) */
export const CATEGORY_SORTS = ["default", "asc", "desc", "popular"] as const;
export type CategorySort = (typeof CATEGORY_SORTS)[number];

export interface AppCategory {
  id: string;
  parentId: string | null;
  name: string;
  description: string;
  /** An emoji (sub-categories) */
  icon: string;
  /** Main categories: a line icon (24×24 SVG drawn with currentColor), chosen from the name */
  iconKey: string | null;
  iconSvg: string | null;
  /** The category's picture, or null */
  image: Picture | null;
  /** The member's plan doesn't include it: show a lock and `availableOn` */
  isLocked: boolean;
  /** The plans that include it */
  availableOn: { key: string; name: string }[];
  /** How often this member opened it in the last 90 days */
  opens: number;
  /** Offers available now in it and everything under it */
  offerCount: number;
  /** It has sub-categories: open it with GET /categories/{id} */
  hasSubCategories: boolean;
  subCategoryCount: number;
}

/**
 * The shown tree with each category's effective plans. Shown = active (with every parent active) and
 * something in it or under it: an open branch with a live offer. `active`: active, empty or not (the
 * partner application form lists those). The same for every member, so it's kept for a short while
 * (lib/cache): treat it as read-only.
 */
export function loadTree() {
  return cached("categories:tree", catalogTtl(), readTree);
}

// Also the same for every member, and kept the same way (read-only)
const sharedLivePlaces = () => cached("offers:live-places", catalogTtl(), livePlaces);
const sharedTrendingRows = () => cached("categories:trending", catalogTtl(), trendingRows);
const everyonesInterest = () => cached("categories:interest:everyone", usageTtl(), () => categoryInterest(null));
const everyonesCategoryOpens = () => cached("categories:opens:everyone", usageTtl(), categoryOpens);

async function readTree() {
  const [rows, plans, content] = await Promise.all([listCategoryRows(), listActivePlans(), categoriesWithContent()]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const all = plans.map((p) => p.key);
  const effective = new Map<string, string[]>();
  const active = new Map<string, boolean>();
  const resolve = (row: CategoryRow): void => {
    if (effective.has(row.id)) return;
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    if (parent) resolve(parent);
    const parentPlans = parent ? effective.get(parent.id)! : all;
    effective.set(row.id, row.restricted ? parentPlans.filter((k) => row.card_types.includes(k)) : parentPlans);
    active.set(row.id, row.is_active && (parent ? active.get(parent.id)! : true));
  };
  rows.forEach(resolve);
  // Something in it or under it (any depth)
  const children = new Map<string, CategoryRow[]>();
  for (const row of rows) if (row.parent_id) children.set(row.parent_id, [...(children.get(row.parent_id) ?? []), row]);
  const filled = new Map<string, boolean>();
  const hasContent = (row: CategoryRow): boolean => {
    if (!filled.has(row.id)) filled.set(row.id, content.has(row.id) || (children.get(row.id) ?? []).some((c) => active.get(c.id) && hasContent(c)));
    return filled.get(row.id)!;
  };
  const shown = new Map(rows.map((row) => [row.id, active.get(row.id)! && hasContent(row)]));
  return { rows, byId, plans, effective, shown, active };
}

/**
 * What a member can see and open: the shown categories, which ones their plan opens, and each
 * category's subtree (itself and everything under it that's shown).
 */
export async function accessView(memberId: string, locale: Locale) {
  const [{ rows, byId, plans, effective, shown }, plan] = await Promise.all([loadTree(), memberPlan(memberId)]);
  const planName = new Map(plans.map((p) => [p.key, localized(p as unknown as Record<string, unknown>, "name", locale)]));
  const visible = rows.filter((r) => shown.get(r.id));
  const childrenOf = new Map<string | null, CategoryRow[]>();
  for (const row of visible) childrenOf.set(row.parent_id, [...(childrenOf.get(row.parent_id) ?? []), row]);
  const subtree = (id: string): string[] => [id, ...(childrenOf.get(id) ?? []).flatMap((c) => subtree(c.id))];
  const isLocked = (categoryId: string) => !plan || !(effective.get(categoryId) ?? []).includes(plan);
  const availableOn = (categoryId: string) => (effective.get(categoryId) ?? []).map((key) => ({ key, name: planName.get(key) ?? key }));
  const nameOf = (row: CategoryRow) => localized(row as unknown as Record<string, unknown>, "name", locale);
  const pathOf = (row: CategoryRow): string[] => {
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    return [...(parent ? pathOf(parent) : []), nameOf(row)];
  };
  /** `plan`: the member's card type now (Free when their membership expired), or null */
  return { memberId, plan, byId, shown, visible, childrenOf, subtree, isLocked, availableOn, nameOf, pathOf };
}

type Access = Awaited<ReturnType<typeof accessView>>;

/**
 * A category as it appears inside a partner, a branch or an offer: { id, name, icon, iconSvg }
 * (main categories have `iconSvg`, sub-categories an emoji `icon`). Null if it isn't shown.
 */
export function categoryRef(access: Access, id: string | null) {
  const row = id ? access.byId.get(id) : undefined;
  if (!row || !access.shown.get(row.id)) return null;
  return { id: row.id, name: access.nameOf(row), icon: row.icon, iconSvg: row.icon_svg };
}

/**
 * Everything needed to show categories to one member, in their order. `known`: the member's
 * accessView when the caller already builds it (so it's built once per request).
 */
export async function memberView(memberId: string, locale: Locale, known?: Promise<Access>) {
  const [access, usage, placeRows] = await Promise.all([known ?? accessView(memberId, locale), memberCategoryUsage(memberId), sharedLivePlaces()]);
  const { visible, childrenOf } = access;
  const opens = new Map(usage.map((u) => [u.category_id, u.opens]));
  const lastOpened = new Map(usage.map((u) => [u.category_id, u.last_opened.getTime()]));
  // The offers in each category itself (an offer at branches in several categories is in each)
  const ownOffers = new Map<string, Set<string>>();
  for (const r of placeRows) ownOffers.set(r.category_id, (ownOffers.get(r.category_id) ?? new Set()).add(r.offer_id));

  // A category's weight = its own opens + everything under it, so the parent of what a member
  // uses most also comes first (and the last time anything in it was opened). Offers add up the same way.
  const total = new Map<string, number>();
  const latest = new Map<string, number>();
  // Offers in it and everything under it, each counted once
  const offers = new Map<string, Set<string>>();
  const weigh = (row: CategoryRow): void => {
    if (total.has(row.id)) return;
    let sum = opens.get(row.id) ?? 0;
    let last = lastOpened.get(row.id) ?? 0;
    const offerSet = new Set(ownOffers.get(row.id) ?? []);
    for (const child of childrenOf.get(row.id) ?? []) {
      weigh(child);
      sum += total.get(child.id)!;
      last = Math.max(last, latest.get(child.id)!);
      for (const id of offers.get(child.id)!) offerSet.add(id);
    }
    total.set(row.id, sum);
    latest.set(row.id, last);
    offers.set(row.id, offerSet);
  };
  visible.forEach(weigh);

  // Most used first (then most recently used), then the order set in the dashboard
  const byUse = (a: CategoryRow, b: CategoryRow) =>
    (total.get(b.id) ?? 0) - (total.get(a.id) ?? 0) ||
    (latest.get(b.id) ?? 0) - (latest.get(a.id) ?? 0) ||
    a.sort_order - b.sort_order ||
    a.name_en.localeCompare(b.name_en);

  /** The categories as the app shows them (pictures loaded for just these). */
  const present = async (rows: CategoryRow[]): Promise<AppCategory[]> => {
    const pictures = await picturesFor("category", rows.map((r) => r.id));
    return rows.map((row) => {
      const r = row as unknown as Record<string, unknown>;
      const subCategoryCount = childrenOf.get(row.id)?.length ?? 0;
      return {
        id: row.id,
        parentId: row.parent_id,
        name: access.nameOf(row),
        description: localized(r, "description", locale),
        icon: row.icon,
        iconKey: row.icon_key,
        iconSvg: row.icon_svg,
        image: pictures.get(row.id)?.cover ?? null,
        isLocked: access.isLocked(row.id),
        availableOn: access.availableOn(row.id),
        opens: opens.get(row.id) ?? 0,
        offerCount: offers.get(row.id)?.size ?? 0,
        hasSubCategories: subCategoryCount > 0,
        subCategoryCount,
      };
    });
  };
  /**
   * The categories under a parent (null: the main ones). `default`: this member's most used first;
   * `asc` / `desc`: by name; `popular`: most opened by all members (with everything under each).
   */
  const sortedUnder = (parentId: string | null, sort: CategorySort = "default", allOpens: Map<string, number> = new Map()) => {
    const rows = [...(childrenOf.get(parentId) ?? [])];
    const byName = (a: CategoryRow, b: CategoryRow) => access.nameOf(a).localeCompare(access.nameOf(b), locale, { sensitivity: "base" });
    if (sort === "asc") return rows.sort(byName);
    if (sort === "desc") return rows.sort((a, b) => byName(b, a));
    if (sort === "popular") {
      const weight = (row: CategoryRow): number => (allOpens.get(row.id) ?? 0) + (childrenOf.get(row.id) ?? []).reduce((sum, c) => sum + weight(c), 0);
      return rows.sort((a, b) => weight(b) - weight(a) || byName(a, b));
    }
    return rows.sort(byUse);
  };

  return { ...access, opens, lastOpened, present, sortedUnder };
}

/**
 * GET /categories: the main categories, most used first, a page at a time, each with its active
 * sub-categories (most used first) in `subCategories`.
 */
export async function getMainCategories(memberId: string, locale: Locale, page: number, pageSize: number, sort: CategorySort = "default") {
  const [view, allOpens] = await Promise.all([memberView(memberId, locale), sort === "popular" ? everyonesCategoryOpens() : Promise.resolve(undefined)]);
  const all = view.sortedUnder(null, sort, allOpens);
  const mains = all.slice((page - 1) * pageSize, page * pageSize);
  const subRows = mains.flatMap((m) => view.sortedUnder(m.id, sort, allOpens));
  const [mainCards, subCards] = await Promise.all([view.present(mains), view.present(subRows)]);
  const items = mainCards.map((main) => ({ ...main, subCategories: subCards.filter((s) => s.parentId === main.id) }));
  return { items, total: all.length, page, pageSize, hasMore: page * pageSize < all.length };
}

/** GET /categories/{id}: one category (with its path) and the sub-categories directly under it. */
export async function getSubCategories(memberId: string, categoryId: string, locale: Locale, sort: CategorySort = "default") {
  const [view, allOpens] = await Promise.all([memberView(memberId, locale), sort === "popular" ? everyonesCategoryOpens() : Promise.resolve(undefined)]);
  const row = view.byId.get(categoryId);
  if (!row || !view.shown.get(categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const [category] = await view.present([row]);
  return { category: { ...category, path: view.pathOf(row) }, subCategories: await view.present(view.sortedUnder(categoryId, sort, allOpens)) };
}

/** GET /categories/for-you: the categories this member opens most, at any level, that they can use ({ items }). */
export async function getForYou(memberId: string, locale: Locale) {
  const view = await memberView(memberId, locale);
  const { visible, opens, lastOpened } = view;
  const byOwnUse = (a: CategoryRow, b: CategoryRow) =>
    (opens.get(b.id) ?? 0) - (opens.get(a.id) ?? 0) || (lastOpened.get(b.id) ?? 0) - (lastOpened.get(a.id) ?? 0) || a.sort_order - b.sort_order;
  const rows = visible
    .filter((r) => (opens.get(r.id) ?? 0) > 0 && !view.isLocked(r.id))
    .sort(byOwnUse)
    .slice(0, FOR_YOU);
  const items = await view.present(rows);
  return { items: items.map((item, i) => ({ ...item, path: view.pathOf(rows[i]) })) };
}

/** An active category (for recording an open). */
export async function assertShownCategory(categoryId: string) {
  const { shown } = await loadTree();
  if (!shown.get(categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
}

/** How many "Your Interests" are sent unless asked (the app may ask for up to 20) */
export const INTERESTS = 10;

/**
 * GET /categories/interests ("Your Interests!"): the most specific categories (sub-categories, or a
 * main category without any) that have offers now, in this order:
 *   1. "yours":   what this member used most in the last 3 months (opened the category, or partners,
 *                 branches and offers in it), then most recently
 *   2. "popular": when that's too few, what all members used most in the last 3 months
 *   3. "more":    still too few (a new app, a quiet member): the most offers now, then the dashboard order
 * In 2 and 3 the member's unlocked categories come before locked ones (shown with a lock).
 */
export async function getInterests(memberId: string, locale: Locale, limit = INTERESTS) {
  const [view, mine, everyone] = await Promise.all([memberView(memberId, locale), categoryInterest(memberId), everyonesInterest()]);
  const leaves = view.visible.filter((r) => (view.childrenOf.get(r.id) ?? []).length === 0);
  const cards = new Map((await view.present(leaves)).map((c) => [c.id, c]));
  const withOffers = leaves.filter((r) => (cards.get(r.id)?.offerCount ?? 0) > 0);
  const own = new Map(mine.map((u) => [u.category_id, u]));
  const popular = new Map(everyone.map((u) => [u.category_id, u.uses]));

  const yours = withOffers
    .filter((r) => own.has(r.id))
    .sort((a, b) => own.get(b.id)!.uses - own.get(a.id)!.uses || own.get(b.id)!.last_used.getTime() - own.get(a.id)!.last_used.getTime());
  const rest = withOffers.filter((r) => !own.has(r.id));
  const unlockedFirst = (a: CategoryRow, b: CategoryRow) => Number(view.isLocked(a.id)) - Number(view.isLocked(b.id));
  const popularOnes = rest.filter((r) => (popular.get(r.id) ?? 0) > 0).sort((a, b) => unlockedFirst(a, b) || popular.get(b.id)! - popular.get(a.id)!);
  const more = rest
    .filter((r) => !popular.get(r.id))
    .sort((a, b) => unlockedFirst(a, b) || cards.get(b.id)!.offerCount - cards.get(a.id)!.offerCount || a.sort_order - b.sort_order);

  const picked = [
    ...yours.map((r) => ({ row: r, reason: "yours" as const })),
    ...popularOnes.map((r) => ({ row: r, reason: "popular" as const })),
    ...more.map((r) => ({ row: r, reason: "more" as const })),
  ].slice(0, limit);
  // A short, flat item: what the round picture needs (open it with /categories/{id}/partners or /offers)
  return {
    /** true when at least one comes from this member's own use */
    personalized: picked.some((p) => p.reason === "yours"),
    total: picked.length,
    items: picked.map(({ row, reason }) => {
      const card = cards.get(row.id)!;
      const parent = row.parent_id ? view.byId.get(row.parent_id) : undefined;
      return {
        id: row.id,
        name: card.name,
        /** The main category it's under ("Food & Beverages"); null for a main category */
        parentName: parent ? view.nameOf(parent) : null,
        /** The picture (about 900 px wide), or null: then show `icon` (emoji) or `iconSvg` */
        image: card.image?.medium ?? card.image?.small ?? null,
        icon: card.icon,
        iconSvg: card.iconSvg,
        offerCount: card.offerCount,
        isLocked: card.isLocked,
        /** yours (the member's own use), popular (with all members), more (to fill the row) */
        reason,
      };
    }),
  };
}

/** A category as a short item (search results). */
function flatCategory(card: AppCategory, parentName: string | null) {
  return {
    id: card.id,
    name: card.name,
    parentName,
    image: card.image?.medium ?? card.image?.small ?? null,
    icon: card.icon,
    iconSvg: card.iconSvg,
    offerCount: card.offerCount,
    isLocked: card.isLocked,
  };
}

/** Search: the shown categories (any level) whose name matches, best match first, then most offers. */
/** `level`: main categories only, sub-categories only, or both (null). */
export async function searchCategories(memberId: string, locale: Locale, text: string, limit: number, level: "main" | "sub" | null = null) {
  const view = await memberView(memberId, locale);
  const key = searchKey(text);
  const matches = view.visible.filter(
    (r) => matchRank(key, r.name_en, r.name_ar) < 3 && (level === null || (level === "main" ? r.parent_id === null : r.parent_id !== null)),
  );
  const cards = new Map((await view.present(matches)).map((c) => [c.id, c]));
  const ordered = [...matches].sort(
    (a, b) => matchRank(key, a.name_en, a.name_ar) - matchRank(key, b.name_en, b.name_ar) || cards.get(b.id)!.offerCount - cards.get(a.id)!.offerCount,
  );
  return {
    total: matches.length,
    items: ordered.slice(0, limit).map((row) => {
      const parent = row.parent_id ? view.byId.get(row.parent_id) : undefined;
      return flatCategory(cards.get(row.id)!, parent ? view.nameOf(parent) : null);
    }),
  };
}

/** Names to suggest (trending, while there are few searches): categories popular with all members, then with the most offers. */
export async function suggestedCategoryNames(memberId: string, locale: Locale, limit: number, access?: Promise<Access>) {
  const [view, everyone] = await Promise.all([memberView(memberId, locale, access), everyonesInterest()]);
  const popular = new Map(everyone.map((u) => [u.category_id, u.uses]));
  const leaves = view.visible.filter((r) => (view.childrenOf.get(r.id) ?? []).length === 0);
  const cards = new Map((await view.present(leaves)).map((c) => [c.id, c]));
  return leaves
    .filter((r) => cards.get(r.id)!.offerCount > 0)
    .sort((a, b) => (popular.get(b.id) ?? 0) - (popular.get(a.id) ?? 0) || cards.get(b.id)!.offerCount - cards.get(a.id)!.offerCount)
    .slice(0, limit)
    .map((r) => view.nameOf(r));
}

/**
 * GET /categories/trending: the categories trending now (the most specific ones: sub-categories, or a
 * main category without any). The ones the admin pinned come first (their order), then the most used
 * by all members in the last 30 days (opens of the category and of partners, branches and offers in
 * it; a like counts 3, a redemption 5), then the dashboard order. Hidden ones and ones without offers are left out.
 */
export type TrendingPaging = { limit: number } | { page: number; pageSize: number };

/**
 * `{ limit }`: the home screen section (the first ones, plus `total` for "View all").
 * `{ page, pageSize }`: the "View all" screen, one page at a time.
 */
export async function getTrendingCategories(memberId: string, locale: Locale, paging: TrendingPaging) {
  const [view, rows] = await Promise.all([memberView(memberId, locale), sharedTrendingRows()]);
  const visible = new Map(view.visible.map((r) => [r.id, r]));
  const candidates = rows.filter((r) => visible.has(r.id) && r.mode !== "hidden");
  const cards = new Map((await view.present(candidates.map((r) => visible.get(r.id)!))).map((c) => [c.id, c]));
  const score = (r: (typeof rows)[number]) => r.opens + 3 * r.likes + 5 * r.redeems;
  // Pinned ones too only with offers (nothing empty is sent)
  const pinned = candidates.filter((r) => r.mode === "pinned" && cards.get(r.id)!.offerCount > 0).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const auto = candidates
    .filter((r) => !r.mode && cards.get(r.id)!.offerCount > 0)
    .sort((a, b) => score(b) - score(a) || visible.get(a.id)!.sort_order - visible.get(b.id)!.sort_order);
  const ordered = [...pinned, ...auto];
  const present = (r: (typeof rows)[number]) => {
    const row = visible.get(r.id)!;
    const parent = row.parent_id ? view.byId.get(row.parent_id) : undefined;
    return { ...flatCategory(cards.get(r.id)!, parent ? view.nameOf(parent) : null), isPinned: r.mode === "pinned" };
  };
  if ("page" in paging) {
    const page = pageOf(ordered, paging.page, paging.pageSize);
    return { ...page, items: page.items.map(present) };
  }
  return { items: ordered.slice(0, paging.limit).map(present), total: ordered.length };
}
