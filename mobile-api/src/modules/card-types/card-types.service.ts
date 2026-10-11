import type { Locale } from "@/config/constants";
import { queryRows } from "@/lib/db";
import { loadTree } from "@/modules/categories/categories.service";
import { pictureUrl } from "@/lib/flat";
import { picturesFor } from "@/lib/media";
import { localized } from "@/lib/locale";

interface CardTypeRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  tagline_en: string;
  tagline_ar: string;
  description_en: string;
  description_ar: string;
  is_free: boolean;
  icon: string;
  card_color: string;
  is_popular: boolean;
  priority: number;
}

interface PriceRow {
  card_type_key: string;
  period_key: string;
  name_en: string;
  name_ar: string;
  months: number | null;
  price: number;
  discount_percent: number;
}

interface BenefitRow {
  card_type_key: string;
  icon: string;
  title_en: string;
  title_ar: string;
  detail_en: string;
  detail_ar: string;
}

/** Price after the discount, to the fils (2 decimals). */
const discounted = (price: number, percent: number) => Math.round(price * (100 - percent)) / 100;

/**
 * The card types a member can choose, in the request's language, with what each plan includes.
 * Free cards have no period (nothing to choose; they never expire); paid ones list the periods
 * they're offered for, each with its actual price, discount and price to pay.
 */
export async function listCardTypes(locale: Locale, { paidOnly = false } = {}) {
  const rows = await queryRows<CardTypeRow>(
    `SELECT id, key, name_en, name_ar, tagline_en, tagline_ar, description_en, description_ar, is_free,
            icon, card_color, is_popular, priority
     FROM card_types WHERE is_active ${paidOnly ? "AND NOT is_free" : ""} ORDER BY sort_order, name_en`,
  );
  const keys = rows.map((r) => r.key);
  const prices = await queryRows<PriceRow>(
    `SELECT cp.card_type_key, cp.period_key, p.name_en, p.name_ar, p.months,
            cp.price::float AS price, cp.discount_percent::float AS discount_percent
     FROM card_type_prices cp JOIN periods p ON p.key = cp.period_key
     WHERE cp.card_type_key = ANY($1) AND cp.is_active AND p.is_active
     ORDER BY p.sort_order, p.months NULLS LAST`,
    [keys],
  );
  const benefits = await queryRows<BenefitRow>(
    `SELECT card_type_key, icon, title_en, title_ar, detail_en, detail_ar FROM card_type_benefits
     WHERE is_active AND card_type_key = ANY($1) ORDER BY sort_order, created_at`,
    [keys],
  );
  return rows.map((row) => {
    const r = row as unknown as Record<string, unknown>;
    const periods = row.is_free
      ? []
      : prices
          .filter((p) => p.card_type_key === row.key)
          .map((p) => ({
            key: p.period_key,
            label: localized(p as unknown as Record<string, unknown>, "name", locale),
            months: p.months,
            price: p.price,
            discountPercent: p.discount_percent,
            finalPrice: discounted(p.price, p.discount_percent),
          }));
    return {
      id: row.id,
      key: row.key,
      name: localized(r, "name", locale),
      tagline: localized(r, "tagline", locale),
      description: localized(r, "description", locale),
      icon: row.icon,
      color: row.card_color,
      isPopular: row.is_popular,
      isFree: row.is_free,
      priority: row.priority,
      /** The lowest price to pay across its periods ("from … QAR"); 0 when free */
      fromPrice: periods.length ? Math.min(...periods.map((p) => p.finalPrice)) : 0,
      periods,
      benefits: benefits
        .filter((b) => b.card_type_key === row.key)
        .map((b) => {
          const x = b as unknown as Record<string, unknown>;
          return { icon: b.icon, title: localized(x, "title", locale), detail: localized(x, "detail", locale) };
        }),
    };
  });
}

/**
 * Subscription plans: every card type a member can have (the Free card too, `isFree: true`), in the
 * request's language, with everything the "choose / compare memberships" screens show: prices per
 * period, its benefits, the main categories it opens, and how long an offer stays blocked after use.
 */
export async function listSubscriptionPlans(locale: Locale) {
  const cards = await listCardTypes(locale);
  const [tree, rules, art] = await Promise.all([
    loadTree(),
    queryRows<{ card_type_key: string; block_amount: number; block_unit: string }>(`SELECT card_type_key, block_amount, block_unit FROM redemption_rules`),
    picturesFor(
      "card_type",
      cards.map((c) => c.id),
    ),
  ]);
  const mains = tree.rows.filter((r) => !r.parent_id && tree.shown.get(r.id));
  const rule = new Map(rules.map((r) => [r.card_type_key, r]));
  return cards.map((card) => {
    const block = rule.get(card.key);
    const amount = block?.block_amount ?? 1;
    const unit = block?.block_unit ?? "month";
    return {
      key: card.key,
      name: card.name,
      tagline: card.tagline,
      description: card.description,
      icon: card.icon,
      cardColor: card.color,
      isPopular: card.isPopular,
      /** Which card is higher (1 = the highest): the app offers upgrades only to a card with a smaller number */
      priority: card.priority,
      /** The Free card: nothing to pay, no period */
      isFree: card.isFree,
      /** The card's default artwork, front and back (null until the admin uploads it) */
      frontImageUrl: pictureUrl(art.get(card.id)?.card_front ?? null),
      backImageUrl: pictureUrl(art.get(card.id)?.card_back ?? null),
      /** The card's fixed details as a transparent picture per side, drawn over the artwork (null: none) */
      frontOverlayUrl: pictureUrl(art.get(card.id)?.card_front_overlay ?? null),
      backOverlayUrl: pictureUrl(art.get(card.id)?.card_back_overlay ?? null),
      fromPrice: card.fromPrice,
      prices: card.periods.map((p) => ({
        periodKey: p.key,
        periodName: p.label,
        months: p.months,
        price: p.price,
        discountPercent: p.discountPercent,
        finalPrice: p.finalPrice,
      })),
      /** What the card includes: [{ icon, title, detail }] (set in the dashboard, Subscription Plans) */
      benefits: card.benefits,
      benefitCount: card.benefits.length,
      /** The main categories this card opens (offers in others are locked) */
      categories: mains
        .filter((c) => (tree.effective.get(c.id) ?? []).includes(card.key))
        .map((c) => ({ id: c.id, name: localized(c as unknown as Record<string, unknown>, "name", locale), iconSvg: c.icon_svg })),
      /** After using an offer, the same offer can be used again after this long (0 = straight away) */
      offerBlockAmount: amount,
      offerBlockUnit: unit,
      offerBlockText: blockText(amount, unit, locale),
    };
  });
}

const UNITS: Record<string, { en: [string, string]; ar: [string, string] }> = {
  day: { en: ["day", "days"], ar: ["يوم", "أيام"] },
  week: { en: ["week", "weeks"], ar: ["أسبوع", "أسابيع"] },
  month: { en: ["month", "months"], ar: ["شهر", "أشهر"] },
  year: { en: ["year", "years"], ar: ["سنة", "سنوات"] },
};

/** "Each offer once every 1 month" / "Offers can be used again straight away" */
function blockText(amount: number, unit: string, locale: Locale) {
  const u = UNITS[unit] ?? UNITS.month;
  if (amount === 0) return locale === "ar" ? "يمكن استخدام العروض مجددًا فورًا" : "Offers can be used again straight away";
  const word = (locale === "ar" ? u.ar : u.en)[amount === 1 ? 0 : 1];
  return locale === "ar" ? `كل عرض مرة واحدة كل ${amount} ${word}` : `Each offer once every ${amount} ${word}`;
}
