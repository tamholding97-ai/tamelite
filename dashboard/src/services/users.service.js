import { apiFetch } from "@/lib/api-client";

export const usersService = {
  list: ({ page = 1, pageSize = 10, search, roleId, status } = {}) =>
    apiFetch("/api/v1/users", { query: { page, pageSize, search, roleId, status } }),
  create: (payload) => apiFetch("/api/v1/users", { method: "POST", body: payload }),
  update: (id, payload) => apiFetch(`/api/v1/users/${id}`, { method: "PATCH", body: payload }),
};
