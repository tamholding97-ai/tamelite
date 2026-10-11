import { apiFetch } from "@/lib/api-client";

const qs = (params) => {
  const search = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  return search.size ? `?${search}` : "";
};

export const locationsService = {
  // { status: active | inactive, search?, page, pageSize, sortBy, sortDir } -> { items, total, page, pageSize, counts }
  list: (params) => apiFetch(`/api/v1/locations${qs(params)}`),
  // The active ones: the branch form's dropdown -> { items: [{ id, name }] }
  options: () => apiFetch("/api/v1/locations/options"),
  // { nameEn, nameAr, isActive } -> the location (then its picture is uploaded)
  create: (body) => apiFetch("/api/v1/locations", { method: "POST", body }),
  // One location (its page)
  get: (id) => apiFetch(`/api/v1/locations/${id}`),
  // Its branches grouped by partner -> { partners: [{ id, name, logo, isActive, branches: [...] }], totals }
  branches: (id) => apiFetch(`/api/v1/locations/${id}/branches`),
  update: ({ id, ...body }) => apiFetch(`/api/v1/locations/${id}`, { method: "PATCH", body }),
  // Marked removed (kept on the server)
  remove: (id) => apiFetch(`/api/v1/locations/${id}`, { method: "DELETE" }),
};
