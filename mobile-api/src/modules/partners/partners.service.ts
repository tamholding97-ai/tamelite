import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { applyListOptions, optionLists, pageOf, type ListOptions } from "@/lib/list-options";
import { bestDeals, dealValue, recommendScore, relativePopularity } from "@/lib/recommend";
import { picturesFor } from "@/lib/media";
import { isOpenNow } from "@/lib/opening-hours";
import { popularity, recordOpen, recordSearch } from "@/lib/popularity";
import { accessView, categoryRef } from "@/modules/categories/categories.service";
import { listPartnerOffers } from "@/modules/offers/offers.repository";
import {
  branchPin,
  groupBy,
  nearestFirst,
  offerCards,
  offerPage,
  openNowOf,
  PLAIN,
  presentBranches,
  shownBranches,
  type Near,
} from "@/modules/offers/offers.service";
import { branchCards, orderBranches } from "@/modules/branches/branches.service";
import { listOpenBranches } from "@/modules/branches/branches.repository";
import {
  findActivePartner,
  listNewPartners,
  likedPartnerIds,
  likePartner,
  listLikedPartners,
  partnerExists,
  unlikePartner,
  listActivePartners,
  liveOfferCountsByPartner,
  liveOfferPricesByPartner,
  openBranches,
  type PartnerRow,
} from "./partners.repository";

// Partners in the app (the places that give the offers): only active partners, their open branches
// in shown categories and their offers available now. The same shapes as everywhere else: `category`
// is { id, name, icon, iconSvg }, pictures are { small, medium, large, width, height }, branches are
// the Branch of the offers.

type Access = Awaited<ReturnType<typeof accessView>>;

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const notFound = () => new AppError("PARTNER_NOT_FOUND", "This place isn't available anymore");

/** Partner cards: name, pictures, category (with lock), branches (nearest first) and offer count. */
async function present(rows: PartnerRow[], access: Access, locale: Locale, near: Near) {
  const ids = rows.map((r) => r.id);
  const visible = access.visible.map((c) => c.id);
  const [pictures, branchRows, counts, liked] = await Promise.all([
    picturesFor("partner", ids),
    openBranches(ids),
    liveOfferCountsByPartner(ids, visible),
    likedPartnerIds(access.memberId, ids),
  ]);
  const shown = shownBranches(branchRows, access);
  const branchesOf = groupBy(shown, (b) => b.partner_id);
  const offerCount = new Map(counts.map((c) => [c.partner_id, c.n]));
  const branchLogos = await picturesFor(
    "branch",
    shown.map((b) => b.id),
  );
  return rows.map((row) => {
    const branches = presentBranches(
      branchesOf.get(row.id) ?? [],
      access,
      locale,
      near,
      { phone: row.phone, email: row.email, logo: pictures.get(row.id)?.logo ?? null },
      null,
      branchLogos,
    );
    return {
      id: row.id,
      name: pick(row.name_en, row.name_ar, locale),
      logo: pictures.get(row.id)?.logo ?? null,
      image: pictures.get(row.id)?.cover ?? null,
      /** Its menu (optional): { type: "pdf" | "image", url } or null */
      menu: pictures.get(row.id)?.menu ?? null,
      /** Its main category: { id, name, icon, iconSvg } */
      category: categoryRef(access, row.category_id),
      /** In the member's My List (the heart) */
      isLiked: liked.has(row.id),
      /** The member's plan doesn't include its category: show a lock and `availableOn` */
      isLocked: row.category_id ? access.isLocked(row.category_id) : true,
      availableOn: row.category_id ? access.availableOn(row.category_id) : [],
      phone: row.phone,
      email: row.email,
      /** Offers available now */
      offerCount: offerCount.get(row.id) ?? 0,
      branchCount: branches.length,
      /** Added in the last 30 days (a "New" badge) */
      isNew: row.is_new,
      /** One of its branches is open right now (Qatar time); null when none has opening hours */
      isOpenNow: openNowOf(branches),
      /** The nearest branch when the app sent lat / lng, else the first; null if none */
      branch: branches[0] ?? null,
      branches,
    };
  });
}

/**
 * What ordering partner cards needs from their shown branches, as present() works it out: the nearest
 * branch's distance (null without the member's location or a pin) and whether one is open now.
 */
async function branchSortKeys(ids: string[], access: Access, near: Near) {
  const branchesOf = groupBy(shownBranches(await openBranches(ids), access), (b) => b.partner_id);
  return new Map(
    ids.map((id) => {
      const branches = nearestFirst(
        (branchesOf.get(id) ?? []).map((b) => ({ id: b.id, distanceKm: branchPin(b, near).distanceKm, isOpenNow: isOpenNow(b.opening_hours) })),
        near,
      );
      return [id, { distanceKm: branches[0]?.distanceKm ?? null, isOpenNow: openNowOf(branches) }];
    }),
  );
}

/**
 * GET /partners: active partners, a page at a time. `categoryId`: in that category or one under it.
 * With lat / lng the nearest come first (by their nearest branch), else by name.
 */
export async function getPartners(
  memberId: string,
  locale: Locale,
  query: {
    categoryId?: string;
    search?: string;
    page: number;
    pageSize: number;
    /** false: don't count it as a search (the Search screen saves its own) */ record?: boolean;
  },
  near: Near,
  options: ListOptions = PLAIN,
  /** The member's accessView when the caller already built it */
  known?: Access,
) {
  const access = known ?? (await accessView(memberId, locale));
  if (query.categoryId && !access.shown.get(query.categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const categoryIds = query.categoryId ? access.subtree(query.categoryId) : access.visible.map((c) => c.id);
  const all = await listActivePartners(categoryIds, query.search ? likePattern(query.search) : null);
  // Every partner is scored (default "Recommended": nearest branch, popularity and best deals blended), then the page is cut
  // and only its cards are built. Branches are read for ordering only when the sort / filters use them.
  const ids = all.map((r) => r.id);
  const needsBranches = options.openNow || (near !== null && (options.sort === "nearby" || options.sort === "default"));
  const [keys, scores, prices] = await Promise.all([
    needsBranches ? branchSortKeys(ids, access, near) : new Map<string, { distanceKm: number | null; isOpenNow: boolean | null }>(),
    options.sort === "popular" || options.sort === "default" ? popularity("partner_id", ids) : new Map<string, number>(),
    options.sort === "default" ? liveOfferPricesByPartner(ids, categoryIds) : Promise.resolve([]),
  ]);
  const popular = relativePopularity(scores);
  const pricesOf = groupBy(prices, (o) => o.id);
  const deals = (id: string) => bestDeals((pricesOf.get(id) ?? []).map((o) => dealValue(o.original, o.price)));
  const ordered = applyListOptions(all, options, locale, {
    name: (r) => pick(r.name_en, r.name_ar, locale),
    isNew: (r) => r.is_new,
    isOpenNow: (r) => keys.get(r.id)?.isOpenNow ?? null,
    distanceKm: (r) => keys.get(r.id)?.distanceKm ?? null,
    popularity: (r) => scores.get(r.id) ?? 0,
    recommended: (r) => recommendScore({ distanceKm: keys.get(r.id)?.distanceKm ?? null, popularity: popular(r.id), offers: deals(r.id) }, near !== null),
  });
  const list = pageOf(ordered, query.page, query.pageSize);
  const items = (await present(list.items, access, locale, near)).map(({ branches: _all, ...card }) => card);
  if (query.search && query.page === 1 && query.record !== false)
    await recordSearch(
      memberId,
      query.search,
      items.map((p) => ({ partnerId: p.id })),
    );
  // The sort / filter menus (partners: new and open now)
  return { ...list, items, ...optionLists(locale, options, ["new", "openNow"]) };
}

/** GET /partners/{id}: one partner with every open branch and its offers available now. */
export async function getPartner(memberId: string, id: string, locale: Locale, near: Near) {
  const access = await accessView(memberId, locale);
  const visible = access.visible.map((c) => c.id);
  const row = await findActivePartner(id, visible);
  if (!row) throw notFound();
  const [card] = await present([row], access, locale, near);
  const { rows: offerRows } = await listPartnerOffers(memberId, row.id, null, null, visible, 0, 100);
  await recordOpen({ memberId, kind: "partner", partnerId: row.id });
  const { branch: _nearest, ...rest } = card;
  return {
    ...rest,
    /** About the place; "" when not written yet */
    description: pick(row.description_en, row.description_ar, locale),
    /** Every open branch, nearest first when the app sent lat / lng */
    branches: card.branches,
    /** Its offers available now (offer cards, as in every list) */
    offers: await offerCards(offerRows, access, locale, near),
  };
}

/** A shown category for the flow (category -> partners -> branches -> offers), or CATEGORY_NOT_FOUND. */
function shownCategory(access: Access, categoryId: string | undefined) {
  if (categoryId === undefined) return null;
  const row = access.byId.get(categoryId);
  if (!row || !access.shown.get(categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  return row;
}

/** GET /categories/{id}/partners: the partners in a category (or a sub-category), as GET /partners?categoryId=. */
export async function getCategoryPartners(
  memberId: string,
  categoryId: string,
  locale: Locale,
  query: { search?: string; page: number; pageSize: number },
  near: Near,
  options: ListOptions = PLAIN,
) {
  const access = await accessView(memberId, locale);
  const row = shownCategory(access, categoryId)!;
  const list = await getPartners(memberId, locale, { ...query, categoryId }, near, options, access);
  return { category: { id: row.id, name: access.nameOf(row), path: access.pathOf(row), isLocked: access.isLocked(row.id) }, ...list };
}

/** The partner (active, in a shown category) and its short form for the flow lists. */
async function partnerFor(access: Access, id: string, locale: Locale) {
  const row = await findActivePartner(
    id,
    access.visible.map((c) => c.id),
  );
  if (!row) throw notFound();
  const pictures = (await picturesFor("partner", [row.id])).get(row.id);
  return { row, partner: { id: row.id, name: pick(row.name_en, row.name_ar, locale), logo: pictures?.logo ?? null } };
}

/**
 * GET /partners/{id}/branches: the partner's open branches (nearest first with lat / lng). `categoryId`:
 * only those in that category or under it (to stay in the category the member came from).
 */
export async function getPartnerBranches(
  memberId: string,
  id: string,
  locale: Locale,
  categoryId: string | undefined,
  near: Near,
  options: ListOptions = PLAIN,
) {
  const access = await accessView(memberId, locale);
  const category = shownCategory(access, categoryId);
  const { partner } = await partnerFor(access, id, locale);
  const rows = await listOpenBranches(category ? access.subtree(category.id) : access.visible.map((c) => c.id), { partnerId: id });
  // Branches have no "new" filter
  const used = { ...options, onlyNew: false };
  return {
    partner,
    items: await orderBranches(await branchCards(rows, access, locale, near), used, locale, access, near),
    ...optionLists(locale, used, ["openNow"]),
  };
}

/**
 * GET /partners/{id}/offers: the partner's offers available now. `branchId`: only those valid at that
 * branch (each card then shows it); `categoryId`: only those in that category or under it.
 */
export async function getPartnerOffers(
  memberId: string,
  id: string,
  locale: Locale,
  query: { branchId?: string; categoryId?: string; page: number; pageSize: number },
  near: Near,
  options: ListOptions = PLAIN,
) {
  const access = await accessView(memberId, locale);
  const category = shownCategory(access, query.categoryId);
  const { partner } = await partnerFor(access, id, locale);
  const categoryIds = category ? access.subtree(category.id) : access.visible.map((c) => c.id);
  if (query.branchId && !(await listOpenBranches(categoryIds, { partnerId: id })).some((b) => b.id === query.branchId)) {
    throw new AppError("BRANCH_NOT_FOUND", "This branch isn't available anymore");
  }
  const branchId = query.branchId ?? null;
  const list = await offerPage(
    (page, size) => listPartnerOffers(memberId, id, null, branchId, categoryIds, (page - 1) * size, size, { count: false }),
    access,
    locale,
    near,
    query.page,
    query.pageSize,
    options,
    branchId,
  );
  return { partner, ...list };
}

// ---------------------------------------------------------------- My List (liked partners)

/** GET /my-list/partners: the member's liked partners that are active now, the last liked first. */
export async function getMyPartners(memberId: string, locale: Locale, page: number, pageSize: number, near: Near) {
  const access = await accessView(memberId, locale);
  const all = await listLikedPartners(
    memberId,
    access.visible.map((c) => c.id),
  );
  const list = pageOf(all, page, pageSize);
  return { ...list, items: (await present(list.items, access, locale, near)).map(({ branches: _all, ...card }) => card) };
}

/** POST /my-list/partners: liked (only a partner the member can see now). Liking twice changes nothing. */
export async function addPartnerToMyList(memberId: string, partnerId: string, locale: Locale) {
  const access = await accessView(memberId, locale);
  if (
    !(await findActivePartner(
      partnerId,
      access.visible.map((c) => c.id),
    ))
  ) {
    throw notFound();
  }
  await likePartner(memberId, partnerId);
  return { partnerId, isLiked: true };
}

/** DELETE /my-list/partners/{id}: removed (any partner, so a heart tapped on a stale screen still works). */
export async function removePartnerFromMyList(memberId: string, partnerId: string) {
  if (!(await partnerExists(partnerId))) throw notFound();
  await unlikePartner(memberId, partnerId);
  return { partnerId, isLiked: false };
}

/**
 * GET /partners/new-brands ("New brands"): the partners that joined most recently (the day they first became
 * active), the newest first, as short items.
 */
export async function getNewPartners(memberId: string, locale: Locale, limit: number) {
  const access = await accessView(memberId, locale);
  const rows = await listNewPartners(
    access.visible.map((c) => c.id),
    limit,
  );
  const cards = await present(rows, access, locale, null);
  return {
    items: cards.map((card, i) => ({
      id: card.id,
      name: card.name,
      logo: card.logo?.small ?? card.logo?.medium ?? null,
      image: card.image?.medium ?? card.image?.small ?? null,
      category: card.category?.name ?? null,
      offerCount: card.offerCount,
      branchCount: card.branchCount,
      /** When it joined TAM Elite */
      joinedAt: rows[i].joined_at.toISOString(),
      /** Joined in the last 30 days */
      isNew: Date.now() - rows[i].joined_at.getTime() < 30 * 86_400_000,
      isLocked: card.isLocked,
      isLiked: card.isLiked,
    })),
  };
}
