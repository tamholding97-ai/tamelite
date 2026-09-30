import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/lib/media";
import { accessView, categoryRef } from "@/modules/categories/categories.service";
import { listPartnerOffers } from "@/modules/offers/offers.repository";
import { offerCards, presentBranches, type Near } from "@/modules/offers/offers.service";
import { findOpenBranch, listOpenBranches, liveOfferCountsByBranch, type OpenBranchRow } from "./branches.repository";

// Branches in the app: each is the Branch of the offers (pin, phones, hours, open now, category)
// plus its partner, how many offers are available there now, and whether the member's plan covers it.

type Access = Awaited<ReturnType<typeof accessView>>;

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const likePattern = (value: string) => `%${value.replace(/[\%_]/g, (c) => `\${c}`)}%`;
export const branchNotFound = () => new AppError("BRANCH_NOT_FOUND", "This branch isn't available anymore");

/** Branch cards, nearest first when the app sent lat / lng (else in the given order). */
export async function branchCards(rows: OpenBranchRow[], access: Access, locale: Locale, near: Near) {
  const visible = access.visible.map((c) => c.id);
  const [pictures, counts] = await Promise.all([
    picturesFor("partner", [...new Set(rows.map((r) => r.partner_id))]),
    liveOfferCountsByBranch(
      rows.map((r) => r.id),
      visible,
    ),
  ]);
  const cards = rows.map((row) => {
    const [branch] = presentBranches([row], access, locale, near, { phone: row.partner_phone, email: row.partner_email });
    return {
      ...branch,
      partner: { id: row.partner_id, name: pick(row.partner_name_en, row.partner_name_ar, locale), logo: pictures.get(row.partner_id)?.logo ?? null },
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

/** GET /branches: every open branch (optionally in a category, or matching a name), nearest first with lat / lng. */
export async function getBranches(
  memberId: string,
  locale: Locale,
  query: { categoryId?: string; search?: string; page: number; pageSize: number },
  near: Near,
) {
  const access = await accessView(memberId, locale);
  if (query.categoryId && !access.shown.get(query.categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const categoryIds = query.categoryId ? access.subtree(query.categoryId) : access.visible.map((c) => c.id);
  const all = await listOpenBranches(categoryIds, { search: query.search ? likePattern(query.search) : null });
  // Nearest first needs the distance of every branch, so the page is cut after ordering
  const ordered = near ? await branchCards(all, access, locale, near) : null;
  const pageOf = <T>(list: T[]) => list.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
  const items = ordered ? pageOf(ordered) : await branchCards(pageOf(all), access, locale, near);
  return { items, total: all.length, page: query.page, pageSize: query.pageSize, hasMore: query.page * query.pageSize < all.length };
}

/**
 * GET /branches/{id}: the place page of one branch (e.g. "&deli - Al Jazi Gardens"): the header,
 * the Call / Menu / Info buttons as ready-made objects, the offers available here and the description.
 */
export async function getBranch(memberId: string, id: string, locale: Locale, near: Near) {
  const access = await accessView(memberId, locale);
  const visible = access.visible.map((c) => c.id);
  const row = await findOpenBranch(id, visible);
  if (!row) throw branchNotFound();
  const [[card], pictureMap, { rows: offerRows }] = await Promise.all([
    branchCards([row], access, locale, near),
    picturesFor("partner", [row.partner_id]),
    listPartnerOffers(memberId, row.partner_id, null, row.id, visible, 0, 100),
  ]);
  const pictures = pictureMap.get(row.partner_id);
  const menu = pictures?.menu ?? null;
  return {
    ...card,
    /** The page title: "&deli - Al Jazi Gardens" (partner - branch) */
    title: `${card.partner.name} - ${card.name}`,
    /** The header picture (the partner's cover) and the round logo */
    image: pictures?.cover ?? null,
    logo: pictures?.logo ?? null,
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
    /** "Available Offers": the offers available at this branch now (each card shows this branch) */
    offers: await offerCards(offerRows, access, locale, near, row.id),
    /** "Description": about the place (the partner's); "" when not written yet */
    description: pick(row.partner_description_en, row.partner_description_ar, locale),
  };
}

/** GET /branches/{id}/offers: the offers available at this branch now (each card shows this branch). */
export async function getBranchOffers(memberId: string, id: string, locale: Locale, page: number, pageSize: number, near: Near) {
  const access = await accessView(memberId, locale);
  const visible = access.visible.map((c) => c.id);
  const row = await findOpenBranch(id, visible);
  if (!row) throw branchNotFound();
  const [[branch], { rows, total }] = await Promise.all([
    branchCards([row], access, locale, near),
    listPartnerOffers(memberId, row.partner_id, null, row.id, visible, (page - 1) * pageSize, pageSize),
  ]);
  return { branch, items: await offerCards(rows, access, locale, near, row.id), total, page, pageSize, hasMore: page * pageSize < total };
}
