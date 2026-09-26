import { apiFetch } from "@/lib/api-client";

export const cardRequestsService = {
  // Filters: status, cardType, name, email, phone, dateFrom, dateTo (YYYY-MM-DD).
  // sortBy: name | cardType | requestedAt | status (default requestedAt), sortDir: asc (default) | desc
  // pendingFirst (default true): requests waiting for approval on top
  list: ({
    limit,
    offset,
    status,
    cardType,
    name,
    email,
    phone,
    dateFrom,
    dateTo,
    sortBy,
    sortDir,
    pendingFirst,
  } = {}) =>
    apiFetch("/api/v1/card-requests", {
      query: {
        limit,
        offset,
        status,
        cardType,
        name,
        email,
        phone,
        dateFrom,
        dateTo,
        sortBy,
        sortDir,
        pendingFirst: pendingFirst === undefined ? undefined : String(pendingFirst),
      },
    }),
  get: (id) => apiFetch(`/api/v1/card-requests/${id}`),
  // { name, email, cardType, phone?, memberId?, note? }
  create: (payload) => apiFetch("/api/v1/card-requests", { method: "POST", body: payload }),
  // Super admin, pending requests only: { name, email, phone, cardType, note? }
  update: (id, payload) =>
    apiFetch(`/api/v1/card-requests/${id}`, { method: "PUT", body: payload }),
  // Super admin: pending or rejected requests
  remove: (id) => apiFetch(`/api/v1/card-requests/${id}`, { method: "DELETE" }),
  // Super admin: new temporary password for the member an approved request registered, emailed to them
  resendPassword: (id) =>
    apiFetch(`/api/v1/card-requests/${id}/resend-password`, { method: "POST" }),
  // status: "approved" | "rejected"
  review: (id, { status, note }) =>
    apiFetch(`/api/v1/card-requests/${id}`, { method: "PATCH", body: { status, note } }),
};
