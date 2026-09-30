import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/lib/media";
import { accessView, categoryRef } from "@/modules/categories/categories.service";
import { listPartnerOffers } from "@/modules/offers/offers.repository";
import { offerCards, presentBranches, type Near } from "@/modules/offers/offers.service";
import { branchCards } from "@/modules/branches/branches.service";
import { listOpenBranches } from "@/modules/branches/branches.repository";
import { findActivePartner, listActivePartners, liveOfferCountsByPartner, openBranches, type PartnerRow } from "./partners.repository";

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
  const [pictures, branchRows, counts] = await Promise.all([picturesFor("partner", ids), openBranches(ids), liveOfferCountsByPartner(ids, visible)]);
  const shownBranches = branchRows.filter((b) => b.category_id !== null && access.shown.get(b.category_id));
  return rows.map((row) => {
    const branches = presentBranches(
      shownBranches.filter((b) => b.partner_id === row.id),
      access,
      locale,
      near,
      { phone: row.phone, email: row.email },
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
      /** The member's plan doesn't include its category: show a lock and `availableOn` */
      isLocked: row.category_id ? access.isLocked(row.category_id) : true,
      availableOn: row.category_id ? access.availableOn(row.category_id) : [],
      phone: row.phone,
      email: row.email,
      /** Offers available now */
      offerCount: counts.find((c) => c.partner_id === row.id)?.n ?? 0,
      branchCount: branches.length,
      /** The nearest branch when the app sent lat / lng, else the first; null if none */
      branch: branches[0] ?? null,
      branches,
    };
  });
}

/**
 * GET /partners: active partners, a page at a time. `categoryId`: in that category or one under it.
 * With lat / lng the nearest come first (by their nearest branch), else by name.
 */
export async function getPartners(
  memberId: string,
  locale: Locale,
  query: { categoryId?: string; search?: string; page: number; pageSize: number },
  near: Near,
) {
  const access = await accessView(memberId, locale);
  if (query.categoryId && !access.shown.get(query.categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const categoryIds = query.categoryId ? access.subtree(query.categoryId) : access.visible.map((c) => c.id);
  const all = await listActivePartners(categoryIds, query.search ? likePattern(query.search) : null);
  let ordered = all;
  if (near) {
    // Nearest branch of each partner decides the order
    const cards = await present(all, access, locale, near);
    const distance = new Map(cards.map((c) => [c.id, c.branch?.distanceKm ?? Infinity]));
    ordered = [...all].sort((a, b) => distance.get(a.id)! - distance.get(b.id)!);
  }
  const pageRows = ordered.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
  const items = (await present(pageRows, access, locale, near)).map(({ branches: _all, ...card }) => card);
  return { items, total: all.length, page: query.page, pageSize: query.pageSize, hasMore: query.page * query.pageSize < all.length };
}

/** GET /partners/{id}: one partner with every open branch and its offers available now. */
export async function getPartner(memberId: string, id: string, locale: Locale, near: Near) {
  const access = await accessView(memberId, locale);
  const visible = access.visible.map((c) => c.id);
  const row = await findActivePartner(id, visible);
  if (!row) throw notFound();
  const [card] = await present([row], access, locale, near);
  const { rows: offerRows } = await listPartnerOffers(memberId, row.id, null, null, visible, 0, 100);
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
) {
  const access = await accessView(memberId, locale);
  const row = shownCategory(access, categoryId)!;
  const list = await getPartners(memberId, locale, { ...query, categoryId }, near);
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
export async function getPartnerBranches(memberId: string, id: string, locale: Locale, categoryId: string | undefined, near: Near) {
  const access = await accessView(memberId, locale);
  const category = shownCategory(access, categoryId);
  const { partner } = await partnerFor(access, id, locale);
  const rows = await listOpenBranches(category ? access.subtree(category.id) : access.visible.map((c) => c.id), { partnerId: id });
  return { partner, items: await branchCards(rows, access, locale, near) };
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
) {
  const access = await accessView(memberId, locale);
  const category = shownCategory(access, query.categoryId);
  const { partner } = await partnerFor(access, id, locale);
  const categoryIds = category ? access.subtree(category.id) : access.visible.map((c) => c.id);
  if (query.branchId && !(await listOpenBranches(categoryIds, { partnerId: id })).some((b) => b.id === query.branchId)) {
    throw new AppError("BRANCH_NOT_FOUND", "This branch isn't available anymore");
  }
  const branchId = query.branchId ?? null;
  const { rows, total } = await listPartnerOffers(memberId, id, null, branchId, categoryIds, (query.page - 1) * query.pageSize, query.pageSize);
  return {
    partner,
    items: await offerCards(rows, access, locale, near, branchId),
    total,
    page: query.page,
    pageSize: query.pageSize,
    hasMore: query.page * query.pageSize < total,
  };
}
