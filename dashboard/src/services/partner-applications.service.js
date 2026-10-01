import { apiFetch } from "@/lib/api-client";

export const partnerApplicationsService = {
  // { status, search?, page, pageSize } -> { items, total, page, pageSize, counts }
  list: (query) => apiFetch("/api/v1/partner-applications", { query }),
  get: (id) => apiFetch(`/api/v1/partner-applications/${id}`),
  // Approve: a new inactive partner is made from it -> the application (with `partner`)
  approve: ({ id, note }) => apiFetch(`/api/v1/partner-applications/${id}/approve`, { method: "POST", body: { note } }),
  reject: ({ id, note }) => apiFetch(`/api/v1/partner-applications/${id}/reject`, { method: "POST", body: { note } }),
};
