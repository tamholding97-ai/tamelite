import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { getObject } from "@/lib/storage";
import { route } from "@/middleware/route";
import { removeAttachment, uploadAttachment, uploadCardSvg } from "./attachments.service";

// POST /api/v1/attachments  (multipart: file, ownerType = category|offer|partner|branch|card_type|promotion|location, ownerId, purpose = cover|gallery|logo|menu|card_front|card_back|card_front_overlay|card_back_overlay)
// A partner's menu (purpose = menu) can be a PDF or a picture.
// A new cover / logo replaces the current one. The permission is the owner's (categories / offers / partners.manage).
export const upload = route(async ({ req, user }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the picture as multipart/form-data");
  }
  return created(await uploadAttachment(form, user));
});

// POST /api/v1/attachments/card-svg  (multipart: file, cardTypeId, side = front|back)
// A card side as one SVG with a "background" and a "details" layer -> its artwork and overlay, both
// replaced (no "details" layer: the overlay is removed). -> { side, artwork, overlay }. cardTypes.manage.
export const uploadSvg = route(async ({ req, user }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the SVG as multipart/form-data");
  }
  return created(await uploadCardSvg(form, user));
});

// DELETE /api/v1/attachments/:id  -> marked removed (kept)
export const remove = route<{ id: string }>(async ({ params, user }) => ok(await removeAttachment(params.id, user)));

// GET /media/<key>  -> the stored file (public). In production nginx serves /media/ straight from
// disk; this is for development and as a fallback.
export async function serve(_req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const key = ((await context.params).path ?? []).join("/");
  const body = await getObject(key);
  if (!body) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": key.endsWith(".webp") ? "image/webp" : key.endsWith(".pdf") ? "application/pdf" : "application/octet-stream",
      // Every upload gets a new name, so a file never changes
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
      // Public files, read by the dashboard (card downloads) and the app's web version: like nginx in production
      "Access-Control-Allow-Origin": "*",
    },
  });
}
