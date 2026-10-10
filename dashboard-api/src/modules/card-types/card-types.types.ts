export interface CardTypeRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  tagline_en: string;
  tagline_ar: string;
  description_en: string;
  description_ar: string;
  price: string; // NUMERIC comes back from pg as a string (older monthly price; see prices)
  is_free: boolean;
  icon: string;
  card_color: string;
  is_popular: boolean;
  is_active: boolean;
  sort_order: number;
  priority: number;
  member_count: number;
  request_count: number;
  active_count: number;
  expired_count: number;
}

export interface CardType {
  id: string;
  key: string;
  name: string;
  tagline: string;
  description: string;
  nameEn: string;
  nameAr: string;
  taglineEn: string;
  taglineAr: string;
  descriptionEn: string;
  descriptionAr: string;
  /** Free cards have no period and no price */
  isFree: boolean;
  /** The periods it's offered for, in the periods' order */
  prices: PlanPrice[];
  /** The lowest discounted price across its periods (for "from … QAR"); 0 when free */
  fromPrice: number;
  icon: string;
  cardColor: string;
  isPopular: boolean;
  isActive: boolean;
  sortOrder: number;
  /** Which card is higher: 1 = the highest (top of the list). Members upgrade towards 1. */
  priority: number;
  memberCount: number;
  requestCount: number;
}

export interface PriceRow {
  card_type_key: string;
  period_key: string;
  period_name_en: string;
  period_name_ar: string;
  months: number | null;
  price: string;
  discount_percent: string;
}

export interface PlanPrice {
  periodKey: string;
  periodName: string;
  /** Length in months; null = never ends */
  months: number | null;
  /** Actual price, QAR */
  price: number;
  discountPercent: number;
  /** Price after the discount, QAR */
  finalPrice: number;
}

export interface BenefitRow {
  id: string;
  card_type_key: string;
  icon: string;
  title_en: string;
  title_ar: string;
  detail_en: string;
  detail_ar: string;
  sort_order: number;
  is_active: boolean;
}

export interface Benefit {
  id: string;
  icon: string;
  title: string;
  detail: string;
  titleEn: string;
  titleAr: string;
  detailEn: string;
  detailAr: string;
  sortOrder: number;
  isActive: boolean;
}

/** A card type with everything the Subscription Plans page shows. */
export interface SubscriptionPlan extends CardType {
  /** Members holding this card whose status is active / expired */
  activeCards: number;
  expiredCards: number;
  benefits: Benefit[];
  /** The card's default artwork ({ id, urls }), null until uploaded */
  frontImage: unknown;
  backImage: unknown;
  /** Where the app draws the name, number, expiry and QR (Card Design), or null */
  cardTemplate: { version: number; layout: unknown } | null;
}
