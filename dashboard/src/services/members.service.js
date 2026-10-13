import { apiFetch } from "@/lib/api-client";

export const membersService = {
  // Filters: name, email, phone, cardNumber, cardType, status, source, dateFrom, dateTo (joined, YYYY-MM-DD),
  // segment (inactive | expiring | neverRedeemed | topSavers).
  // sortBy: name | cardNumber | cardType | membershipStart | membershipEnd | status | source | lastActive | timeOnApp | saved | createdAt; sortDir: asc | desc
  list: ({ page = 1, pageSize = 10, name, email, phone, cardNumber, cardType, status, source, dateFrom, dateTo, segment, sortBy, sortDir } = {}) =>
    apiFetch("/api/v1/members", {
      query: { page, pageSize, name, email, phone, cardNumber, cardType, status, source, dateFrom, dateTo, segment, sortBy, sortDir },
    }),
  // How many members are in each segment now: { inactive, expiring, neverRedeemed, topSavers }
  segments: () => apiFetch("/api/v1/members/segments"),
  get: (id) => apiFetch(`/api/v1/members/${id}`),
  // The member page: details, card, membership, counts per tab
  profile: (id) => apiFetch(`/api/v1/members/${id}/profile`),
  // The member's card as the app draws it (artwork or their own photos, layout, details; photo links valid 1 hour)
  card: (id) => apiFetch(`/api/v1/members/${id}/card`),
  // One tab of the member page (redemptions, memberships, likedOffers, signIns...), newest first
  history: (id, section, { page = 1, pageSize = 10 } = {}) => apiFetch(`/api/v1/members/${id}/history/${section}`, { query: { page, pageSize } }),
  // Super admin: { name, email, phone, cardType }
  update: (id, payload) => apiFetch(`/api/v1/members/${id}`, { method: "PUT", body: payload }),
  // Super admin: "suspended" | "active" (reactivate) | "deactivated". Only the status changes.
  // Super admin: new period "1_month" | "3_months" | "1_year" | "lifetime"
  renew: (id, period) => apiFetch(`/api/v1/members/${id}/renew`, { method: "POST", body: { period } }),
  // { status: "active" | "suspended" | "deactivated", cardType?, period? } — cardType / period only
  // when activating a member who has no membership yet
  changeStatus: (id, payload) => apiFetch(`/api/v1/members/${id}`, { method: "PATCH", body: payload }),
  // Super admin: turn off the member's two-factor authentication (lost phone and backup codes)
  disableTwoFactor: (id) => apiFetch(`/api/v1/members/${id}/two-factor/disable`, { method: "POST" }),
};
