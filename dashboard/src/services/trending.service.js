import { apiFetch } from "@/lib/api-client";

export const trendingService = {
  // { shown, items: [{ category, opens, likes, score, mode, shownAt }], hidden }
  list: () => apiFetch("/api/v1/trending-categories"),
  // mode: pinned | hidden | auto
  setMode: ({ categoryId, mode }) => apiFetch(`/api/v1/trending-categories/${categoryId}`, { method: "PUT", body: { mode } }),
  // The pinned ones, first to last
  order: (ids) => apiFetch("/api/v1/trending-categories/order", { method: "PUT", body: { ids } }),
};
