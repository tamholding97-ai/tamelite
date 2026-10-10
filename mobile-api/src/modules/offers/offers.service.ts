import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor, type Picture } from "@/lib/media";
import { applyListOptions, pageOf, type ListOptions } from "@/lib/list-options";
import { dealValue, recommendScore, relativePopularity } from "@/lib/recommend";
import { isOpenNow, presentHours } from "@/lib/opening-hours";
import { popularity, recordOpen, recordSearch } from "@/lib/popularity";
import { accessView, categoryRef } from "@/modules/categories/categories.service";
import { listOfferCardPrices, priceForMember } from "./offer-card-prices";
import {
  findOffer,
  likeOffer,
  listFavorites,
  listLiveOffers,
  listPartnerOffers,
  offerBranches,
  offerExists,
  openPlaces,
  unlikeOffer,
  type BranchRow,
  type OfferRow,
  activeRedemptions,
} from "./offers.repository";

// Offers in the app: a category's offers (it and everything under it), one offer's details, and
// My List (the offers a member liked). Only active offers of active partners, inside their dates and
// in active categories, ever reach the app. Offers in a category the member's plan doesn't open are
// shown locked, like the category. Dates are the server's.

type Access = Awaited<ReturnType<typeof accessView>>;

/** The list's usual order, nothing filtered */
export const PLAIN: ListOptions = { sort: "default", onlyNew: false, openNow: false };
/** "Every row" when a list has to be sorted / filtered before the page is cut */
const ALL = 100_000;

export type Near = { lat: number; lng: number } | null;

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const money = (v: string | null) => (v === null ? null : Number(v));
const notFound = () => new AppError("OFFER_NOT_FOUND", "This offer isn't available anymore");

/** Straight-line distance in km (haversine), to one decimal. */
export function distanceKm(from: { lat: number; lng: number }, lat: number, lng: number) {
  const rad = Math.PI / 180;
  const dLat = (lat - from.lat) * rad;
  const dLng = (lng - from.lng) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(from.lat * rad) * Math.cos(lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

/** A branch's pin, and how far it is from the member (only with their location and a pin). */
export function branchPin(b: { latitude: string | null; longitude: string | null }, near: Near) {
  const latitude = b.latitude === null ? null : Number(b.latitude);
  const longitude = b.longitude === null ? null : Number(b.longitude);
  return { latitude, longitude, distanceKm: near && latitude !== null && longitude !== null ? distanceKm(near, latitude, longitude) : null };
}

/** Nearest first when the member's location is known, and the chosen one first of all (sorts in place). */
export function nearestFirst<T extends { id: string; distanceKm: number | null }>(branches: T[], near: Near, chosenId: string | null = null) {
  if (near) branches.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  const chosen = branches.findIndex((b) => b.id === chosenId);
  if (chosen > 0) branches.unshift(...branches.splice(chosen, 1));
  return branches;
}

/** A place is open now when one of its branches is; null when none has opening hours. */
export function openNowOf(branches: { isOpenNow: boolean | null }[]) {
  return branches.some((b) => b.isOpenNow === true) ? true : branches.every((b) => b.isOpenNow === null) ? null : false;
}

/** Only branches in a shown category reach the app. */
export function shownBranches<T extends { category_id: string | null }>(rows: T[], access: Access) {
  return rows.filter((b) => b.category_id !== null && access.shown.get(b.category_id));
}

export function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

/**
 * An offer's branches as the app shows them: nearest first when the member's location is known, and
 * the chosen one (`branchId`, e.g. from the card the member tapped) first of all.
 */
export function presentBranches(
  rows: BranchRow[],
  access: Access,
  locale: Locale,
  near: Near,
  fallback: { phone: string | null; email: string | null; logo?: Picture | null },
  chosenId: string | null = null,
  logos: Map<string, { logo: Picture | null }> = new Map(),
) {
  const branches = rows.map((b) => {
    const { latitude, longitude, distanceKm } = branchPin(b, near);
    const phones = b.phones.length ? b.phones : fallback.phone ? [fallback.phone] : [];
    return {
      id: b.id,
      name: pick(b.name_en, b.name_ar, locale),
      address: pick(b.address_en, b.address_ar, locale),
      /** Its own logo, else the partner's (null if neither has one) */
      logo: logos.get(b.id)?.logo ?? fallback.logo ?? null,
      /** The exact pin (null until one is set in the dashboard) */
      latitude,
      longitude,
      /** "Call": the main number (the branch's first, else the partner's) */
      phone: phones[0] ?? null,
      /** Every number, main first (the branch's, else the partner's) */
      phones,
      email: b.email ?? fallback.email,
      /** Monday to Sunday: { day, name, isToday, closed, slots: [{ opens, closes }] }; null when not set */
      openingHours: presentHours(b.opening_hours, locale),
      /** Open right now (Qatar time, the server's clock); null when the hours aren't set */
      isOpenNow: isOpenNow(b.opening_hours),
      /** km from the member (only when the app sent lat / lng and the branch has a pin) */
      distanceKm,
      /** Opens directions in Google Maps (or the phone's maps app); null without a pin */
      directionsUrl: latitude !== null && longitude !== null ? `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}` : null,
      /** The partner's category or a sub-category of it */
      category: categoryRef(access, b.category_id),
    };
  });
  return nearestFirst(branches, near, chosenId);
}

/** Whether the app may show this offer: live, and an open branch (or its partner) in a shown category. */
async function isVisible(row: OfferRow | null, access: Access): Promise<boolean> {
  if (!row || !row.is_live) return false;
  return (await openPlaces([row.id])).some((p) => p.category_id !== null && access.shown.get(p.category_id));
}

async function present(rows: OfferRow[], access: Access, locale: Locale, near: Near, detail = false, branchId: string | null = null) {
  const [offerPictures, partnerPictures, allBranchRows, redemptions, cardPrices] = await Promise.all([
    picturesFor(
      "offer",
      rows.map((r) => r.id),
    ),
    picturesFor("partner", [...new Set(rows.map((r) => r.partner_id))]),
    offerBranches(rows.map((r) => r.id)),
    activeRedemptions(
      access.memberId,
      rows.map((r) => r.id),
    ),
    listOfferCardPrices(rows.map((r) => r.id)),
  ]);
  const redeemed = new Map(redemptions.map((r) => [r.offer_id, r]));
  const branchRows = shownBranches(allBranchRows, access);
  const branchesOf = groupBy(branchRows, (b) => b.offer_id);
  const categoryOf = new Map(branchRows.map((b) => [b.id, b.category_id]));
  const pricesOf = groupBy(cardPrices, (c) => c.offer_id);
  const branchLogos = await picturesFor("branch", [...new Set(branchRows.map((b) => b.id))]);
  return rows.map((row) => {
    const original = money(row.original_price);
    // The price for the member's own card (an offer can price each card type differently)
    const forMember = priceForMember(pricesOf.get(row.id) ?? [], row.id, access.plan, money(row.offer_price), locale);
    const price = forMember.offerPrice;
    const pictures = offerPictures.get(row.id)!;
    const branches = presentBranches(
      branchesOf.get(row.id) ?? [],
      access,
      locale,
      near,
      { phone: row.partner_phone, email: row.partner_email, logo: partnerPictures.get(row.partner_id)?.logo ?? null },
      branchId,
      branchLogos,
    );
    // Its category here: the shown branch's (a sub-category, or the partner's), else the partner's
    const categoryId = branches[0] ? categoryOf.get(branches[0].id)! : row.partner_category_id;
    // Locked: the member's card doesn't open the category, or the offer isn't for their card type
    const locked = (categoryId ? access.isLocked(categoryId) : true) || !forMember.included;
    const unlockWith = (categoryId ? access.availableOn(categoryId) : []).filter((c) => !forMember.keys || forMember.keys.includes(c.key));
    const card = {
      id: row.id,
      title: pick(row.title_en, row.title_ar, locale),
      partner: {
        id: row.partner_id,
        name: pick(row.partner_name_en, row.partner_name_ar, locale),
        /** The nearest (or first) branch's name: "Sushiminto — Porto Arabia" */
        location: branches[0]?.name ?? "",
        logo: partnerPictures.get(row.partner_id)?.logo ?? null,
      },
      /** Where to use it: the chosen branch (branchId), else the nearest when the app sent lat / lng, else the first; null if none */
      branch: branches[0] ?? null,
      /** How many branches it can be used at ("+2 more branches") */
      branchCount: branches.length,
      /** Added in the last 30 days (a "New" badge) */
      isNew: row.is_new,
      /** One of its branches is open right now (Qatar time); null when none has opening hours */
      isOpenNow: openNowOf(branches),
      /** The category of the branch shown (or the partner's): { id, name, icon, iconSvg } */
      category: categoryRef(access, categoryId),
      originalPrice: original,
      /** What the member pays with their card (when it isn't included: the best price, with isLocked) */
      offerPrice: price,
      /** "Save QR 139": original − offer price (null without prices) */
      savings: original !== null && price !== null ? Math.round((original - price) * 100) / 100 : null,
      /** The discount for the member's card, in % (null without prices) */
      discountPercent: forMember.discountPercent ?? (original && price !== null ? Math.round((1 - price / original) * 10000) / 100 : null),
      currency: row.currency,
      validTo: row.valid_to,
      /** The offer's picture (the partner's cover when the offer has none), or null */
      image: pictures.cover ?? partnerPictures.get(row.partner_id)?.cover ?? null,
      /** In the member's My List (the heart) */
      isLiked: row.is_liked,
      /** Its category isn't in the member's plan (e.g. a Free member, or a plan that doesn't include it):
       * show "Unlock Offer", which leads to the plans in `availableOn` */
      isLocked: locked,
      availableOn: unlockWith,
      /** The member redeemed it in the last month: show "Redeemed" and "Available again on {availableAgainAt}" */
      isRedeemed: redeemed.has(row.id),
      redeemedAt: redeemed.get(row.id)?.redeemed_at.toISOString() ?? null,
      /** When it can be redeemed again (one month after redeeming); null when it can be redeemed now */
      availableAgainAt: redeemed.get(row.id)?.available_again_at.toISOString() ?? null,
      /** Show the "Redeem Offer" button: not locked by the plan and not redeemed in the last month */
      canRedeem: !locked && !redeemed.has(row.id),
    };
    if (!detail) return card;
    // Details: `branches` holds every branch and its first one is the one shown, so no separate `branch`
    const { branch: _shown, ...rest } = card;
    return {
      ...rest,
      description: pick(row.description_en, row.description_ar, locale),
      /** "Details & Exclusions": the terms, one point each (show as a bulleted list); [] when none */
      terms: locale === "ar" && row.terms_ar.length ? row.terms_ar : row.terms_en,
      validFrom: row.valid_from,
      /** The price for each card type it's for, the highest card first ("VIP pays QAR 50"); isYours = the member's card */
      cardPrices: forMember.cards,
      categoryPath: categoryId && access.byId.get(categoryId) ? access.pathOf(access.byId.get(categoryId)!) : [],
      /** menu: the partner's menu file ({ type: "pdf" | "image", url }) or null */
      partner: { ...card.partner, phone: row.partner_phone, email: row.partner_email, menu: partnerPictures.get(row.partner_id)?.menu ?? null },
      /** Every branch it can be used at. The first is the one the page shows (the chosen one - branchId -,
       * else the nearest when the app sent lat / lng, else the first); the rest follow, nearest first */
      branches,
      gallery: pictures.gallery,
    };
  });
}

/** Offer cards (as in every list): for other modules, e.g. a partner's offers. `branchId`: the branch each card shows. */
export function offerCards(rows: OfferRow[], access: Access, locale: Locale, near: Near, branchId: string | null = null) {
  return present(rows, access, locale, near, false, branchId);
}

/** GET /categories/{id}/offers: live offers in the category and every category under it. */
export async function getCategoryOffers(
  memberId: string,
  categoryId: string,
  locale: Locale,
  page: number,
  pageSize: number,
  near: Near = null,
  options: ListOptions = PLAIN,
) {
  const access = await accessView(memberId, locale);
  const row = access.byId.get(categoryId);
  if (!row || !access.shown.get(categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const list = await offerPage(
    (p, size) => listLiveOffers(memberId, access.subtree(categoryId), p, size, null, { count: false }),
    access,
    locale,
    near,
    page,
    pageSize,
    options,
  );
  return { category: { id: row.id, name: access.nameOf(row), isLocked: access.isLocked(row.id) }, ...list };
}

/**
 * What ordering offer cards needs, worked out as present() does but without building the cards: the
 * shown branch's distance (`branchId` first, else the nearest), whether a branch is open now, and the
 * member's price. Branches and card prices are only read when asked for.
 */
export async function offerSortKeys(
  rows: OfferRow[],
  access: Access,
  locale: Locale,
  near: Near,
  needs: { branches: boolean; prices: boolean },
  branchId: string | null = null,
) {
  const ids = rows.map((r) => r.id);
  const [branchRows, cardPrices] = await Promise.all([
    needs.branches ? offerBranches(ids) : ([] as BranchRow[]),
    needs.prices ? listOfferCardPrices(ids) : [],
  ]);
  const branchesOf = groupBy(shownBranches(branchRows, access), (b) => b.offer_id);
  const pricesOf = groupBy(cardPrices, (c) => c.offer_id);
  return new Map(
    rows.map((row) => {
      const branches = nearestFirst(
        (branchesOf.get(row.id) ?? []).map((b) => ({ id: b.id, distanceKm: branchPin(b, near).distanceKm, isOpenNow: isOpenNow(b.opening_hours) })),
        near,
        branchId,
      );
      return [
        row.id,
        {
          distanceKm: branches[0]?.distanceKm ?? null,
          isOpenNow: openNowOf(branches),
          offerPrice: priceForMember(pricesOf.get(row.id) ?? [], row.id, access.plan, money(row.offer_price), locale).offerPrice,
        },
      ];
    }),
  );
}

/**
 * A page of offer cards, sorted / filtered with the list options: every offer of the list is read,
 * ordered (default: "Recommended" = nearest branch, popularity and the deal blended; ties keep the
 * dashboard's order) and filtered, then the page is cut and only its cards are built. `branchId`:
 * the branch each card shows. `fetch` is asked for every row (no count needed).
 */
export async function offerPage(
  fetch: (page: number, pageSize: number) => Promise<{ rows: OfferRow[] }>,
  access: Access,
  locale: Locale,
  near: Near,
  page: number,
  pageSize: number,
  options: ListOptions,
  branchId: string | null = null,
) {
  const { rows } = await fetch(1, ALL);
  const needs = {
    // Distance counts for nearby, and for "Recommended" with the member's location
    branches: options.openNow || (near !== null && (options.sort === "nearby" || options.sort === "default")),
    prices: options.sort === "default",
  };
  const [keys, scores] = await Promise.all([
    offerSortKeys(rows, access, locale, near, needs, branchId),
    options.sort === "popular" || options.sort === "default"
      ? popularity(
          "offer_id",
          rows.map((r) => r.id),
        )
      : Promise.resolve(new Map<string, number>()),
  ]);
  const popular = relativePopularity(scores);
  const key = (row: OfferRow) => keys.get(row.id)!;
  const ordered = applyListOptions(rows, options, locale, {
    name: (r) => pick(r.title_en, r.title_ar, locale),
    isNew: (r) => r.is_new,
    isOpenNow: (r) => key(r).isOpenNow,
    distanceKm: (r) => key(r).distanceKm,
    popularity: (r) => scores.get(r.id) ?? 0,
    recommended: (r) =>
      recommendScore({ distanceKm: key(r).distanceKm, popularity: popular(r.id), offers: dealValue(money(r.original_price), key(r).offerPrice) }, near !== null),
  });
  const list = pageOf(ordered, page, pageSize);
  return { ...list, items: await present(list.items, access, locale, near, false, branchId) };
}

/** GET /offers: every offer available now (optionally matching a title or partner name). */
export async function getOffers(
  memberId: string,
  locale: Locale,
  query: { search?: string; page: number; pageSize: number; /** false: don't count it as a search (the Search screen saves its own) */ record?: boolean },
  near: Near = null,
  options: ListOptions = PLAIN,
) {
  const access = await accessView(memberId, locale);
  const search = query.search ? `%${query.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const visible = access.visible.map((c) => c.id);
  const list = await offerPage(
    (p, size) => listLiveOffers(memberId, visible, p, size, search, { count: false }),
    access,
    locale,
    near,
    query.page,
    query.pageSize,
    options,
  );
  if (query.search && query.page === 1 && query.record !== false)
    await recordSearch(
      memberId,
      query.search,
      list.items.map((o) => ({ partnerId: o.partner.id, offerId: o.id })),
    );
  return list;
}

/** GET /offers/{id}: one live offer with everything about it. */
/** For redeeming: the offer as the member sees it (with every branch it can be used at), or OFFER_NOT_FOUND. */
export async function offerForRedeem(memberId: string, offerId: string, locale: Locale, near: Near, branchId: string | null) {
  const [row, access] = await Promise.all([findOffer(memberId, offerId), accessView(memberId, locale)]);
  if (!(await isVisible(row, access))) throw notFound();
  const [offer] = await present([row!], access, locale, near, true, branchId);
  return { row: row!, offer: offer as Extract<typeof offer, { branches: unknown }> };
}

export async function getOffer(memberId: string, offerId: string, locale: Locale, near: Near = null, branchId: string | null = null) {
  const [row, access] = await Promise.all([findOffer(memberId, offerId), accessView(memberId, locale)]);
  if (!(await isVisible(row, access))) throw notFound();
  const [offer] = await present([row!], access, locale, near, true, branchId);
  const shown = "branches" in offer ? (offer.branches[0]?.id ?? null) : null;
  await recordOpen({ memberId, kind: "offer", partnerId: row!.partner_id, offerId, branchId: shown });
  return offer;
}

/**
 * GET /offers/{id}/menu: the "Menu" of the place - the opened offer first, then the partner's other
 * live offers that can be used at the same branch (the chosen one, else the nearest / first).
 */
export async function getOfferMenu(
  memberId: string,
  offerId: string,
  locale: Locale,
  page: number,
  pageSize: number,
  near: Near = null,
  branchId: string | null = null,
) {
  const [row, access] = await Promise.all([findOffer(memberId, offerId), accessView(memberId, locale)]);
  if (!(await isVisible(row, access))) throw notFound();
  const [current] = await present([row!], access, locale, near, false, branchId);
  // A list card (not details), so it has its single `branch`
  const branch = "branch" in current ? current.branch : null;
  // The whole list is [opened offer, ...others]; this page is a slice of it
  const start = (page - 1) * pageSize;
  const offset = Math.max(0, start - 1);
  const limit = page === 1 ? pageSize - 1 : pageSize;
  const others = await listPartnerOffers(
    memberId,
    row!.partner_id,
    row!.id,
    branch?.id ?? null,
    access.visible.map((c) => c.id),
    offset,
    limit,
  );
  const items = [
    ...(page === 1 ? [{ ...current, isOpened: true }] : []),
    ...(await present(others.rows, access, locale, near, false, branch?.id ?? null)).map((o) => ({ ...o, isOpened: false })),
  ];
  const total = others.total + 1;
  return { branch, items, total, page, pageSize, hasMore: page * pageSize < total };
}

/** GET /my-list: the member's liked offers that are active now, the last liked first. */
export async function getMyList(memberId: string, locale: Locale, page: number, pageSize: number, near: Near = null) {
  const access = await accessView(memberId, locale);
  const { rows, total } = await listFavorites(
    memberId,
    access.visible.map((c) => c.id),
    page,
    pageSize,
  );
  return { items: await present(rows, access, locale, near), total, page, pageSize, hasMore: page * pageSize < total };
}

/** POST /my-list: liked (only an offer the member can see now). Liking twice changes nothing. */
export async function addToMyList(memberId: string, offerId: string, locale: Locale) {
  const [row, access] = await Promise.all([findOffer(memberId, offerId), accessView(memberId, locale)]);
  if (!(await isVisible(row, access))) throw notFound();
  await likeOffer(memberId, offerId);
  return { offerId, isLiked: true };
}

/** DELETE /my-list/{offerId}: removed from My List (any offer, so a heart tapped on a stale screen still works). */
export async function removeFromMyList(memberId: string, offerId: string) {
  if (!(await offerExists(offerId))) throw notFound();
  await unlikeOffer(memberId, offerId);
  return { offerId, isLiked: false };
}
