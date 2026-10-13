import { apiFetch } from "@/lib/api-client";

export const dashboardService = {
  overview: () => apiFetch("/api/v1/dashboard/overview"),
  // Member insights (members.view): { active, daily, members, redemptions, top, alerts, alertRules }
  insights: () => apiFetch("/api/v1/dashboard/insights"),
};
