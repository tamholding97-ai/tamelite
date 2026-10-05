import { apiFetch } from "@/lib/api-client";

const qs = (params) => {
  const search = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  return search.size ? `?${search}` : "";
};

export const promotionsService = {
  // { state?: live | scheduled | ended | inactive, partnerId?, page, pageSize } -> { items, total, page, pageSize, counts }
  list: (params) => apiFetch(`/api/v1/promotions${qs(params)}`),
  // The active partners: the add form's dropdown -> { items: [{ id, name }] }
  partners: () => apiFetch("/api/v1/promotions/partners"),
  // { partnerId, startsOn, endsOn, isActive } -> the promotion (then its picture is uploaded)
  create: (body) => apiFetch("/api/v1/promotions", { method: "POST", body }),
  update: ({ id, ...body }) => apiFetch(`/api/v1/promotions/${id}`, { method: "PATCH", body }),
  // Marked removed (kept on the server)
  remove: (id) => apiFetch(`/api/v1/promotions/${id}`, { method: "DELETE" }),
};
