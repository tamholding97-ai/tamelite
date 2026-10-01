import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { applyListOptions, optionLists, pageOf, type ListOptions } from "@/lib/list-options";
import { bestDeals, dealValue, recommendScore, relativePopularity } from "@/lib/recommend";
import { picturesFor } from "@/lib/media";
import { popularity, recordOpen, recordSearch } from "@/lib/popularity";
import { accessView, categoryRef } from "@/modules/categories/categories.service";
import { listPartnerOffers } from "@/modules/offers/offers.repository";
import { offerCards, offerPage, PLAIN, presentBranches, type Near } from "@/modules/offers/offers.service";
import { findOpenBranch, listOpenBranches, liveOfferCountsByBranch, liveOfferPricesByBranch, type OpenBranchRow } from "./branches.repository";

// Branches in the app: each is the Branch of the offers (pin, phones, hours, open now, category)
// plus its partner, how many offers are available there now, and whether the member's plan covers it.

type Access = Awaited<ReturnType<typeof accessView>>;

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
export const branchNotFound = () => new AppError("BRANCH_NOT_FOUND", "This branch isn't available anymore");

/** Branch cards, nearest first when the app sent lat / lng (else in the given order). */
export async function branchCards(rows: OpenBranchRow[], access: Access, locale: Locale, near: Near) {
  const visible = access.visible.map((c) => c.id);
  const ids = rows.map((r) => r.id);
  const [pictures, branchLogos, counts] = await Promise.all([
    picturesFor("partner", [...new Set(rows.map((r) => r.partner_id))]),
    picturesFor("branch", ids),
    liveOfferCountsByBranch(ids, visible),
  ]);
  const cards = rows.map((row) => {
    const [branch] = presentBranches(
      [row],
      access,
      locale,
      near,
      { phone: row.partner_phone, email: row.partner_email, logo: pictures.get(row.partner_id)?.logo ?? null },
      null,
      branchLogos,
    );
    return {
      ...branch,
      partner: { id: row.partner_id, name: pick(row.partner_name_en, row.partner_name_ar, locale), logo: pictures.get(row.partner_id)?.logo ?? null },
      /** Added in the last 30 days (a "New" badge) */
      isNew: row.is_new,
      /** Offers available at this branch now */
      offerCount: counts.find((c) => c.branch_id === row.id)?.n ?? 0,
      /** The member's plan doesn't include this branch's category: show a lock and `availableOn` */
      isLocked: row.category_id ? access.isLocked(row.category_id) : true,
      availableOn: row.category_id ? access.availableOn(row.category_id) : [],
    };
  });
  if (near) cards.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  return cards;
}

type BranchCard = Awaited<ReturnType<typeof branchCards>>[number];

/**
 * Branch cards sorted / filtered with the list options. Default "Recommended": distance, popularity
 * and the best deals at the branch blended; ties keep the given order.
 */
export async function orderBranches(cards: BranchCard[], options: ListOptions, locale: Locale, access: Access, near: Near) {
  const ids = cards.map((c) => c.id);
  const [scores, prices] = await Promise.all([
    popularity("branch_id", ids),
    options.sort === "default" ? liveOfferPricesByBranch(ids, access.visible.map((c) => c.id)) : Promise.resolve([]),
  ]);
  const popular = relativePopularity(scores);
  const deals = (id: string) => bestDeals(prices.filter((o) => o.id === id).map((o) => dealValue(o.original, o.price)));
  return applyListOptions(cards, options, locale, {
    name: (c) => `${c.partner.name} ${c.name}`,
    isNew: (c) => c.isNew,
    isOpenNow: (c) => c.isOpenNow,
    distanceKm: (c) => c.distanceKm,
    popularity: (c) => scores.get(c.id) ?? 0,
    recommended: (c) => recommendScore({ distanceKm: c.distanceKm, popularity: popular(c.id), offers: deals(c.id) }, near !== null),
  });
}

/** GET /branches: every open branch (optionally in a category, or matching a name), "Recommended" first unless sorted otherwise. */
export async function getBranches(
  memberId: string,
  locale: Locale,
  query: { categoryId?: string; search?: string; page: number; pageSize: number },
  near: Near,
  requested: ListOptions = PLAIN,
) {
  // Branches have no "new" filter
  const options = { ...requested, onlyNew: false };
  const access = await accessView(memberId, locale);
  if (query.categoryId && !access.shown.get(query.categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const categoryIds = query.categoryId ? access.subtree(query.categoryId) : access.visible.map((c) => c.id);
  const all = await listOpenBranches(categoryIds, { search: query.search ? likePattern(query.search) : null });
  // Ordering needs every branch (its distance, popularity, deals), so the page is cut after it
  const list = pageOf(await orderBranches(await branchCards(all, access, locale, near), options, locale, access, near), query.page, query.pageSize);
  if (query.search && query.page === 1) await recordSearch(memberId, query.search, list.items.map((b) => ({ partnerId: b.partner.id })));
  // The sort / filter menus (branches: open now only)
  return { ...list, ...optionLists(locale, options, ["openNow"]) };
}

/**
 * The place page of a branch (e.g. "&deli - Al Jazi Gardens"): the header, and the Call / Menu / Info
 * buttons and the description as ready-made objects. Shared by GET /branches/{id} and GET /branches/{id}/offers.
 */
async function branchPage(row: OpenBranchRow, access: Access, locale: Locale, near: Near) {
  const [[card], pictureMap] = await Promise.all([branchCards([row], access, locale, near), picturesFor("partner", [row.partner_id])]);
  const pictures = pictureMap.get(row.partner_id);
  const menu = pictures?.menu ?? null;
  return {
    ...card,
    /** The page title: "&deli - Al Jazi Gardens" (partner - branch) */
    title: `${card.partner.name} - ${card.name}`,
    /** The header picture (the partner's cover) and the round logo (the branch's own, else the partner's) */
    image: pictures?.cover ?? null,
    logo: card.logo,
    partner: {
      ...card.partner,
      image: pictures?.cover ?? null,
      menu,
      /** The partner's main category */
      category: categoryRef(access, row.partner_category_id),
      phone: row.partner_phone,
      email: row.partner_email,
    },
    /** "Call": the branch's numbers, main first (else the partner's), and email; `phone` is the one to dial */
    call: { phone: card.phone, phones: card.phones, email: card.email },
    /** "Menu": the partner's menu file ({ type: "pdf" | "image", url }); null = no menu (hide or disable the button) */
    menu,
    /** "Info": where it is, how to reach it and when it's open (Monday to Sunday) */
    info: {
      address: card.address,
      latitude: card.latitude,
      longitude: card.longitude,
      directionsUrl: card.directionsUrl,
      distanceKm: card.distanceKm,
      phone: card.phone,
      phones: card.phones,
      email: card.email,
      openingHours: card.openingHours,
      isOpenNow: card.isOpenNow,
    },
    /** "Description": about the place (the partner's); "" when not written yet */
    description: pick(row.partner_description_en, row.partner_description_ar, locale),
  };
}

/** GET /branches/{id}: the branch's place page, with the offers available here ("Available Offers"). */
export async function getBranch(memberId: string, id: string, locale: Locale, near: Near) {
  const access = await accessView(memberId, locale);
  const visible = access.visible.map((c) => c.id);
  const row = await findOpenBranch(id, visible);
  if (!row) throw branchNotFound();
  const [page, { rows: offerRows }] = await Promise.all([
    branchPage(row, access, locale, near),
    listPartnerOffers(memberId, row.partner_id, null, row.id, visible, 0, 100),
  ]);
  await recordOpen({ memberId, kind: "branch", partnerId: row.partner_id, branchId: row.id });
  return {
    ...page,
    /** "Available Offers": the offers available at this branch now (each card shows this branch) */
    offers: await offerCards(offerRows, access, locale, near, row.id),
  };
}

/**
 * GET /branches/{id}/offers: the branch's place page (`branch`: title, call, menu, info, description, ...)
 * and its offers available now, a page at a time, sorted / filtered with the list options.
 */
export async function getBranchOffers(
  memberId: string,
  id: string,
  locale: Locale,
  page: number,
  pageSize: number,
  near: Near,
  options: ListOptions = PLAIN,
) {
  const access = await accessView(memberId, locale);
  const visible = access.visible.map((c) => c.id);
  const row = await findOpenBranch(id, visible);
  if (!row) throw branchNotFound();
  const [branch, list] = await Promise.all([
    branchPage(row, access, locale, near),
    offerPage(
      (p, size) => listPartnerOffers(memberId, row.partner_id, null, row.id, visible, (p - 1) * size, size),
      access,
      locale,
      near,
      page,
      pageSize,
      options,
      row.id,
    ),
  ]);
  return {
    /** The page's parts at the top, as the screen reads them (the same as in `branch`) */
    title: branch.title,
    image: branch.image,
    logo: branch.logo,
    address: branch.address,
    call: branch.call,
    menu: branch.menu,
    info: branch.info,
    description: branch.description,
    /** The branch itself (every Branch field, its partner, offer count, ...) */
    branch,
    ...list,
  };
}
