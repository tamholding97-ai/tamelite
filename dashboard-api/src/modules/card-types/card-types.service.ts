import type { Locale } from "@/config/constants";
import { isUniqueViolation, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { isUuid } from "@/utils/validation";
import {
  clearOtherPopular,
  findBenefit,
  findOfferablePeriods,
  findCardTypeById,
  findCardTypeByKey,
  insertBenefit,
  insertCardType,
  listBenefits,
  listCardTypes,
  listPrices,
  replacePrices,
  updateBenefit,
  updateCardType,
  reorderPriorities,
  setPriority,
} from "./card-types.repository";
import type { Benefit, BenefitRow, CardType, CardTypeRow, PlanPrice, PriceRow, SubscriptionPlan } from "./card-types.types";
import type { CreateBenefitBody, CreateCardTypeBody, UpdateBenefitBody, UpdateCardTypeBody } from "./card-types.validation";
import { picturesFor } from "@/modules/attachments/attachments.service";

const notFound = () => new AppError("CARD_TYPE_NOT_FOUND", "Card type not found");
const benefitNotFound = () => new AppError("BENEFIT_NOT_FOUND", "Benefit not found");

/** Price after the discount, to the fils (2 decimals). */
export const discounted = (price: number, percent: number) => Math.round(price * (100 - percent)) / 100;

function presentPrice(row: PriceRow, locale: Locale): PlanPrice {
  const price = Number(row.price);
  const discountPercent = Number(row.discount_percent);
  return {
    periodKey: row.period_key,
    periodName: localized(row as unknown as Record<string, unknown>, "period_name", locale),
    months: row.months,
    price,
    discountPercent,
    finalPrice: discounted(price, discountPercent),
  };
}

export function presentCardType(row: CardTypeRow, locale: Locale, prices: PriceRow[] = []): CardType {
  const r = row as unknown as Record<string, unknown>;
  const offer = row.is_free ? [] : prices.filter((p) => p.card_type_key === row.key).map((p) => presentPrice(p, locale));
  return {
    id: row.id,
    key: row.key,
    name: localized(r, "name", locale),
    tagline: localized(r, "tagline", locale),
    description: localized(r, "description", locale),
    nameEn: row.name_en,
    nameAr: row.name_ar,
    taglineEn: row.tagline_en,
    taglineAr: row.tagline_ar,
    descriptionEn: row.description_en,
    descriptionAr: row.description_ar,
    isFree: row.is_free,
    prices: offer,
    fromPrice: offer.length ? Math.min(...offer.map((p) => p.finalPrice)) : 0,
    icon: row.icon,
    cardColor: row.card_color,
    isPopular: row.is_popular,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    priority: row.priority,
    memberCount: row.member_count,
    requestCount: row.request_count,
  };
}

export function presentBenefit(row: BenefitRow, locale: Locale): Benefit {
  const r = row as unknown as Record<string, unknown>;
  return {
    id: row.id,
    icon: row.icon,
    title: localized(r, "title", locale),
    detail: localized(r, "detail", locale),
    titleEn: row.title_en,
    titleAr: row.title_ar,
    detailEn: row.detail_en,
    detailAr: row.detail_ar,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  };
}

/** "Gold Plus" -> "gold-plus" */
function keyFromName(name: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || `type-${Date.now().toString(36)}`;
}

/** Adds each card type's default card artwork (front and back pictures; null until uploaded). */
async function withArtwork<T extends { id: string }>(types: T[]) {
  const pictures = await picturesFor(
    "card_type",
    types.map((t) => t.id),
  );
  return types.map((t) => ({
    ...t,
    frontImage: pictures.get(t.id)?.card_front ?? null,
    backImage: pictures.get(t.id)?.card_back ?? null,
    /** The fixed details as a transparent picture per side (Card Design), drawn over the background */
    frontOverlay: pictures.get(t.id)?.card_front_overlay ?? null,
    backOverlay: pictures.get(t.id)?.card_back_overlay ?? null,
  }));
}

export async function getCardTypes(locale: Locale, includeInactive: boolean) {
  const rows = await listCardTypes({ includeInactive });
  const prices = await listPrices(rows.map((r) => r.key));
  return withArtwork(rows.map((row) => presentCardType(row, locale, prices)));
}

async function cardTypeById(id: string, locale: Locale) {
  const row = (await findCardTypeById(id))!;
  return (await withArtwork([presentCardType(row, locale, await listPrices([row.key]))]))[0];
}

/** A paid card needs at least one offered period, each an existing active period. */
async function checkOffer(isFree: boolean, prices: { periodKey: string }[]) {
  if (isFree) return;
  if (prices.length === 0) throw new AppError("PRICE_REQUIRED", "Add a price for at least one period, or make the card free");
  const found = await findOfferablePeriods(prices.map((p) => p.periodKey));
  if (found.length !== prices.length) throw new AppError("PERIOD_NOT_FOUND", "One of the periods doesn't exist or is inactive");
}

/**
 * Subscription Plans: the active paid card types (the memberships members can buy; the Free card
 * isn't a plan) with their full details, live member counts and benefits. Managers also see
 * inactive benefits (to turn them back on).
 */
export async function getSubscriptionPlans(locale: Locale, manager: boolean): Promise<SubscriptionPlan[]> {
  const rows = (await listCardTypes({ includeInactive: false })).filter((row) => !row.is_free);
  const keys = rows.map((r) => r.key);
  const [benefits, prices, templates] = await Promise.all([
    listBenefits(keys, manager),
    listPrices(keys),
    queryRows<{ card_type_key: string; version: number; layout: unknown }>(
      `SELECT card_type_key, version, layout FROM card_templates WHERE card_type_key = ANY($1)`,
      [keys],
    ),
  ]);
  const template = new Map(templates.map((t) => [t.card_type_key, { version: t.version, layout: t.layout }]));
  // The card preview: the artwork uploaded in Card Types with the details placed as in Card Design
  return withArtwork(
    rows.map((row) => ({
      ...presentCardType(row, locale, prices),
      activeCards: row.active_count,
      expiredCards: row.expired_count,
      benefits: benefits.filter((b) => b.card_type_key === row.key).map((b) => presentBenefit(b, locale)),
      cardTemplate: template.get(row.key) ?? null,
    })),
  );
}

/** The active card type with this key, for new card requests. */
export async function requireActiveCardType(key: string) {
  const row = await findCardTypeByKey(key);
  if (!row || !row.is_active) throw new AppError("CARD_TYPE_NOT_FOUND", "Card type not found or inactive");
  return row;
}

export async function addCardType(input: CreateCardTypeBody, userId: string, locale: Locale) {
  const key = input.key ?? keyFromName(input.nameEn);
  await checkOffer(input.isFree, input.prices);
  try {
    const id = await withTransaction(async (tx) => {
      const { priority, ...fields } = input;
      // A new card type goes to the bottom (the lowest) unless a priority is given (the ones from there down move down by one)
      const newId = await insertCardType({ ...fields, key, price: input.isFree ? 0 : (input.prices[0]?.price ?? 0) }, tx);
      if (priority !== undefined) await setPriority(newId, priority, tx);
      await replacePrices(key, input.isFree ? [] : input.prices, userId, tx);
      return newId;
    });
    if (input.isPopular) await clearOtherPopular(id);
    return cardTypeById(id, locale);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("CARD_TYPE_ALREADY_EXISTS", "A card type with this key already exists");
    throw error;
  }
}

export async function editCardType(id: string, changes: UpdateCardTypeBody, userId: string, locale: Locale) {
  const current = isUuid(id) ? await findCardTypeById(id) : null;
  if (!current) throw notFound();
  const isFree = changes.isFree ?? current.is_free;
  if (changes.isFree !== undefined || changes.prices !== undefined) {
    const prices = isFree ? [] : (changes.prices ?? (await listPrices([current.key])).map((p) => ({ periodKey: p.period_key })));
    await checkOffer(isFree, prices);
  }
  await withTransaction(async (tx) => {
    const { prices, priority, ...fields } = changes;
    await updateCardType(id, fields, tx);
    if (priority !== undefined && priority !== current.priority) await setPriority(id, priority, tx);
    if (isFree && !current.is_free) await replacePrices(current.key, [], userId, tx);
    else if (prices !== undefined && !isFree) await replacePrices(current.key, prices, userId, tx);
  });
  if (changes.isPopular) await clearOtherPopular(id);
  return cardTypeById(id, locale);
}

/**
 * Drag and drop / up and down in the Card Types list: `ids` = every active card type, top first. They
 * become priority 1, 2, 3... (1 = the highest); the inactive ones follow. Returns the list in its new order.
 */
export async function reorderCardTypes(ids: string[], locale: Locale) {
  const active = (await listCardTypes({ includeInactive: false })).map((r) => r.id);
  if (ids.length !== active.length || new Set(ids).size !== ids.length || !ids.every((id) => active.includes(id))) {
    throw new AppError("CARD_TYPES_ORDER_INVALID", "Send every active card type once, in the new order");
  }
  await withTransaction((tx) => reorderPriorities(ids, tx));
  return getCardTypes(locale, true);
}

/**
 * "Delete" a card type: it's made inactive, never removed (members, card requests and history
 * point at it). It can't be chosen for new cards; members who hold it keep it.
 */
export async function deactivateCardType(id: string, locale: Locale) {
  if (!isUuid(id) || !(await findCardTypeById(id))) throw notFound();
  await updateCardType(id, { isActive: false, isPopular: false });
  return cardTypeById(id, locale);
}

// ---------------------------------------------------------------- benefits

export async function addBenefit(cardTypeId: string, input: CreateBenefitBody, userId: string, locale: Locale) {
  const type = isUuid(cardTypeId) ? await findCardTypeById(cardTypeId) : null;
  if (!type) throw notFound();
  const id = await insertBenefit(type.key, input, userId);
  return presentBenefit((await findBenefit(id))!, locale);
}

/** Edit a benefit, or turn it off / on (isActive). Benefits are never deleted. */
export async function editBenefit(id: string, changes: UpdateBenefitBody, userId: string, locale: Locale) {
  if (!isUuid(id) || !(await findBenefit(id))) throw benefitNotFound();
  await updateBenefit(id, changes, userId);
  return presentBenefit((await findBenefit(id))!, locale);
}
