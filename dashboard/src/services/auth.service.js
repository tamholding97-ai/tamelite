import { apiFetch } from "@/lib/api-client";

export const authService = {
  login: (email, password) => apiFetch("/api/v1/auth/login", { method: "POST", body: { email, password } }),
  me: () => apiFetch("/api/v1/auth/me"),
};
