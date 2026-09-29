import { apiFetch } from "@/lib/api-client";

export const categoriesService = {
  // { plans, items }: the whole tree, depth-first, with each category's effective plans and 30-day usage
  list: () => apiFetch("/api/v1/categories"),
  // { parentId?, nameEn, nameAr, descriptionEn?, descriptionAr?, icon?, isActive?, restricted?, cardTypes? }
  create: (payload) => apiFetch("/api/v1/categories", { method: "POST", body: payload }),
  update: (id, payload) => apiFetch(`/api/v1/categories/${id}`, { method: "PATCH", body: payload }),
  // Makes it inactive (never removed); its children are hidden with it
  deactivate: (id) => apiFetch(`/api/v1/categories/${id}`, { method: "DELETE" }),
  // New order of one parent's children
  reorder: (parentId, ids) => apiFetch("/api/v1/categories/reorder", { method: "POST", body: { parentId, ids } }),
  // { defaultKey, icons: [{ key, label, svg }] }: the icons a main category can have
  icons: () => apiFetch("/api/v1/categories/icons"),
  // App screens opened most (30 days)
  screens: () => apiFetch("/api/v1/categories/screens"),
};
