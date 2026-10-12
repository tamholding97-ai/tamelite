import { apiFetch } from "@/lib/api-client";

export const offersService = {
  // { status, search, categoryId, partnerId, page, pageSize, sortBy, sortDir } -> { items, total, page, pageSize, counts }
  list: (query) => apiFetch("/api/v1/offers", { query }),
  // One offer, as in the list, plus usage: { redemptions, members, savings, lastRedeemedAt }
  get: (id) => apiFetch(`/api/v1/offers/${id}`),
  // { partnerId, categoryId, titleEn, titleAr, descriptionEn?, descriptionAr?, termsEn?, termsAr?,
  //   originalPrice?, offerPrice?, currency?, validFrom?, validTo?, isActive? }
  create: (payload) => apiFetch("/api/v1/offers", { method: "POST", body: payload }),
  update: (id, payload) => apiFetch(`/api/v1/offers/${id}`, { method: "PATCH", body: payload }),
  // Inactive (kept; members who liked it see it as no longer available)
  deactivate: (id) => apiFetch(`/api/v1/offers/${id}`, { method: "DELETE" }),
};
