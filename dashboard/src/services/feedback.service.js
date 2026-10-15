import { apiFetch } from "@/lib/api-client";

// Feedback & Support -> Support: members' problems and questions from the app, one ticket each (FB-1048).
export const ticketsService = {
  // { view, category, priority, assigned, search, sort, page, pageSize } -> { items, total, page, pageSize }
  list: (query) => apiFetch("/api/v1/support/tickets", { query }),
  // { total, new, needsReply, unread, inProgress, waitingMember, resolved, closed, mine, today }
  stats: () => apiFetch("/api/v1/support/tickets/stats"),
  // Admins a ticket can be assigned to: { items: [{ id, name, email }] }
  assignees: () => apiFetch("/api/v1/support/tickets/assignees"),
  // The ticket, member, messages (with internal notes and delivery), activity, other tickets (marks it read)
  get: (id) => apiFetch(`/api/v1/support/tickets/${id}`),
  // { status?, priority?, category?, assignedTo? }
  update: (id, payload) => apiFetch(`/api/v1/support/tickets/${id}`, { method: "PATCH", body: payload }),
  // { message, status }: to the member in the app, by push and as an email copy
  reply: (id, payload) => apiFetch(`/api/v1/support/tickets/${id}/replies`, { method: "POST", body: payload }),
  // { message }: only admins see it
  note: (id, payload) => apiFetch(`/api/v1/support/tickets/${id}/notes`, { method: "POST", body: payload }),
};

// Feedback & Support -> Feedback: one-way feedback from the app (issue / improvement / general), no reply.
export const feedbackService = {
  // { view: new | reviewed | all, type, platform, search, page, pageSize } -> { items, total, page, pageSize, counts }
  list: (query) => apiFetch("/api/v1/feedback", { query }),
  // { reviewed }
  review: (id, reviewed) => apiFetch(`/api/v1/feedback/${id}`, { method: "PATCH", body: { reviewed } }),
  // Several at once: { ids, reviewed } -> { updated }
  reviewMany: (ids, reviewed = true) => apiFetch("/api/v1/feedback/review", { method: "POST", body: { ids, reviewed } }),
};
