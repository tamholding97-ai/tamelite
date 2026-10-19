import { apiFetch } from "@/lib/api-client";

export const supportService = {
  articles: () => apiFetch("/api/v1/support/articles"),
  // { questionEn, questionAr, answerEn, answerAr, isActive }
  createArticle: (payload) => apiFetch("/api/v1/support/articles", { method: "POST", body: payload }),
  updateArticle: ({ id, ...payload }) => apiFetch(`/api/v1/support/articles/${id}`, { method: "PATCH", body: payload }),
  // Deleted (kept in the database); asks for the admin's password
  deleteArticle: ({ id, password }) => apiFetch(`/api/v1/support/articles/${id}`, { method: "DELETE", body: { password } }),
  orderArticles: (ids) => apiFetch("/api/v1/support/articles/order", { method: "PUT", body: { ids } }),
  contact: () => apiFetch("/api/v1/support/contact"),
  // { email, titleEn, titleAr, textEn, textAr, tipsEn, tipsAr, password, emailConfirm?, allowDomainChange? }
  saveContact: (payload) => apiFetch("/api/v1/support/contact", { method: "PUT", body: payload }),
  // Puts an earlier save back: { password, allowDomainChange? }
  restoreContact: ({ id, ...payload }) => apiFetch(`/api/v1/support/contact/history/${id}/restore`, { method: "POST", body: payload }),
};
