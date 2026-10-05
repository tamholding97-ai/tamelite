import type { Locale } from "@/config/constants";
import { queryRows } from "@/lib/db";

// Each offer's price per card type (set in the dashboard's offer form): the member sees the price for
// their own card; an offer that doesn't include their card is locked, with the cards that have it.
// An offer without any card type rows (older data) is open to every card at its one price.

export interface OfferCardPriceRow {
  offer_id: string;
  card_type_key: string;
  name_en: string;
  name_ar: string;
  discount_percent: string | null;
  offer_price: string | null;
}

export function listOfferCardPrices(offerIds: string[]) {
  if (offerIds.length === 0) return Promise.resolve([] as OfferCardPriceRow[]);
  return queryRows<OfferCardPriceRow>(
    `SELECT c.offer_id, c.card_type_key, t.name_en, t.name_ar, c.discount_percent::text, c.offer_price::text
     FROM offer_card_prices c JOIN card_types t ON t.key = c.card_type_key
     WHERE c.offer_id = ANY($1::uuid[]) AND c.is_active AND t.is_active
     ORDER BY t.priority`,
    [offerIds],
  );
}

const money = (v: string | null) => (v === null ? null : Number(v));

/**
 * One offer for one member: the price for their card (else the best one, to show what it could be),
 * whether their card is included, and every included card with its price (highest card first).
 */
export function priceForMember(rows: OfferCardPriceRow[], offerId: string, plan: string | null, fallbackPrice: number | null, locale: Locale) {
  const own = rows.filter((r) => r.offer_id === offerId);
  const cards = own.map((r) => ({
    cardType: r.card_type_key,
    cardTypeName: locale === "ar" ? r.name_ar || r.name_en : r.name_en,
    offerPrice: money(r.offer_price),
    discountPercent: money(r.discount_percent),
    /** The member's own card */
    isYours: r.card_type_key === plan,
  }));
  if (cards.length === 0) return { included: true, offerPrice: fallbackPrice, discountPercent: null as number | null, cards, keys: null as string[] | null };
  const mine = cards.find((c) => c.isYours);
  const best = cards.reduce<(typeof cards)[number] | null>((b, c) => (c.offerPrice !== null && (b === null || b.offerPrice === null || c.offerPrice < b.offerPrice) ? c : b), null) ?? cards[0];
  const shown = mine ?? best;
  return { included: Boolean(mine), offerPrice: shown.offerPrice, discountPercent: shown.discountPercent, cards, keys: cards.map((c) => c.cardType) };
}
