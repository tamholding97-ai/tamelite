import { apiFetch } from "@/lib/api-client";

export const cardRequestsService = {
  list: ({ limit, offset, status, cardType } = {}) =>
    apiFetch("/api/v1/card-requests", { query: { limit, offset, status, cardType } }),
  get: (id) => apiFetch(`/api/v1/card-requests/${id}`),
  // { name, email, cardType, phone?, memberId?, note? }
  create: (payload) => apiFetch("/api/v1/card-requests", { method: "POST", body: payload }),
  // status: "approved" | "rejected"
  review: (id, { status, note }) => apiFetch(`/api/v1/card-requests/${id}`, { method: "PATCH", body: { status, note } }),
};
