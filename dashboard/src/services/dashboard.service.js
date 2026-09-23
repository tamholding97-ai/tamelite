import { apiFetch } from "@/lib/api-client";

export const dashboardService = {
  overview: () => apiFetch("/api/v1/dashboard/overview"),
};
