import { apiFetch } from "@/lib/api-client";

export const notificationsService = {
  // Messages sent from the dashboard (newest first) + whether push is set up
  list: ({ page = 1, pageSize = 10 } = {}) => apiFetch("/api/v1/notifications", { query: { page, pageSize } }),
  get: (id) => apiFetch(`/api/v1/notifications/${id}`),
  // { titleEn, titleAr, bodyEn, bodyAr, audience: "all" | "card_type" | "member", cardType?, memberId? }
  send: (payload) => apiFetch("/api/v1/notifications", { method: "POST", body: payload }),
  // How many members would receive it: { recipients, pushConfigured }
  audience: ({ audience, cardType, memberId }) => apiFetch("/api/v1/notifications/audience", { query: { audience, cardType, memberId } }),
};
