import { apiFetch } from "@/lib/api-client";

export const authService = {
  login: (email, password) => apiFetch("/api/v1/auth/login", { method: "POST", body: { email, password } }),
  me: () => apiFetch("/api/v1/auth/me"),
  changePassword: (currentPassword, newPassword) =>
    apiFetch("/api/v1/auth/change-password", { method: "POST", body: { currentPassword, newPassword } }),
  forgotPassword: (email) => apiFetch("/api/v1/auth/forgot-password", { method: "POST", body: { email } }),
  acceptInvite: (token, newPassword) => apiFetch("/api/v1/auth/accept-invite", { method: "POST", body: { token, newPassword } }),
  resetPassword: (token, newPassword) => apiFetch("/api/v1/auth/reset-password", { method: "POST", body: { token, newPassword } }),
};
