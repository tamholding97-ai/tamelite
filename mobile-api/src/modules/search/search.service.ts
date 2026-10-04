import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { flatBranch, flatOffer, flatPartner, matchRank, searchKey } from "@/lib/flat";
import { recordSearch } from "@/lib/popularity";
import { branchCards, getBranches } from "@/modules/branches/branches.service";
import { listOpenBranches, listOpenBranchesByIds } from "@/modules/branches/branches.repository";
import { accessView, searchCategories, suggestedCategoryNames } from "@/modules/categories/categories.service";
import { listLiveOffers } from "@/modules/offers/offers.repository";
import { getOffers, offerCards, type Near } from "@/modules/offers/offers.service";
import { getPartners } from "@/modules/partners/partners.service";
import { pageOf } from "@/lib/list-options";
import { listRecentSearches, recentlyViewedBranches, removeRecentSearches, saveRecentSearch, trendingSearches } from "./search.repository";

// The app's Search screen and "near you": one search across categories, partners, branches (names
// and addresses: malls, areas, hotels) and offers; the member's recent searches; the branches they
// viewed lately; what's trending; and branches / offers near the member. Every item is short and flat
// (lib/flat). The member is the one signed in.

const ALL = 100_000;
const RECENT = 10;

/**
 * GET /search?q=: everything that matches, by type, best matches first (the name starts with the
 * words, then a word starts with them, then contains them); `limit` per type. `save`: the member
 * pressed search / tapped a suggestion: kept in recent searches and counted for trending / popular.
 */
export async function search(memberId: string, locale: Locale, text: string, limit: number, near: Near, save: boolean) {
  const q = text.trim();
  const query = { search: q, page: 1, pageSize: ALL, record: false };
  const [categories, partners, branches, offers] = await Promise.all([
    searchCategories(memberId, locale, q, limit),
    getPartners(memberId, locale, query, near),
    getBranches(memberId, locale, query, near),
    getOffers(memberId, locale, query, near),
  ]);
  const best = <T>(items: T[], names: (item: T) => (string | null)[]) =>
    [...items].sort((a, b) => matchRank(q, ...names(a)) - matchRank(q, ...names(b))).slice(0, limit);
  const result = {
    query: q,
    total: categories.total + partners.total + branches.total + offers.total,
    categories,
    partners: { total: partners.total, items: best(partners.items, (p) => [p.name]).map(flatPartner) },
    branches: { total: branches.total, items: best(branches.items, (b) => [b.name, b.partner.name, b.address]).map(flatBranch) },
    offers: { total: offers.total, items: best(offers.items, (o) => [o.title, o.partner.name]).map(flatOffer) },
  };
  if (save) {
    await saveRecentSearch(memberId, q.slice(0, 80), searchKey(q).slice(0, 80), result.total);
    await recordSearch(memberId, q, [
      ...result.partners.items.map((p) => ({ partnerId: p.id })),
      ...result.offers.items.map((o) => ({ partnerId: o.partnerId, offerId: o.id })),
    ]);
  }
  return result;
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

export const SEARCH_TYPES = ["categories", "subcategories", "partners", "branches", "offers"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

/**
 * GET /search?q=&type=: search one kind only, best matches first, one page at a time.
 * categories = main categories, subcategories = sub-categories, partners, branches, offers.
 */
export async function searchOneType(
  memberId: string,
  locale: Locale,
  text: string,
  type: SearchType,
  page: number,
  pageSize: number,
  near: Near,
  save: boolean,
) {
  const q = text.trim();
  const query = { search: q, page: 1, pageSize: ALL, record: false };
  const ranked = <T>(items: T[], names: (item: T) => (string | null)[]) => [...items].sort((a, b) => matchRank(q, ...names(a)) - matchRank(q, ...names(b)));
  let all: unknown[];
  let saved: { partnerId: string; offerId?: string }[] = [];
  if (type === "categories" || type === "subcategories") {
    all = (await searchCategories(memberId, locale, q, ALL, type === "categories" ? "main" : "sub")).items;
  } else if (type === "partners") {
    const items = ranked((await getPartners(memberId, locale, query, near)).items, (p) => [p.name]).map(flatPartner);
    saved = items.slice(0, 10).map((p) => ({ partnerId: p.id }));
    all = items;
  } else if (type === "branches") {
    all = ranked((await getBranches(memberId, locale, query, near)).items, (b) => [b.name, b.partner.name, b.address]).map(flatBranch);
  } else {
    const items = ranked((await getOffers(memberId, locale, query, near)).items, (o) => [o.title, o.partner.name]).map(flatOffer);
    saved = items.slice(0, 10).map((o) => ({ partnerId: o.partnerId, offerId: o.id }));
    all = items;
  }
  if (save) {
    await saveRecentSearch(memberId, q.slice(0, 80), searchKey(q).slice(0, 80), all.length);
    await recordSearch(memberId, q, saved);
  }
  return { query: q, type, ...pageOf(all, page, pageSize) };
}
