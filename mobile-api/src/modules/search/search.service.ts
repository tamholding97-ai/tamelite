import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { flatBranch, flatOffer, matchRank, searchKey } from "@/lib/flat";
import { recordSearch } from "@/lib/popularity";
import { branchCards, branchCardsInOrder, branchSortKeys } from "@/modules/branches/branches.service";
import { listOpenBranches, listOpenBranchesByIds, liveOfferCountsByBranch } from "@/modules/branches/branches.repository";
import { accessView, suggestedCategoryNames } from "@/modules/categories/categories.service";
import { listLiveOffers } from "@/modules/offers/offers.repository";
import { offerCards, offerSortKeys, type Near } from "@/modules/offers/offers.service";
import { pageOf } from "@/lib/list-options";
import { bestOfferByBranch, findBranchMatches, listRecentSearches, recentlyViewedBranches, removeRecentSearches, saveRecentSearch, trendingSearches, type MatchKind } from "./search.repository";

// The app's Search screen and "near you": one search across everything (branches, popular locations,
// partners, categories, offers) that answers with the branches it leads to; the member's recent searches; the branches they
// viewed lately; what's trending; and branches / offers near the member. Every item is short and flat
// (lib/flat). The member is the one signed in.

type Access = Awaited<ReturnType<typeof accessView>>;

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
  const keys = branchSortKeys(rows, locale, near).sort((a, b) => {
    const x = best.get(a.id)!;
    const y = best.get(b.id)!;
    return x.rank - y.rank || x.order - y.order || (near ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) : 0) || `${a.partner.name} ${a.name}`.localeCompare(`${b.partner.name} ${b.name}`);
  });
  const list = pageOf(keys, page, pageSize);
  const cards = await branchCardsInOrder(
    list.items.map((k) => k.row),
    access,
    locale,
    near,
  );
  const result = {
    query: q,
    ...list,
    items: cards.map((card) => {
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
      [...new Set(keys.slice(0, 10).map((k) => k.partner.id))].map((partnerId) => ({ partnerId })),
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
  const visible = access.visible.map((c) => c.id);
  const rows = await listOpenBranches(visible);
  const keys = branchSortKeys(rows, locale, near);
  let offers: Map<string, { title_en: string; title_ar: string }> | null = null;
  if (type === "offers") {
    // The branches with an offer available now (in a shown category), and the best one at each
    const withOffers = (await liveOfferCountsByBranch(keys.map((k) => k.id), visible)).filter((c) => c.n > 0).map((c) => c.branch_id);
    offers = new Map((await bestOfferByBranch(withOffers)).map((o) => [o.branch_id, o]));
  }
  // Why each branch is listed: [matchedBy, matchedText], or null when it isn't
  const reason = (card: (typeof keys)[number]): [MatchKind, string] | null => {
    const row = card.row;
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
  const listed = keys
    .map((key) => ({ key, why: reason(key) }))
    .filter((x): x is { key: (typeof keys)[number]; why: [MatchKind, string] } => x.why !== null)
    .sort(
      (a, b) =>
        (near ? (a.key.distanceKm ?? Infinity) - (b.key.distanceKm ?? Infinity) : 0) ||
        a.why[1].localeCompare(b.why[1]) ||
        `${a.key.partner.name} ${a.key.name}`.localeCompare(`${b.key.partner.name} ${b.key.name}`),
    );
  const list = pageOf(listed, page, pageSize);
  const cards = await branchCardsInOrder(
    list.items.map(({ key }) => key.row),
    access,
    locale,
    near,
  );
  return {
    query: "",
    type,
    ...list,
    items: list.items.map(({ why }, i) => ({ ...flatBranch(cards[i]), matchedBy: why[0], matchedText: why[1] })),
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
export async function getRecentlyViewed(memberId: string, locale: Locale, near: Near, known?: Promise<Access>) {
  const [access, viewed] = await Promise.all([known ?? accessView(memberId, locale), recentlyViewedBranches(memberId, RECENT)]);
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
export async function getTrending(memberId: string, locale: Locale, limit = 8, access?: Promise<Access>) {
  const searched = await trendingSearches(limit);
  const items: { text: string; source: "searches" | "categories" }[] = searched.map((s) => ({ text: s.query, source: "searches" }));
  if (items.length < limit) {
    const taken = new Set(items.map((i) => searchKey(i.text)));
    for (const name of await suggestedCategoryNames(memberId, locale, limit, access)) {
      if (items.length >= limit) break;
      if (!taken.has(searchKey(name))) items.push({ text: name, source: "categories" });
    }
  }
  return { items };
}

/** GET /search/home: the Search screen in one call (recent searches, recently viewed, trending). */
export async function getSearchHome(memberId: string, locale: Locale, near: Near) {
  // What the member can see, built once for both sections
  const access = accessView(memberId, locale);
  const [recent, recentlyViewed, trending] = await Promise.all([
    getRecentSearches(memberId),
    getRecentlyViewed(memberId, locale, near, access),
    getTrending(memberId, locale, undefined, access),
  ]);
  return { recentSearches: recent.items, recentlyViewed: recentlyViewed.items, trending: trending.items };
}

/** GET /branches/nearby: open branches within `radiusKm` of the member, the nearest first. */
export async function getNearbyBranches(memberId: string, locale: Locale, near: NonNullable<Near>, radiusKm: number, page: number, pageSize: number, openNow: boolean) {
  const access = await accessView(memberId, locale);
  const rows = await listOpenBranches(access.visible.map((c) => c.id));
  const close = branchSortKeys(rows, locale, near)
    .filter((b) => b.distanceKm !== null && b.distanceKm <= radiusKm && (!openNow || b.isOpenNow === true))
    .sort((a, b) => a.distanceKm! - b.distanceKm!);
  const cards = await branchCardsInOrder(
    close.slice((page - 1) * pageSize, page * pageSize).map((k) => k.row),
    access,
    locale,
    near,
  );
  return { items: cards.map(flatBranch), total: close.length, page, pageSize, hasMore: page * pageSize < close.length, radiusKm };
}

/** GET /offers/nearby: offers available now at a branch within `radiusKm` of the member, the nearest first. */
export async function getNearbyOffers(memberId: string, locale: Locale, near: NonNullable<Near>, radiusKm: number, page: number, pageSize: number) {
  const access = await accessView(memberId, locale);
  const { rows } = await listLiveOffers(
    memberId,
    access.visible.map((c) => c.id),
    1,
    ALL,
    null,
    { count: false },
  );
  // Each card shows its nearest branch: the offers are ordered by it, then only the page's cards are built
  const keys = await offerSortKeys(rows, access, locale, near, { branches: true, prices: false });
  const distance = (id: string) => keys.get(id)!.distanceKm;
  const close = rows.filter((o) => distance(o.id) !== null && distance(o.id)! <= radiusKm).sort((a, b) => distance(a.id)! - distance(b.id)!);
  const cards = await offerCards(close.slice((page - 1) * pageSize, page * pageSize), access, locale, near);
  const items = cards.map((o) => flatOffer(o as Parameters<typeof flatOffer>[0]));
  return { items, total: close.length, page, pageSize, hasMore: page * pageSize < close.length, radiusKm };
}
