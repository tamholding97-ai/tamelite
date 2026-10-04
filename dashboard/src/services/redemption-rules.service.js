import { apiFetch } from "@/lib/api-client";

export const redemptionRulesService = {
  list: () => apiFetch("/api/v1/redemption-rules"),
  // { amount, unit: day | week | month | year }
  update: ({ key, ...body }) => apiFetch(`/api/v1/redemption-rules/${encodeURIComponent(key)}`, { method: "PUT", body }),
};
