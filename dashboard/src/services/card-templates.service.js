import { apiFetch } from "@/lib/api-client";

// Card Design: how the app draws each paid card type's card (artwork + where the name, number, expiry and QR go)
export const cardTemplatesService = {
  list: () => apiFetch("/api/v1/card-templates"),
  // { layout: { canvas, front: { holderName, cardNumber, expiry }, back: { qr } } }
  update: ({ key, layout }) => apiFetch(`/api/v1/card-templates/${encodeURIComponent(key)}`, { method: "PUT", body: { layout } }),
  // Back to the default layout and colours
  reset: (key) => apiFetch(`/api/v1/card-templates/${encodeURIComponent(key)}/reset`, { method: "POST" }),
};
