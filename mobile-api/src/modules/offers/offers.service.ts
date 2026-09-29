import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/lib/media";
import { accessView } from "@/modules/categories/categories.service";
import {
  findOffer,
  likeOffer,
  listFavorites,
  listLiveOffers,
  listPartnerOffers,
  offerBranches,
  offerExists,
  unlikeOffer,
  type BranchRow,
  type OfferRow,
} from "./offers.repository";

// Offers in the app: a category's offers (it and everything under it), one offer's details, and
// My List (the offers a member liked). Only active offers of active partners, inside their dates and
// in active categories, ever reach the app. Offers in a category the member's plan doesn't open are
// shown locked, like the category. Dates are the server's.

type Access = Awaited<ReturnType<typeof accessView>>;
export type Near = { lat: number; lng: number } | null;

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const money = (v: string | null) => (v === null ? null : Number(v));
const notFound = () => new AppError("OFFER_NOT_FOUND", "This offer isn't available anymore");

/** Straight-line distance in km (haversine), to one decimal. */
function distanceKm(from: { lat: number; lng: number }, lat: number, lng: number) {
  const rad = Math.PI / 180;
  const dLat = (lat - from.lat) * rad;
  const dLng = (lng - from.lng) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(from.lat * rad) * Math.cos(lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

/**
 * An offer's branches as the app shows them: nearest first when the member's location is known, and
 * the chosen one (`branchId`, e.g. from the card the member tapped) first of all.
 */
function presentBranches(
  rows: BranchRow[],
  locale: Locale,
  near: Near,
  fallback: { phone: string | null; email: string | null },
  chosenId: string | null = null,
) {
  const branches = rows.map((b) => {
    const latitude = b.latitude === null ? null : Number(b.latitude);
    const longitude = b.longitude === null ? null : Number(b.longitude);
    return {
      id: b.id,
      name: pick(b.name_en, b.name_ar, locale),
      address: pick(b.address_en, b.address_ar, locale),
      /** The exact pin (null until one is set in the dashboard) */
      latitude,
      longitude,
      /** "Call": the branch's, else the partner's */
      phone: b.phone ?? fallback.phone,
      email: b.email ?? fallback.email,
      /** km from the member (only when the app sent lat / lng and the branch has a pin) */
      distanceKm: near && latitude !== null && longitude !== null ? distanceKm(near, latitude, longitude) : null,
      /** Opens directions in Google Maps (or the phone's maps app); null without a pin */
      directionsUrl: latitude !== null && longitude !== null ? `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}` : null,
    };
  });
  if (near) branches.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  const chosen = branches.findIndex((b) => b.id === chosenId);
  if (chosen > 0) branches.unshift(...branches.splice(chosen, 1));
  return branches;
}

async function present(rows: OfferRow[], access: Access, locale: Locale, near: Near, detail = false, branchId: string | null = null) {
  const [offerPictures, partnerPictures, branchRows] = await Promise.all([
    picturesFor("offer", rows.map((r) => r.id)),
    picturesFor("partner", [...new Set(rows.map((r) => r.partner_id))]),
    offerBranches(rows.map((r) => r.id)),
  ]);
  return rows.map((row) => {
    const category = access.byId.get(row.category_id);
    const original = money(row.original_price);
    const price = money(row.offer_price);
    const pictures = offerPictures.get(row.id)!;
    const branches = presentBranches(
      branchRows.filter((b) => b.offer_id === row.id),
      locale,
      near,
      { phone: row.partner_phone, email: row.partner_email },
      branchId,
    );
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
      category: category ? { id: category.id, name: access.nameOf(category) } : null,
      originalPrice: original,
      offerPrice: price,
      /** "Save QR 139": original − offer price (null without prices) */
      savings: original !== null && price !== null ? Math.round((original - price) * 100) / 100 : null,
      currency: row.currency,
      validTo: row.valid_to,
      /** The offer's picture (the partner's cover when the offer has none), or null */
      image: pictures.cover ?? partnerPictures.get(row.partner_id)?.cover ?? null,
      /** In the member's My List (the heart) */
      isLiked: row.is_liked,
      /** Its category isn't in the member's plan (e.g. a Free member, or a plan that doesn't include it):
       * show "Unlock Offer", which leads to the plans in `availableOn` */
      isLocked: access.isLocked(row.category_id),
      availableOn: access.availableOn(row.category_id),
    };
    if (!detail) return card;
    // Details: `branches` holds every branch and its first one is the one shown, so no separate `branch`
    const { branch: _shown, ...rest } = card;
    return {
      ...rest,
      description: pick(row.description_en, row.description_ar, locale),
      terms: pick(row.terms_en, row.terms_ar, locale),
      validFrom: row.valid_from,
      categoryPath: category ? access.pathOf(category) : [],
      partner: { ...card.partner, phone: row.partner_phone, email: row.partner_email },
      /** Every branch it can be used at. The first is the one the page shows (the chosen one - branchId -,
       * else the nearest when the app sent lat / lng, else the first); the rest follow, nearest first */
      branches,
      gallery: pictures.gallery,
    };
  });
}

/** GET /categories/{id}/offers: live offers in the category and every category under it. */
export async function getCategoryOffers(memberId: string, categoryId: string, locale: Locale, page: number, pageSize: number, near: Near = null) {
  const access = await accessView(memberId, locale);
  const row = access.byId.get(categoryId);
  if (!row || !access.shown.get(categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const { rows, total } = await listLiveOffers(memberId, access.subtree(categoryId), page, pageSize);
  return {
    category: { id: row.id, name: access.nameOf(row), isLocked: access.isLocked(row.id) },
    items: await present(rows, access, locale, near),
    total,
    page,
    pageSize,
    hasMore: page * pageSize < total,
  };
}

/** GET /offers/{id}: one live offer with everything about it. */
export async function getOffer(memberId: string, offerId: string, locale: Locale, near: Near = null, branchId: string | null = null) {
  const row = await findOffer(memberId, offerId);
  const access = await accessView(memberId, locale);
  if (!row || !row.is_live || !access.shown.get(row.category_id)) throw notFound();
  return (await present([row], access, locale, near, true, branchId))[0];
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
  const row = await findOffer(memberId, offerId);
  const access = await accessView(memberId, locale);
  if (!row || !row.is_live || !access.shown.get(row.category_id)) throw notFound();
  const [current] = await present([row], access, locale, near, false, branchId);
  // A list card (not details), so it has its single `branch`
  const branch = "branch" in current ? current.branch : null;
  // The whole list is [opened offer, ...others]; this page is a slice of it
  const start = (page - 1) * pageSize;
  const offset = Math.max(0, start - 1);
  const limit = page === 1 ? pageSize - 1 : pageSize;
  const others = await listPartnerOffers(memberId, row.partner_id, row.id, branch?.id ?? null, access.visible.map((c) => c.id), offset, limit);
  const items = [...(page === 1 ? [{ ...current, isOpened: true }] : []), ...(await present(others.rows, access, locale, near, false, branch?.id ?? null)).map((o) => ({ ...o, isOpened: false }))];
  const total = others.total + 1;
  return { branch, items, total, page, pageSize, hasMore: page * pageSize < total };
}

/** GET /my-list: the member's liked offers that are active now, the last liked first. */
export async function getMyList(memberId: string, locale: Locale, page: number, pageSize: number, near: Near = null) {
  const access = await accessView(memberId, locale);
  const { rows, total } = await listFavorites(memberId, access.visible.map((c) => c.id), page, pageSize);
  return { items: await present(rows, access, locale, near), total, page, pageSize, hasMore: page * pageSize < total };
}

/** POST /my-list: liked (only an offer the member can see now). Liking twice changes nothing. */
export async function addToMyList(memberId: string, offerId: string, locale: Locale) {
  const row = await findOffer(memberId, offerId);
  const access = await accessView(memberId, locale);
  if (!row || !row.is_live || !access.shown.get(row.category_id)) throw notFound();
  await likeOffer(memberId, offerId);
  return { offerId, isLiked: true };
}

/** DELETE /my-list/{offerId}: removed from My List (any offer, so a heart tapped on a stale screen still works). */
export async function removeFromMyList(memberId: string, offerId: string) {
  if (!(await offerExists(offerId))) throw notFound();
  await unlikeOffer(memberId, offerId);
  return { offerId, isLiked: false };
}
