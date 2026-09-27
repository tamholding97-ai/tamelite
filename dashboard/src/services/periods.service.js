import { apiFetch } from "@/lib/api-client";

export const periodsService = {
  // Every period: active, inactive and the system "none" (free cards)
  list: () => apiFetch("/api/v1/periods"),
  // { nameEn, nameAr, months (null = never ends), isActive? }
  create: (payload) => apiFetch("/api/v1/periods", { method: "POST", body: payload }),
  update: (key, payload) => apiFetch(`/api/v1/periods/${key}`, { method: "PATCH", body: payload }),
  // Makes it inactive (periods are never removed)
  deactivate: (key) => apiFetch(`/api/v1/periods/${key}`, { method: "DELETE" }),
};
