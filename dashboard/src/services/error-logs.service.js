import { apiFetch } from "@/lib/api-client";

export const errorLogsService = {
  // Filters: source, category, severity, code, search, path, who, platform, appVersion, dateFrom, dateTo (YYYY-MM-DD)
  // sortBy: occurredAt | severity | source | category | code | statusCode; sortDir: asc | desc
  list: ({ page = 1, pageSize = 20, ...query } = {}) => apiFetch("/api/v1/error-logs", { query: { page, pageSize, ...query } }),
  summary: () => apiFetch("/api/v1/error-logs/summary"),
  get: (id) => apiFetch(`/api/v1/error-logs/${id}`),
};
