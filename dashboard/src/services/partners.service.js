import { apiFetch } from "@/lib/api-client";

export const partnersService = {
  // { status, search, page, pageSize } -> { items, total, page, pageSize, counts: { active, inactive } }
  list: (query) => apiFetch("/api/v1/partners", { query }),
  // One partner with its branches (active and inactive), logo, cover and counts
  get: (id) => apiFetch(`/api/v1/partners/${id}`),
  // The last 6 months: { months: [{ month, views, redemptions, members, savings }], totals, offers: [{ id, title, isActive, views, redemptions, savings }] }
  performance: (id) => apiFetch(`/api/v1/partners/${id}/performance`),
  // Active partners with their active branches, to choose on an offer: [{ id, name, branches: [{ id, name }] }]
  options: () => apiFetch("/api/v1/partners/options"),
  // { nameEn, nameAr, phone?, isActive? }  (places are branches)
  create: (payload) => apiFetch("/api/v1/partners", { method: "POST", body: payload }),
  update: (id, payload) => apiFetch(`/api/v1/partners/${id}`, { method: "PATCH", body: payload }),
  // Inactive (kept); their offers are hidden in the app
  deactivate: (id) => apiFetch(`/api/v1/partners/${id}`, { method: "DELETE" }),

  // Branches (each with its map pin): every branch of a partner, active and inactive
  branches: (partnerId) => apiFetch(`/api/v1/partners/${partnerId}/branches`),
  // { nameEn, nameAr, addressEn?, addressAr?, latitude?, longitude?, phone?, isActive? }
  createBranch: (partnerId, payload) => apiFetch(`/api/v1/partners/${partnerId}/branches`, { method: "POST", body: payload }),
  updateBranch: (partnerId, id, payload) => apiFetch(`/api/v1/partners/${partnerId}/branches/${id}`, { method: "PATCH", body: payload }),
  // Inactive (kept); offers limited to it stop showing there
  deactivateBranch: (partnerId, id) => apiFetch(`/api/v1/partners/${partnerId}/branches/${id}`, { method: "DELETE" }),
  // A Google Maps link (short ones too) -> { latitude, longitude }
  resolveMapLink: (url) => apiFetch("/api/v1/maps/resolve", { method: "POST", body: { url } }),
};
