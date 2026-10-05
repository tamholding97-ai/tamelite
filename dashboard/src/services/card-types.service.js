import { apiFetch } from "@/lib/api-client";

export const cardTypesService = {
  list: ({ includeInactive } = {}) =>
    apiFetch("/api/v1/card-types", { query: { includeInactive: includeInactive ? "true" : undefined } }),
  // { nameEn, nameAr, isFree?, prices: [{ periodKey, price, discountPercent }], taglineEn?, taglineAr?, descriptionEn?, descriptionAr?, icon?, cardColor?, isPopular?, isActive? }
  create: (payload) => apiFetch("/api/v1/card-types", { method: "POST", body: payload }),
  update: (id, payload) => apiFetch(`/api/v1/card-types/${id}`, { method: "PATCH", body: payload }),
  // Makes it inactive (card types are never removed)
  deactivate: (id) => apiFetch(`/api/v1/card-types/${id}`, { method: "DELETE" }),
  // Drag and drop / up and down: every active card type, top first -> priorities 1, 2, 3...
  reorder: (ids) => apiFetch("/api/v1/card-types/order", { method: "PUT", body: { ids } }),
  plans: () => apiFetch("/api/v1/subscription-plans"),
  addBenefit: (cardTypeId, payload) => apiFetch(`/api/v1/card-types/${cardTypeId}/benefits`, { method: "POST", body: payload }),
  updateBenefit: (id, payload) => apiFetch(`/api/v1/card-type-benefits/${id}`, { method: "PATCH", body: payload }),
};
