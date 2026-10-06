import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { flatBranch, flatOffer, matchRank, searchKey } from "@/lib/flat";
import { recordSearch } from "@/lib/popularity";
import { branchCards } from "@/modules/branches/branches.service";
import { listOpenBranches, listOpenBranchesByIds } from "@/modules/branches/branches.repository";
import { accessView, suggestedCategoryNames } from "@/modules/categories/categories.service";
import { listLiveOffers } from "@/modules/offers/offers.repository";
import { offerCards, type Near } from "@/modules/offers/offers.service";
import { pageOf } from "@/lib/list-options";
import { bestOfferByBranch, findBranchMatches, listRecentSearches, recentlyViewedBranches, removeRecentSearches, saveRecentSearch, trendingSearches, type MatchKind } from "./search.repository";

// The app's Search screen and "near you": one search across everything (branches, popular locations,
// partners, categories, offers) that answers with the branches it leads to; the member's recent searches; the branches they
// viewed lately; what's trending; and branches / offers near the member. Every item is short and flat
// (lib/flat). The member is the one signed in.

const ALL = 100_000;
const RECENT = 10;

const MATCH_ORDER: Record<MatchKind, number> = { branch: 0, location: 1, partner: 2, category: 3, offer: 4 };
const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * GET /search?q=: one search over everything (branch names and addresses, popular locations, partners,
 * categories and sub-categories, offers), answered as the branches it leads to, best matches first, one
 * page at a time. Each branch says why it matched (`matchedBy`, `matchedText`). Best: the name starts
 * with the words, then a word starts with them, then contains them; then a branch's own name before
 * its location, partner, category or an offer; then the nearest (with lat / lng) or by name.
 * `save`: the member pressed search / tapped a suggestion: kept in recent searches and counted for trending.
 */
export async function searchBranches(memberId: string, locale: Locale, text: string, page: number, pageSize: number, near: Near, save: boolean) {
  const q = text.trim();
  const [access, matches] = await Promise.all([accessView(memberId, locale), findBranchMatches(likePattern(q))]);
  // The best match of each branch
  const best = new Map<string, { rank: number; order: number; kind: MatchKind; text: string }>();
  for (const m of matches) {
    const texts = m.texts.filter(Boolean);
    const rank = matchRank(q, ...texts);
    const matched = texts.find((t) => matchRank(q, t) === rank) ?? texts[0] ?? "";
    const current = best.get(m.branch_id);
    const order = MATCH_ORDER[m.kind];
    if (!current || rank < current.rank || (rank === current.rank && order < current.order)) best.set(m.branch_id, { rank, order, kind: m.kind, text: matched });
  }
  // Only branches the app shows (open, active partner, in a category the app shows)
  const rows = await listOpenBranchesByIds(
    [...best.keys()],
    access.visible.map((c) => c.id),
  );
  const cards = (await branchCards(rows, access, locale, near)).sort((a, b) => {
    const x = best.get(a.id)!;
    const y = best.get(b.id)!;
    return x.rank - y.rank || x.order - y.order || (near ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) : 0) || `${a.partner.name} ${a.name}`.localeCompare(`${b.partner.name} ${b.name}`);
  });
  const list = pageOf(cards, page, pageSize);
  const result = {
    query: q,
    ...list,
    items: list.items.map((card) => {
      const match = best.get(card.id)!;
      return {
        ...flatBranch(card),
        /** Why it's in the results: branch (its name or address) | location | partner | category | offer */
        matchedBy: match.kind,
        /** What matched, in the member's language when it's a name (e.g. the offer's title) */
        matchedText: match.text,
      };
    }),
  };
  if (save) {
    await saveRecentSearch(memberId, q.slice(0, 80), searchKey(q).slice(0, 80), list.total);
    await recordSearch(
      memberId,
      q,
      [...new Set(cards.slice(0, 10).map((c) => c.partner.id))].map((partnerId) => ({ partnerId })),
    );
  }
  return result;
}

export const SEARCH_TYPES = ["categories", "subcategories", "partners", "branches", "offers"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

/**
 * GET /search?type= (no q): the branches of one kind, 10 a page, nearest first with lat / lng (else by
 * the name they're grouped by, then the branch):
 * - branches: every open branch;
 * - categories: every branch, with its main category (matchedText);
 * - subcategories: the branches in a sub-category, with it;
 * - partners: every branch, with its partner;
 * - offers: the branches with a live offer, with the best one (the biggest saving).
 */
export async function branchesByType(memberId: string, locale: Locale, type: SearchType, page: number, pageSize: number, near: Near) {
  const access = await accessView(memberId, locale);
  const rows = await listOpenBranches(access.visible.map((c) => c.id));
  const cards = await branchCards(rows, access, locale, near);
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const offers = type === "offers" ? new Map((await bestOfferByBranch(cards.filter((c) => c.offerCount > 0).map((c) => c.id))).map((o) => [o.branch_id, o])) : null;
  // Why each branch is listed: [matchedBy, matchedText], or null when it isn't
  const reason = (card: (typeof cards)[number]): [MatchKind, string] | null => {
    const row = rowOf.get(card.id)!;
    const category = row.category_id ? access.byId.get(row.category_id) : undefined;
    if (type === "branches") return ["branch", card.name];
    if (type === "partners") return ["partner", card.partner.name];
    if (type === "categories") {
      const main = category?.parent_id ? access.byId.get(category.parent_id) : category;
      return main ? ["category", access.nameOf(main)] : null;
    }
    if (type === "subcategories") return category?.parent_id ? ["category", access.nameOf(category)] : null;
    const offer = offers?.get(card.id);
    return offer ? ["offer", locale === "ar" ? offer.title_ar || offer.title_en : offer.title_en] : null;
  };
  const listed = cards
    .map((card) => ({ card, why: reason(card) }))
    .filter((x): x is { card: (typeof cards)[number]; why: [MatchKind, string] } => x.why !== null)
    .sort(
      (a, b) =>
        (near ? (a.card.distanceKm ?? Infinity) - (b.card.distanceKm ?? Infinity) : 0) ||
        a.why[1].localeCompare(b.why[1]) ||
        `${a.card.partner.name} ${a.card.name}`.localeCompare(`${b.card.partner.name} ${b.card.name}`),
    );
  const list = pageOf(listed, page, pageSize);
  return {
    query: "",
    type,
    ...list,
    items: list.items.map(({ card, why }) => ({ ...flatBranch(card), matchedBy: why[0], matchedText: why[1] })),
  };
}

/** GET /search/recent: the member's last searches, the latest first. */
export async function getRecentSearches(memberId: string) {
  const rows = await listRecentSearches(memberId, RECENT);
  return { items: rows.map((r) => ({ id: r.id, query: r.query, searchedAt: r.searched_at.toISOString() })) };
}

/** DELETE /search/recent/{id} (the ×) or /search/recent ("Clear All"): hidden from the list (kept). */
export async function clearRecentSearches(memberId: string, id: string | null) {
  const removed = await removeRecentSearches(memberId, id);
  if (id && removed === 0) throw new AppError("SEARCH_NOT_FOUND", "This search isn't in your recent searches");
  return { removed };
}

/** GET /search/recently-viewed: the branches the member opened lately (directly or through an offer), the latest first. */
export async function getRecentlyViewed(memberId: string, locale: Locale, near: Near) {
  const [access, viewed] = await Promise.all([accessView(memberId, locale), recentlyViewedBranches(memberId, RECENT)]);
  const rows = await listOpenBranchesByIds(
    viewed.map((v) => v.branch_id),
    access.visible.map((c) => c.id),
  );
  const cards = new Map((await branchCards(rows, access, locale, near)).map((c) => [c.id, c]));
  return {
    items: viewed
      .filter((v) => cards.has(v.branch_id))
      .map((v) => ({ ...flatBranch(cards.get(v.branch_id)!), viewedAt: v.viewed_at.toISOString() })),
  };
}

/**
 * GET /search/trending: what members searched most in the last 14 days (searches that found
 * something), topped up with popular category names while there are few searches.
 */
export async function getTrending(memberId: string, locale: Locale, limit = 8) {
  const searched = await trendingSearches(limit);
  const items: { text: string; source: "searches" | "categories" }[] = searched.map((s) => ({ text: s.query, source: "searches" }));
  if (items.length < limit) {
    const taken = new Set(items.map((i) => searchKey(i.text)));
    for (const name of await suggestedCategoryNames(memberId, locale, limit)) {
      if (items.length >= limit) break;
      if (!taken.has(searchKey(name))) items.push({ text: name, source: "categories" });
    }
  }
  return { items };
}

/** GET /search/home: the Search screen in one call (recent searches, recently viewed, trending). */
export async function getSearchHome(memberId: string, locale: Locale, near: Near) {
  const [recent, recentlyViewed, trending] = await Promise.all([getRecentSearches(memberId), getRecentlyViewed(memberId, locale, near), getTrending(memberId, locale)]);
  return { recentSearches: recent.items, recentlyViewed: recentlyViewed.items, trending: trending.items };
}

/** GET /branches/nearby: open branches within `radiusKm` of the member, the nearest first. */
export async function getNearbyBranches(memberId: string, locale: Locale, near: NonNullable<Near>, radiusKm: number, page: number, pageSize: number, openNow: boolean) {
  const access = await accessView(memberId, locale);
  const rows = await listOpenBranches(access.visible.map((c) => c.id));
  const close = (await branchCards(rows, access, locale, near))
    .filter((b) => b.distanceKm !== null && b.distanceKm <= radiusKm && (!openNow || b.isOpenNow === true))
    .sort((a, b) => a.distanceKm! - b.distanceKm!);
  const items = close.slice((page - 1) * pageSize, page * pageSize).map(flatBranch);
  return { items, total: close.length, page, pageSize, hasMore: page * pageSize < close.length, radiusKm };
}

/** GET /offers/nearby: offers available now at a branch within `radiusKm` of the member, the nearest first. */
export async function getNearbyOffers(memberId: string, locale: Locale, near: NonNullable<Near>, radiusKm: number, page: number, pageSize: number) {
  const access = await accessView(memberId, locale);
  const { rows } = await listLiveOffers(
    memberId,
    access.visible.map((c) => c.id),
    1,
    ALL,
  );
  // Each card shows its nearest branch
  const close = (await offerCards(rows, access, locale, near))
    .filter((o) => "branch" in o && o.branch && o.branch.distanceKm !== null && o.branch.distanceKm <= radiusKm)
    .sort((a, b) => ("branch" in a ? a.branch!.distanceKm! : 0) - ("branch" in b ? b.branch!.distanceKm! : 0));
  const items = close.slice((page - 1) * pageSize, page * pageSize).map((o) => flatOffer(o as Parameters<typeof flatOffer>[0]));
  return { items, total: close.length, page, pageSize, hasMore: page * pageSize < close.length, radiusKm };
}
