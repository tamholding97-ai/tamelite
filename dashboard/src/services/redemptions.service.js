import { apiFetch } from "@/lib/api-client";

export const redemptionsService = {
  // { status: redeemed | void | attempts, search?, dateFrom?, dateTo?, page, pageSize } -> { items, total, totalSavings, counts, ... }
  list: (query) => apiFetch("/api/v1/redemptions", { query }),
  get: (id) => apiFetch(`/api/v1/redemptions/${id}`),
  // Every scan in the partner app (any result)
  scans: (query) => apiFetch("/api/v1/redemptions/scans", { query }),
  // Per partner: scans, redemptions, members' savings
  byPartner: (query) => apiFetch("/api/v1/redemptions/partners", { query }),
  // Kept, marked void; the member can redeem the offer again
  void: ({ id, reason }) => apiFetch(`/api/v1/redemptions/${id}/void`, { method: "POST", body: { reason } }),
};
