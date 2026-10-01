// "Recommended" (sort=default) for partners, branches and offers: a score from 0 to 1 that blends
//   distance    how close it is to the member (only when the app sent lat / lng)
//   popularity  opens and search hits by all members in the last 90 days, against the most popular in the list
//   offers      how good the deal is: the discount of the offer, or of a place's best offer
// The weights are here so they're easy to tune.

export const WEIGHTS = {
  withLocation: { distance: 0.4, popularity: 0.3, offers: 0.3 },
  withoutLocation: { distance: 0, popularity: 0.5, offers: 0.5 },
};
/** Half the closeness at this distance: 1 right here, 0.5 at 3 km, about 0.23 at 10 km */
const HALF_KM = 3;
/** An offer without prices ("20% off the bill") counts as an average deal */
const UNKNOWN_DEAL = 0.25;

/** 1 right at the member, less with distance; 0 without a pin (or without the member's location). */
export function proximity(distanceKm: number | null) {
  return distanceKm === null ? 0 : 1 / (1 + distanceKm / HALF_KM);
}

/** Popularity against the most popular in the same list (log scale, so a few very popular ones don't flatten the rest). */
export function relativePopularity(scores: Map<string, number>) {
  const max = Math.max(0, ...scores.values());
  return (id: string) => (max === 0 ? 0 : Math.log1p(scores.get(id) ?? 0) / Math.log1p(max));
}

/** How good one offer is: its discount (0-1); offers without prices count as average. */
export function dealValue(originalPrice: number | null, offerPrice: number | null) {
  if (originalPrice === null || offerPrice === null || originalPrice <= 0) return UNKNOWN_DEAL;
  return Math.min(1, Math.max(0, (originalPrice - offerPrice) / originalPrice));
}

/** A place's deals: its best offer counts most, having several a little (up to 5); 0 without offers. */
export function bestDeals(values: number[]) {
  if (values.length === 0) return 0;
  return Math.max(...values) * 0.8 + (Math.min(values.length, 5) / 5) * 0.2;
}

/** The blended score (0-1). */
export function recommendScore(parts: { distanceKm: number | null; popularity: number; offers: number }, hasLocation: boolean) {
  const w = hasLocation ? WEIGHTS.withLocation : WEIGHTS.withoutLocation;
  return w.distance * proximity(parts.distanceKm) + w.popularity * parts.popularity + w.offers * parts.offers;
}
