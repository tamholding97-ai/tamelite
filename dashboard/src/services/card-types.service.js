import { apiFetch } from "@/lib/api-client";

export const cardTypesService = {
  list: ({ includeInactive } = {}) =>
    apiFetch("/api/v1/card-types", { query: { includeInactive: includeInactive ? "true" : undefined } }),
  // { nameEn, nameAr, price, descriptionEn?, descriptionAr?, isActive? }
  create: (payload) => apiFetch("/api/v1/card-types", { method: "POST", body: payload }),
  update: (id, payload) => apiFetch(`/api/v1/card-types/${id}`, { method: "PATCH", body: payload }),
  remove: (id) => apiFetch(`/api/v1/card-types/${id}`, { method: "DELETE" }),
};
