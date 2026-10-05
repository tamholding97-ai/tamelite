import type { Locale } from "@/config/constants";
import { db, queryRows, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";

// An offer's price for each card type. The offer has one original price; each card type it's for gets
// its own discount, entered as a percent ("percent") or as the price to pay ("price"); the other value
// is worked out and both are kept. A card type not included: its members see the offer locked.
// offers.offer_price keeps the best (lowest) price, for lists, sorting and notifications.
// Rows are never deleted: a card type taken off the offer is switched off (is_active = false).

export type DiscountKind = "percent" | "price";

/** What the form sends: one entry per card type the offer is for. */
export interface CardPriceInput {
  cardType: string;
  discountKind: DiscountKind;
  discountPercent?: number | null;
  offerPrice?: number | null;
}

export interface CardPrice {
  cardType: string;
  discountKind: DiscountKind;
  discountPercent: number | null;
  offerPrice: number | null;
}

interface CardPriceRow {
  offer_id: string;
  card_type_key: string;
  discount_kind: DiscountKind;
  discount_percent: string | null;
  offer_price: string | null;
  name_en: string;
  name_ar: string;
  priority: number;
  card_active: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const money = (v: string | null) => (v === null ? null : Number(v));

/** The included card types of some offers, the highest card (priority 1) first. */
export function listCardPrices(offerIds: string[]) {
  if (offerIds.length === 0) return Promise.resolve([] as CardPriceRow[]);
  return queryRows<CardPriceRow>(
    `SELECT c.offer_id, c.card_type_key, c.discount_kind, c.discount_percent::text, c.offer_price::text,
            t.name_en, t.name_ar, t.priority, t.is_active AS card_active
     FROM offer_card_prices c JOIN card_types t ON t.key = c.card_type_key
     WHERE c.offer_id = ANY($1::uuid[]) AND c.is_active
     ORDER BY t.priority`,
    [offerIds],
  );
}

/** One offer's prices as the dashboard shows them (form and list). */
export function presentCardPrices(rows: CardPriceRow[], offerId: string, originalPrice: number | null, locale: Locale) {
  return rows
    .filter((r) => r.offer_id === offerId)
    .map((r) => {
      const price = money(r.offer_price);
      return {
        cardType: { key: r.card_type_key, name: locale === "ar" ? r.name_ar || r.name_en : r.name_en, isActive: r.card_active },
        /** How the admin entered it: "percent" (discountPercent) or "price" (offerPrice) */
        discountKind: r.discount_kind,
        discountPercent: money(r.discount_percent),
        /** What a member with this card pays */
        offerPrice: price,
        savings: originalPrice !== null && price !== null ? round2(originalPrice - price) : null,
      };
    });
}

/**
 * Works out each card type's price and percent from the form, against the original price. Without an
 * original price (an offer like "Buy 1 get 1") the card types are only included, with no prices.
 */
export async function resolveCardPrices(input: CardPriceInput[], originalPrice: number | null, currentKeys: string[] = []): Promise<CardPrice[]> {
  if (input.length === 0) throw new AppError("OFFER_CARD_TYPES_REQUIRED", "Choose at least one card type for this offer");
  const keys = input.map((c) => c.cardType);
  if (new Set(keys).size !== keys.length) throw new AppError("VALIDATION_ERROR", "Each card type once");
  const known = await queryRows<{ key: string; is_active: boolean }>(`SELECT key, is_active FROM card_types WHERE key = ANY($1)`, [keys]);
  for (const key of keys) {
    const card = known.find((k) => k.key === key);
    // A card type already on the offer may stay even if it was made inactive since
    if (!card || (!card.is_active && !currentKeys.includes(key))) throw new AppError("CARD_TYPE_NOT_FOUND", "A chosen card type doesn't exist or is inactive");
  }
  return input.map((c) => {
    if (originalPrice === null) return { cardType: c.cardType, discountKind: c.discountKind, discountPercent: null, offerPrice: null };
    if (c.discountKind === "percent") {
      if (c.discountPercent === null || c.discountPercent === undefined) throw new AppError("OFFER_CARD_PRICE_REQUIRED", "Give the discount % for each card type");
      return { cardType: c.cardType, discountKind: "percent", discountPercent: round2(c.discountPercent), offerPrice: round2(originalPrice * (1 - c.discountPercent / 100)) };
    }
    if (c.offerPrice === null || c.offerPrice === undefined) throw new AppError("OFFER_CARD_PRICE_REQUIRED", "Give the discounted price for each card type");
    if (c.offerPrice > originalPrice) throw new AppError("OFFER_PRICE_ABOVE_ORIGINAL", "A card type's price can't be more than the original price");
    const percent = originalPrice > 0 ? round2((1 - c.offerPrice / originalPrice) * 100) : 0;
    return { cardType: c.cardType, discountKind: "price", discountPercent: percent, offerPrice: round2(c.offerPrice) };
  });
}

/** Today's prices again against a new original price (each kept the way it was entered). */
export function repriceCardPrices(rows: CardPriceRow[], offerId: string, originalPrice: number | null): CardPriceInput[] {
  return rows
    .filter((r) => r.offer_id === offerId)
    .map((r) => ({
      cardType: r.card_type_key,
      discountKind: r.discount_kind,
      discountPercent: money(r.discount_percent),
      // A price above the new original price is capped at it
      offerPrice: originalPrice !== null && money(r.offer_price) !== null ? Math.min(money(r.offer_price)!, originalPrice) : money(r.offer_price),
    }));
}

/** Every active card type at one price (the older single-price form, and offers added without card prices). */
export async function allCardTypesAt(offerPrice: number | null): Promise<CardPriceInput[]> {
  const rows = await queryRows<{ key: string }>(`SELECT key FROM card_types WHERE is_active ORDER BY priority`);
  return rows.map((r) => ({ cardType: r.key, discountKind: "price", offerPrice }));
}

/** The lowest price among the card types (null without prices): offers.offer_price. */
export const bestPrice = (prices: CardPrice[]) => {
  const values = prices.map((p) => p.offerPrice).filter((v): v is number => v !== null);
  return values.length ? Math.min(...values) : null;
};

/** Saves the offer's card types: the given ones on (inserted or updated), every other one off (kept). */
export async function saveCardPrices(offerId: string, prices: CardPrice[], q: Queryable = db) {
  for (const p of prices) {
    await q.query(
      `INSERT INTO offer_card_prices (offer_id, card_type_key, discount_kind, discount_percent, offer_price, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (offer_id, card_type_key) DO UPDATE
         SET discount_kind = EXCLUDED.discount_kind, discount_percent = EXCLUDED.discount_percent, offer_price = EXCLUDED.offer_price, is_active = true`,
      [offerId, p.cardType, p.discountKind, p.discountPercent, p.offerPrice],
    );
  }
  await q.query(`UPDATE offer_card_prices SET is_active = false WHERE offer_id = $1 AND is_active AND NOT (card_type_key = ANY($2))`, [
    offerId,
    prices.map((p) => p.cardType),
  ]);
}
