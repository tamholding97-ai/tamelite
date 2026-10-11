import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { publicRoute, route } from "@/middleware/route";
import { picturesFor, type Picture } from "@/modules/attachments/attachments.service";
import { isUuid } from "@/utils/validation";

// The member's card on their page (Members -> a member), drawn like the app draws it: the card
// type's artwork (or the member's own photo on a side, framed as they cropped it) with their name,
// card number, expiry and QR placed as set in Card Design.
//
// Members' card photos are private (saved by the Mobile API outside the public media folder,
// PRIVATE_UPLOADS_DIR): admins see them only through short-lived signed links (1 hour) made here.

const LINK_SECONDS = 60 * 60;

const privateDir = () => path.resolve(env().PRIVATE_UPLOADS_DIR || path.join(process.cwd(), "..", "uploads-private"));

function privatePath(key: string) {
  if (!/^[a-z0-9][a-z0-9/_.-]{0,200}$/.test(key) || key.includes("..")) return null;
  const root = privateDir();
  const full = path.resolve(root, key);
  return full.startsWith(root + path.sep) ? full : null;
}

const signingKey = () => createHmac("sha256", env().JWT_SECRET).update("dashboard-card-photo-links").digest();
const signature = (id: string, expires: number) => createHmac("sha256", signingKey()).update(`${id}:${expires}`).digest("hex");

/** The API's address as the browser reached it (through nginx in production). */
function publicBase(req: NextRequest) {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${proto}://${host}`;
}

function signedUrl(req: NextRequest, attachmentId: string) {
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  return `${publicBase(req)}/api/v1/member-card-photos/${attachmentId}?expires=${expires}&sig=${signature(attachmentId, expires)}`;
}

type Crop = { x: number; y: number; w: number; h: number };

async function memberCard(memberId: string, req: NextRequest) {
  if (!isUuid(memberId)) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  const member = await queryOne<{
    name: string;
    card_number: string | null;
    membership_end: string | null;
    plan: string | null;
    type_id: string | null;
    type_name: string | null;
    is_free: boolean | null;
    card_color: string | null;
  }>(
    `SELECT m.name, m.card_number, m.membership_end::text, m.plan, t.id AS type_id, t.name_en AS type_name, t.is_free, t.card_color
     FROM members m LEFT JOIN card_types t ON t.key = m.plan WHERE m.id = $1`,
    [memberId],
  );
  if (!member) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  const [design, template, art] = await Promise.all([
    queryOne<{ front_photo_id: string | null; front_crop: Crop | null; back_photo_id: string | null; back_crop: Crop | null }>(
      `SELECT front_photo_id, front_crop, back_photo_id, back_crop FROM member_card_designs WHERE member_id = $1`,
      [memberId],
    ),
    member.plan && !member.is_free
      ? queryOne<{ version: number; layout: unknown }>(`SELECT version, layout FROM card_templates WHERE card_type_key = $1`, [member.plan])
      : null,
    member.type_id ? picturesFor("card_type", [member.type_id]).then((m) => m.get(member.type_id!)) : undefined,
  ]);
  const photoIds = [design?.front_photo_id, design?.back_photo_id].filter(Boolean) as string[];
  const photos = new Set(
    (photoIds.length
      ? await queryRows<{ id: string }>(
          `SELECT id FROM attachments WHERE id = ANY($1::uuid[]) AND owner_type = 'member' AND owner_id = $2 AND storage = 'private_local'`,
          [photoIds, memberId],
        )
      : []
    ).map((p) => p.id),
  );
  const side = (photoId: string | null | undefined, crop: Crop | null | undefined) =>
    photoId && crop && photos.has(photoId) ? { url: signedUrl(req, photoId), crop } : null;
  const end = member.membership_end?.split("-") ?? null;
  const artworkUrl = (picture: Picture | null | undefined) => picture?.urls?.large ?? picture?.urls?.medium ?? null;
  return {
    holderName: member.name,
    cardNumber: member.card_number,
    /** "MM/YY"; null when the card has no end date (e.g. the Free card) */
    validThru: end ? `${end[1]}/${end[0].slice(2)}` : null,
    cardType: member.plan,
    cardTypeName: member.type_name,
    isFree: Boolean(member.is_free),
    /** The card type's colour: the background when there's no artwork */
    cardColor: member.card_color,
    /** The card type's default artwork (null until uploaded; Free has none) */
    artwork: { front: artworkUrl(art?.card_front), back: artworkUrl(art?.card_back) },
    /** The card type's fixed details as a transparent picture per side, drawn over the background; null: none */
    overlays: { front: artworkUrl(art?.card_front_overlay), back: artworkUrl(art?.card_back_overlay) },
    /** Where the details go (Card Design), or null for a card type without a physical card */
    template: template ? { version: template.version, layout: template.layout } : null,
    /** The member's own photos, framed as they cropped them ({ x, y, w, h } fractions); links valid 1 hour */
    photos: { front: side(design?.front_photo_id, design?.front_crop), back: side(design?.back_photo_id, design?.back_crop) },
  };
}

// GET /api/v1/members/:id/card -> { holderName, cardNumber, validThru, cardType, cardTypeName, isFree, cardColor, artwork, template, photos }
export const card = route<{ id: string }>(async ({ req, params }) => ok(await memberCard(params.id, req)), { permission: "members.view" });

// GET /api/v1/member-card-photos/:id?expires=&sig=  (no sign-in: the signed link from /members/:id/card is the permission, for 1 hour)
export const servePhoto = publicRoute<{ id: string }>(async ({ req, params }) => {
  const id = String(params.id ?? "");
  const expires = Number(req.nextUrl.searchParams.get("expires"));
  const given = Buffer.from(req.nextUrl.searchParams.get("sig") ?? "");
  const expected = Buffer.from(signature(id, expires));
  const valid = isUuid(id) && Number.isFinite(expires) && given.length === expected.length && timingSafeEqual(given, expected);
  if (!valid) throw new AppError("LINK_INVALID", "This link isn't valid", 401);
  if (expires < Math.floor(Date.now() / 1000)) throw new AppError("LINK_EXPIRED", "This link has expired. Reload the page.", 401);
  const row = await queryOne<{ variants: Record<string, { key: string }> }>(
    `SELECT variants FROM attachments WHERE id = $1 AND owner_type = 'member' AND storage = 'private_local'`,
    [id],
  );
  const key = row?.variants.preview?.key ?? row?.variants.original?.key;
  const file = key ? privatePath(key) : null;
  const body = file ? await readFile(file).catch(() => null) : null;
  if (!body) throw new AppError("FILE_NOT_FOUND", "This photo isn't available", 401);
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": "image/webp", "Cache-Control": `private, max-age=${Math.max(0, expires - Math.floor(Date.now() / 1000))}` },
  });
});
