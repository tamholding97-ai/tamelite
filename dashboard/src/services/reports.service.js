import { apiDownload, apiFetch } from "@/lib/api-client";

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
  // Search Insights: { period, totals, noResults: [{ query, searches, members, lastAt }], top: [... results] }
  searches: (query) => apiFetch("/api/v1/reports/searches", { query }),
  // Offer Use: filters { dateFrom, dateTo, partnerId, branchId, offerId, cardType, source, staffId }
  offerUse: (query) => apiFetch("/api/v1/reports/offer-use", { query }),
  offerUseList: (query) => apiFetch("/api/v1/reports/offer-use/list", { query }),
  offerUseExport: (query) => apiDownload("/api/v1/reports/offer-use/export", { query, filename: `offer-use-${query.dateFrom ?? ""}-${query.dateTo ?? ""}.csv` }),
  // App Usage beyond categories: kind = partners | branches | offers | members
  usage: (kind, query) => apiFetch(`/api/v1/reports/usage/${kind}`, { query }),
  // Popular Locations: the ranking, and one location (id "none": branches in no location)
  locations: (query) => apiFetch("/api/v1/reports/locations", { query }),
  location: (id, query) => apiFetch(`/api/v1/reports/locations/${id}`, { query }),
};
