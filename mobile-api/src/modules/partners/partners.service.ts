import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/lib/media";
import { accessView, categoryRef } from "@/modules/categories/categories.service";
import { listPartnerOffers } from "@/modules/offers/offers.repository";
import { offerCards, presentBranches, type Near } from "@/modules/offers/offers.service";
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
    /** Every open branch, nearest first when the app sent lat / lng */
    branches: card.branches,
    /** Its offers available now (offer cards, as in every list) */
    offers: await offerCards(offerRows, access, locale, near),
  };
}
