import { apiFetch } from "@/lib/api-client";

export const rolesService = {
  list: () => apiFetch("/api/v1/roles"),
};
