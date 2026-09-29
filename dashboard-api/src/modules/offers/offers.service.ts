import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/modules/attachments/attachments.service";
import { listActiveCardTypes, listCategoryRows, type CategoryRow } from "@/modules/categories/categories.repository";
import { resolveTree } from "@/modules/categories/categories.service";
import { listBranches, listOfferBranches, setOfferBranches } from "@/modules/partners/branches.repository";
import { isUuid } from "@/utils/validation";
import {
  deactivateEndedOffers,
  findOffer,
  insertOffer,
  listOffers,
  offerCounts,
  partnerIsActive,
  serverToday,
  updateOffer,
  type OfferRow,
  type OfferValues,
} from "./offers.repository";
import type { CreateOfferBody, ListOffersQuery, UpdateOfferBody } from "./offers.validation";

// Offers: one partner, one category; the app lists an offer under its category and every category
// above it, to members whose plan opens that category. Never deleted: "delete" makes it inactive.
// Dates are the server's: an offer is live from valid_from to valid_to (both days included), and
// once its last day has passed it becomes inactive by itself (endOffers, run by the hourly job).

const notFound = () => new AppError("OFFER_NOT_FOUND", "Offer not found");
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const money = (v: string | null) => (v === null ? null : Number(v));

async function categoryTree() {
  const [rows, plans] = await Promise.all([listCategoryRows(), listActiveCardTypes()]);
  const { byId, shown } = resolveTree(rows, plans);
  const children = new Map<string, CategoryRow[]>();
  for (const row of rows) if (row.parent_id) children.set(row.parent_id, [...(children.get(row.parent_id) ?? []), row]);
  const subtree = (id: string): string[] => [id, ...(children.get(id) ?? []).flatMap((c) => subtree(c.id))];
  const pathOf = (row: CategoryRow, locale: Locale): string[] => {
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    return [...(parent ? pathOf(parent, locale) : []), pick(row.name_en, row.name_ar, locale)];
  };
  return { byId, shown, subtree, pathOf };
}

async function present(rows: OfferRow[], locale: Locale) {
  const ids = rows.map((r) => r.id);
  const [tree, pictures, chosen] = await Promise.all([categoryTree(), picturesFor("offer", ids), listOfferBranches(ids)]);
  return rows.map((row) => {
    const category = tree.byId.get(row.category_id);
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
      category: category
        ? { id: category.id, name: pick(category.name_en, category.name_ar, locale), path: tree.pathOf(category, locale), isShown: tree.shown.get(category.id)! }
        : null,
      originalPrice: original,
      offerPrice: price,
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
      /** Shown in the app now: active, in its dates, partner active and category shown */
      isLive: row.status === "active" && !row.expired && !row.upcoming && row.partner_active && Boolean(category && tree.shown.get(category.id)),
      /** Members who have it in My List */
      likes: row.likes,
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
    const tree = await categoryTree();
    categoryIds = tree.byId.has(filters.categoryId) ? tree.subtree(filters.categoryId) : [];
  }
  const [{ rows, total }, counts] = await Promise.all([listOffers(filters, categoryIds), offerCounts()]);
  return { items: await present(rows, locale), total, page: filters.page, pageSize: filters.pageSize, counts };
}

async function getOffer(id: string, locale: Locale) {
  const row = await findOffer(id);
  if (!row) throw notFound();
  return (await present([row], locale))[0];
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
    if (branch.status !== "active" && !currentIds.includes(id)) throw new AppError("BRANCH_INACTIVE", "A chosen branch is inactive");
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
  // A new partner / category must be usable; the current ones may stay even if turned off since
  if (!current || current.partner_id !== values.partnerId) {
    const active = await partnerIsActive(values.partnerId);
    if (active === null) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
    if (!active) throw new AppError("PARTNER_INACTIVE", "This partner is inactive. Activate it first.");
  }
  if (!current || current.category_id !== values.categoryId) {
    const tree = await categoryTree();
    if (!tree.byId.has(values.categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "Category not found");
    if (!tree.shown.get(values.categoryId)) throw new AppError("CATEGORY_INACTIVE", "This category (or one above it) is inactive");
  }
}

export async function addOffer(input: CreateOfferBody, userId: string, locale: Locale) {
  await check(input);
  await checkBranches(input, input.branchIds, []);
  const id = await insertOffer(input, userId);
  if (!input.allBranches) await setOfferBranches(id, [...new Set(input.branchIds)]);
  return getOffer(id, locale);
}

export async function editOffer(id: string, changes: UpdateOfferBody, userId: string, locale: Locale) {
  const current = isUuid(id) ? await findOffer(id) : null;
  if (!current) throw notFound();
  const values: OfferValues = {
    partnerId: changes.partnerId ?? current.partner_id,
    categoryId: changes.categoryId ?? current.category_id,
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
  await check(values, current);
  const currentIds = current.all_branches ? [] : (await listOfferBranches([id])).map((b) => b.branch_id);
  // Another partner: the old branches don't apply, so new ones must be chosen (or all branches)
  const branchIds = changes.branchIds ?? (values.partnerId === current.partner_id ? currentIds : []);
  await checkBranches(values, branchIds, values.partnerId === current.partner_id ? currentIds : []);
  await updateOffer(id, values, userId);
  await setOfferBranches(id, values.allBranches ? [] : [...new Set(branchIds)]);
  return getOffer(id, locale);
}
