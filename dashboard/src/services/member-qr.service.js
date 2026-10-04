import { apiFetch } from "@/lib/api-client";

// The member's own QR (printed on the card, shown in the app)
export const memberQrService = {
  get: (memberId) => apiFetch(`/api/v1/members/${memberId}/qr`),
  replace: ({ memberId, reason }) => apiFetch(`/api/v1/members/${memberId}/qr/replace`, { method: "POST", body: { reason } }),
};
