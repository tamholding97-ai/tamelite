import type { Picture } from "./media";

// Short, flat list items for the app's simpler screens (search, near you, recently viewed): plain
// strings and numbers, pictures as one URL, the names the screen shows. The full cards stay on the
// other endpoints.

/** A picture as one URL: `medium` (about 900 px) for pictures, `small` (about 400 px) for logos. */
export function pictureUrl(picture: Picture | null | undefined, size: "small" | "medium" = "medium") {
  if (!picture) return null;
  return (size === "small" ? (picture.small ?? picture.medium) : (picture.medium ?? picture.small)) ?? picture.large ?? null;
}

/** "Ezdan  Mall " -> "ezdan mall": how searches are compared and stored */
export const searchKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/** How well a name matches the search: 0 starts with it, 1 a word starts with it, 2 contains it, 3 no match. */
export function matchRank(search: string, ...names: (string | null | undefined)[]) {
  const key = searchKey(search);
  let best = 3;
  for (const raw of names) {
    if (!raw) continue;
    const name = searchKey(raw);
    if (name.startsWith(key)) return 0;
    if (name.includes(` ${key}`)) best = Math.min(best, 1);
    else if (name.includes(key)) best = Math.min(best, 2);
  }
  return best;
}

type BranchCardLike = {
  id: string;
  name: string;
  address: string;
  logo: Picture | null;
  distanceKm: number | null;
  isOpenNow: boolean | null;
  category: { name: string } | null;
  partner: { id: string; name: string };
  offerCount: number;
  isLocked: boolean;
  isLiked: boolean;
  location?: { id: string; name: string } | null;
};

/** A branch: "&deli - Al Jazi Gardens", its logo, where it is, open now, offers there. */
export function flatBranch(b: BranchCardLike) {
  return {
    id: b.id,
    /** "&deli - Al Jazi Gardens" */
    title: `${b.partner.name} - ${b.name}`,
    name: b.name,
    partnerId: b.partner.id,
    partnerName: b.partner.name,
    logo: pictureUrl(b.logo, "small"),
    address: b.address,
    category: b.category?.name ?? null,
    /** The popular location it's in (a mall, an area...) */
    locationId: b.location?.id ?? null,
    locationName: b.location?.name ?? null,
    distanceKm: b.distanceKm,
    isOpenNow: b.isOpenNow,
    offerCount: b.offerCount,
    isLocked: b.isLocked,
    isLiked: b.isLiked,
  };
}

type OfferCardLike = {
  id: string;
  title: string;
  partner: { id: string; name: string; logo: Picture | null };
  branch?: { id: string; name: string; distanceKm: number | null } | null;
  image: Picture | null;
  originalPrice: number | null;
  offerPrice: number | null;
  savings: number | null;
  discountPercent?: number | null;
  currency: string;
  isLiked: boolean;
  isLocked: boolean;
  isRedeemed?: boolean;
  availableAgainAt?: string | null;
};

/** An offer: title, where (partner - branch), picture, prices and savings, distance. */
export function flatOffer(o: OfferCardLike) {
  return {
    id: o.id,
    title: o.title,
    partnerId: o.partner.id,
    partnerName: o.partner.name,
    branchId: o.branch?.id ?? null,
    branchName: o.branch?.name ?? null,
    logo: pictureUrl(o.partner.logo, "small"),
    image: pictureUrl(o.image),
    originalPrice: o.originalPrice,
    offerPrice: o.offerPrice,
    /** "SAVE QR 30" */
    savings: o.savings,
    /** The discount for the member's card, in % */
    discountPercent: o.discountPercent ?? null,
    currency: o.currency,
    distanceKm: o.branch?.distanceKm ?? null,
    isLiked: o.isLiked,
    isLocked: o.isLocked,
    /** Redeemed in the last month; `availableAgainAt`: when it can be redeemed again */
    isRedeemed: o.isRedeemed ?? false,
    availableAgainAt: o.availableAgainAt ?? null,
  };
}

type PartnerCardLike = {
  id: string;
  name: string;
  logo: Picture | null;
  category: { name: string } | null;
  offerCount: number;
  branchCount: number;
  branch: { distanceKm: number | null } | null;
  isLocked: boolean;
  isLiked: boolean;
};

/** A partner: name, logo, category, how many offers and branches, distance of its nearest branch. */
export function flatPartner(p: PartnerCardLike) {
  return {
    id: p.id,
    name: p.name,
    logo: pictureUrl(p.logo, "small"),
    category: p.category?.name ?? null,
    offerCount: p.offerCount,
    branchCount: p.branchCount,
    distanceKm: p.branch?.distanceKm ?? null,
    isLocked: p.isLocked,
    isLiked: p.isLiked,
  };
}
