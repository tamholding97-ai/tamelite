import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/modules/attachments/attachments.service";
import { categoryLookup } from "@/modules/categories/categories.service";
import { listBranches, listOfferBranches, setOfferBranches } from "@/modules/partners/branches.repository";
import { syncLiveStatus } from "@/modules/partners/partners.repository";
import { isUuid } from "@/utils/validation";
import {
  deactivateEndedOffers,
  findOffer,
  findPartnerState,
  insertOffer,
  listOfferPlaces,
  listOffers,
  offerUsage,
  offerCounts,
  serverToday,
  updateOffer,
  type OfferRow,
  type OfferValues,
} from "./offers.repository";
import type { CreateOfferBody, ListOffersQuery, UpdateOfferBody } from "./offers.validation";
import { allCardTypesAt, bestPrice, listCardPrices, presentCardPrices, repriceCardPrices, resolveCardPrices, saveCardPrices, type CardPriceInput } from "./offers.card-prices";

// Offers: one partner; valid at all its branches or the chosen ones. An offer is in the categories of
// those branches (each branch has the partner's category or a sub-category of it; the partner's when
// it has no branches), and the app lists it there and in every category above. Never deleted: "delete" makes it inactive.
// Dates are the server's: an offer is live from valid_from to valid_to (both days included), and
// once its last day has passed it becomes inactive by itself (endOffers, run by the hourly job).

const notFound = () => new AppError("OFFER_NOT_FOUND", "Offer not found");
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const money = (v: string | null) => (v === null ? null : Number(v));

async function present(rows: OfferRow[], locale: Locale) {
  const ids = rows.map((r) => r.id);
  const [categories, pictures, chosen, places, cardPrices] = await Promise.all([
    categoryLookup(locale),
    picturesFor("offer", ids),
    listOfferBranches(ids),
    listOfferPlaces(ids),
    listCardPrices(ids),
  ]);
  return rows.map((row) => {
    const own = places.filter((p) => p.offer_id === row.id);
    const offerCategories = [...new Set(own.map((p) => p.category_id).filter((id): id is string => Boolean(id)))]
      .map((id) => categories.present(id)!)
      .filter(Boolean);
    // Shown in the app where an open branch (or the partner) is in a shown category
    const shownSomewhere = own.some((p) => p.is_open && p.category_id && categories.shown.get(p.category_id));
    const original = money(row.original_price);
    const price = money(row.offer_price);
    const pics = pictures.get(row.id)!;
    return {
      id: row.id,
      title: pick(row.title_en, row.title_ar, locale),
      titleEn: row.title_en,
      titleAr: row.title_ar,
      descriptionEn: row.description_en,
      descriptionAr: row.description_ar,
      termsEn: row.terms_en,
      termsAr: row.terms_ar,
      partner: { id: row.partner_id, name: pick(row.partner_name_en, row.partner_name_ar, locale), isActive: row.partner_active },
      /** The categories it's in (from its branches, or the partner): [{ id, name, path, isShown }] */
      categories: offerCategories,
      originalPrice: original,
      /** The best (lowest) price among its card types */
      offerPrice: price,
      /** The card types it's for, the highest first: [{ cardType: { key, name, isActive }, discountKind, discountPercent, offerPrice, savings }] */
      cardPrices: presentCardPrices(cardPrices, row.id, original, locale),
      /** original − offer price ("Save QR 139") */
      savings: original !== null && price !== null ? Math.round((original - price) * 100) / 100 : null,
      currency: row.currency,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      /** Valid at every branch of the partner, or only at `branches` */
      allBranches: row.all_branches,
      branches: row.all_branches
        ? []
        : chosen.filter((b) => b.offer_id === row.id).map((b) => ({ id: b.branch_id, name: pick(b.name_en, b.name_ar, locale), isActive: b.status === "active" })),
      isActive: row.status === "active",
      isExpired: row.expired,
      isUpcoming: row.upcoming,
      /** Shown in the app now: active, in its dates, partner active, and an open branch in a shown category */
      isLive: row.status === "active" && !row.expired && !row.upcoming && row.partner_active && shownSomewhere,
      /** Members who have it in My List */
      likes: row.likes,
      /** Times members opened it in the app, and times it was used: their ratio is how well it converts */
      views: row.views,
      redemptions: row.redemptions,
      cover: pics.cover,
      gallery: pics.gallery,
      createdAt: row.created_at.toISOString(),
    };
  });
}

/** Offers whose end date has passed become inactive. Returns how many. */
export async function endOffers() {
  return (await deactivateEndedOffers()).length;
}

export async function getOffers(filters: ListOffersQuery, locale: Locale) {
  // The tabs are right even between two runs of the job
  await deactivateEndedOffers();
  let categoryIds: string[] | null = null;
  if (filters.categoryId) {
    const categories = await categoryLookup(locale);
    categoryIds = categories.byId.has(filters.categoryId) ? categories.subtree(filters.categoryId) : [];
  }
  const [{ rows, total }, counts] = await Promise.all([listOffers(filters, categoryIds), offerCounts()]);
  return { items: await present(rows, locale), total, page: filters.page, pageSize: filters.pageSize, counts };
}

async function getOffer(id: string, locale: Locale) {
  const row = await findOffer(id);
  if (!row) throw notFound();
  return (await present([row], locale))[0];
}

/** One offer for its page: everything in the list, plus how much it has been used. */
export async function offerDetail(id: string, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await deactivateEndedOffers();
  const [offer, usage] = await Promise.all([getOffer(id, locale), offerUsage(id)]);
  return { ...offer, usage };
}

/**
 * The branches of an offer limited to some: at least one, all the partner's, and any newly added
 * one active (a branch that was chosen before may stay even if it has closed since).
 */
async function checkBranches(values: OfferValues, branchIds: string[], currentIds: string[]) {
  if (values.allBranches) return;
  if (branchIds.length === 0) throw new AppError("OFFER_BRANCHES_REQUIRED", "Choose at least one branch, or all branches");
  const branches = await listBranches([values.partnerId]);
  for (const id of new Set(branchIds)) {
    const branch = branches.find((b) => b.id === id);
    if (!branch) throw new AppError("BRANCH_NOT_FOUND", "A chosen branch isn't one of this partner's");
    // A branch waiting for its first offer can be chosen (the offer makes it active); one an admin closed can't
    if (branch.status !== "active" && branch.inactive_reason !== "no_offers" && !currentIds.includes(id)) {
      throw new AppError("BRANCH_INACTIVE", "A chosen branch is inactive");
    }
  }
}

/** The rules a whole offer must meet (checked on add and on every edit). */
async function check(values: OfferValues, current?: OfferRow) {
  if ((values.originalPrice === null) !== (values.offerPrice === null)) {
    throw new AppError("OFFER_PRICES_BOTH", "Give both prices, or neither");
  }
  if (values.originalPrice !== null && values.offerPrice !== null) {
    if (values.originalPrice <= 0) throw new AppError("OFFER_PRICE_INVALID", "The original price must be more than 0");
    if (values.offerPrice > values.originalPrice) throw new AppError("OFFER_PRICE_ABOVE_ORIGINAL", "The offer price can't be more than the original price");
  }
  if (values.validFrom && values.validTo && values.validTo < values.validFrom) {
    throw new AppError("OFFER_DATES_INVALID", "The end date can't be before the start date");
  }
  // An offer that has ended can't be active: it would be turned off again straight away
  if (values.isActive && values.validTo && values.validTo < (await serverToday())) {
    throw new AppError("OFFER_ENDED", "This offer's end date has passed. Change the end date to make it active.");
  }
  // A new partner must be usable (active, with a category); the current one may stay even if turned off since
  if (!current || current.partner_id !== values.partnerId) {
    const partner = await findPartnerState(values.partnerId);
    if (!partner) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
    // Inactive only because it has no active branch yet is fine: its offers are what make its branches (and it) active
    if (!partner.active && partner.inactive_reason !== "no_branches") throw new AppError("PARTNER_INACTIVE", "This partner is inactive. Activate it first.");
    if (!partner.category_id) throw new AppError("PARTNER_NO_CATEGORY", "Set the partner's category first");
  }
}

/** The older single price: both prices or neither. */
function checkSinglePrice(originalPrice: number | null, offerPrice: number | null) {
  if ((originalPrice === null) !== (offerPrice === null)) throw new AppError("OFFER_PRICES_BOTH", "Give both prices, or neither");
}

export async function addOffer(input: CreateOfferBody, userId: string, locale: Locale) {
  // Its card types: as given, else every active card type at the one offer price
  if (!input.cardPrices) checkSinglePrice(input.originalPrice, input.offerPrice);
  const prices = await resolveCardPrices(input.cardPrices ?? (await allCardTypesAt(input.offerPrice)), input.originalPrice);
  const values = { ...input, offerPrice: bestPrice(prices) };
  await check(values);
  await checkBranches(values, input.branchIds, []);
  const id = await insertOffer(values, userId);
  await saveCardPrices(id, prices);
  if (!input.allBranches) await setOfferBranches(id, [...new Set(input.branchIds)]);
  // Its branches (and partner) may become active with it
  await syncLiveStatus(input.partnerId);
  return getOffer(id, locale);
}

export async function editOffer(id: string, changes: UpdateOfferBody, userId: string, locale: Locale) {
  const current = isUuid(id) ? await findOffer(id) : null;
  if (!current) throw notFound();
  const values: OfferValues = {
    partnerId: changes.partnerId ?? current.partner_id,
    titleEn: changes.titleEn ?? current.title_en,
    titleAr: changes.titleAr ?? current.title_ar,
    descriptionEn: changes.descriptionEn ?? current.description_en,
    descriptionAr: changes.descriptionAr ?? current.description_ar,
    termsEn: changes.termsEn ?? current.terms_en,
    termsAr: changes.termsAr ?? current.terms_ar,
    originalPrice: changes.originalPrice !== undefined ? changes.originalPrice : money(current.original_price),
    offerPrice: changes.offerPrice !== undefined ? changes.offerPrice : money(current.offer_price),
    currency: changes.currency ?? current.currency,
    validFrom: changes.validFrom !== undefined ? changes.validFrom : current.valid_from,
    validTo: changes.validTo !== undefined ? changes.validTo : current.valid_to,
    isActive: changes.isActive ?? current.status === "active",
    allBranches: changes.allBranches ?? current.all_branches,
  };
  // Its card types: as given; or (the older form) all of them at a new single price; or the same ones
  // as now, priced again against the original price
  const existing = await listCardPrices([id]);
  const existingKeys = existing.map((r) => r.card_type_key);
  let cardInput: CardPriceInput[];
  if (changes.cardPrices) cardInput = changes.cardPrices;
  else {
    checkSinglePrice(values.originalPrice, values.offerPrice);
    if (changes.offerPrice !== undefined) {
      cardInput = existingKeys.length ? existingKeys.map((key) => ({ cardType: key, discountKind: "price", offerPrice: changes.offerPrice })) : await allCardTypesAt(changes.offerPrice);
    } else {
      cardInput = existing.length ? repriceCardPrices(existing, id, values.originalPrice) : await allCardTypesAt(values.offerPrice);
    }
  }
  const prices = await resolveCardPrices(cardInput, values.originalPrice, existingKeys);
  values.offerPrice = bestPrice(prices);
  await check(values, current);
  const currentIds = current.all_branches ? [] : (await listOfferBranches([id])).map((b) => b.branch_id);
  // Another partner: the old branches don't apply, so new ones must be chosen (or all branches)
  const branchIds = changes.branchIds ?? (values.partnerId === current.partner_id ? currentIds : []);
  await checkBranches(values, branchIds, values.partnerId === current.partner_id ? currentIds : []);
  await updateOffer(id, values, userId);
  await saveCardPrices(id, prices);
  await setOfferBranches(id, values.allBranches ? [] : [...new Set(branchIds)]);
  // Branches follow their offers: on with one, off with none left (the old partner too, if it moved)
  await syncLiveStatus(values.partnerId);
  if (current.partner_id !== values.partnerId) await syncLiveStatus(current.partner_id);
  return getOffer(id, locale);
}
