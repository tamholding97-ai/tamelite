import { apiFetch } from "@/lib/api-client";

// A partner's partner app accounts (staff who scan members' QR codes)
export const partnerUsersService = {
  list: (partnerId) => apiFetch(`/api/v1/partners/${partnerId}/staff`),
  // { name, email, password, branchId? }
  create: ({ partnerId, ...body }) => apiFetch(`/api/v1/partners/${partnerId}/staff`, { method: "POST", body }),
  // { name?, email?, password?, branchId?, isActive? }
  update: ({ partnerId, id, ...body }) => apiFetch(`/api/v1/partners/${partnerId}/staff/${id}`, { method: "PATCH", body }),
};
