import { apiFetch } from "@/lib/api-client";

// Category Usage report. Every call takes the period: dateFrom / dateTo (YYYY-MM-DD).
export const reportsService = {
  // { period, total, page, pageSize, items: [{ member, opens, categories, lastOpenedAt, top }] }
  memberUsage: (query) => apiFetch("/api/v1/reports/category-usage/members", { query }),
  // { period, member, totalOpens, categories: [{ categoryId, name, icon, path, opens, share, lastOpenedAt }] }
  memberUsageDetail: (id, query) => apiFetch(`/api/v1/reports/category-usage/members/${id}`, { query }),
  // { period, totals, items: [{ id, parentId, depth, name, icon, path, opens, members, totalOpens, totalMembers, share, lastOpenedAt }] }
  categoryUsage: (query) => apiFetch("/api/v1/reports/category-usage/categories", { query }),
  // { period, category, total, items: [{ member, opens, lastOpenedAt }] }
  categoryMembers: (id, query) => apiFetch(`/api/v1/reports/category-usage/categories/${id}/members`, { query }),
};
