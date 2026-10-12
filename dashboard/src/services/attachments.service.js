import { apiFetch } from "@/lib/api-client";

export const attachmentsService = {
  // A picture for a category (cover), an offer (cover, gallery) or a partner (logo, cover). A new
  // cover / logo replaces the old one. -> { id, purpose, width, height, urls: { small, medium, large } }
  upload: ({ ownerType, ownerId, purpose, file }) => {
    const form = new FormData();
    form.set("ownerType", ownerType);
    form.set("ownerId", ownerId);
    form.set("purpose", purpose);
    form.set("file", file);
    return apiFetch("/api/v1/attachments", { method: "POST", body: form });
  },
  // A card side as one SVG with a "background" and a "details" layer: saved as the side's artwork and
  // overlay together. -> { side, artwork, overlay }
  uploadCardSvg: ({ cardTypeId, side, file }) => {
    const form = new FormData();
    form.set("cardTypeId", cardTypeId);
    form.set("side", side);
    form.set("file", file);
    return apiFetch("/api/v1/attachments/card-svg", { method: "POST", body: form });
  },
  // Marked removed (kept on the server)
  remove: (id) => apiFetch(`/api/v1/attachments/${id}`, { method: "DELETE" }),
};

/**
 * After saving a category / offer / partner: uploads the picture chosen in the form, or removes the
 * current one. `choice` is the ImagePicker value: { file } | { remove: true } | {}.
 */
export async function savePicture({ ownerType, ownerId, purpose, current, choice }) {
  if (choice?.file) return attachmentsService.upload({ ownerType, ownerId, purpose, file: choice.file });
  if (choice?.remove && current) await attachmentsService.remove(current.id);
  return null;
}
