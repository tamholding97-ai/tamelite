import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/config/env";
import { formatCardNumber } from "@/lib/card-number";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { pictureUrl } from "@/lib/flat";
import { picturesFor } from "@/lib/media";
import { cardQr } from "@/lib/qr";
import { hitRateLimit } from "@/lib/rate-limit";
import { created, ok } from "@/lib/response";
import { parseBody, publicRoute, route } from "@/middleware/route";

// The member's personalised card. Each side (front, back) shows either the member's own photo as the
// whole background, framed by them (a crop of the original photo), or their card type's default
// artwork (uploaded by the admin in Card Types). The card's details (name, number, valid thru, card
// type, QR) are never baked into a picture: the app (and any print) draws them from the live data.
//
// Members' photos are private: kept outside the public media folder and served only through
// short-lived signed links (1 hour). Nothing is deleted: a replaced or reset photo is marked removed.

const CARD_ASPECT = 816 / 514; // the card's shape (85.6 x 54 mm)
const ASPECT_TOLERANCE = 0.02;
// The card's rounded corner, as the designs and the dashboard draw it: 4.2% of the width (34.27 on the 816 card)
const CORNER_RADIUS = 34.27;
const PRINT_MIN_WIDTH = 1000; // original pixels across the visible part for a sharp print
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 50_000_000;
const ORIGINAL_MAX = 3000;
const PREVIEW_MAX = 1200;
const LINK_SECONDS = 60 * 60;
const ACCEPTED = new Set(["jpeg", "png", "webp", "heif", "avif"]);

type Side = "front" | "back";
type Crop = { x: number; y: number; w: number; h: number };
type PhotoRow = { id: string; owner_id: string; purpose: string; width: number; height: number; variants: Record<string, { key: string }>; status: string };

// ---------------------------------------------------------------- private files and signed links

const privateDir = () => path.resolve(env().PRIVATE_UPLOADS_DIR || path.join(process.cwd(), "..", "uploads-private"));

function privatePath(key: string) {
  if (!/^[a-z0-9][a-z0-9/_.-]{0,200}$/.test(key) || key.includes("..")) return null;
  const root = privateDir();
  const full = path.resolve(root, key);
  return full.startsWith(root + path.sep) ? full : null;
}

const signingKey = () => createHmac("sha256", env().JWT_SECRET).update("card-photo-links").digest();
const signature = (id: string, variant: string, expires: number) => createHmac("sha256", signingKey()).update(`${id}:${variant}:${expires}`).digest("hex");

/** The API's public address: PUBLIC_API_URL, else the address the request came in on (through nginx). */
function publicBase(req: NextRequest) {
  if (env().PUBLIC_API_URL) return env().PUBLIC_API_URL!.replace(/\/$/, "");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${proto}://${host}`;
}

function signedUrl(req: NextRequest, id: string, variant: "original" | "preview") {
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  return `${publicBase(req)}/api/v1/card-photos/${id}/${variant}?expires=${expires}&sig=${signature(id, variant, expires)}`;
}

// GET /api/v1/card-photos/{id}/{variant}?expires=&sig=  (no sign-in: the link itself is the permission, for 1 hour)
export const servePhoto = publicRoute(
  async ({ req, params }) => {
    const id = String(params.id ?? "");
    const variant = String(params.variant ?? "");
    const expires = Number(req.nextUrl.searchParams.get("expires"));
    const sig = req.nextUrl.searchParams.get("sig") ?? "";
    const expected = Buffer.from(signature(id, variant, expires));
    const given = Buffer.from(sig);
    const valid = ["original", "preview"].includes(variant) && Number.isFinite(expires) && given.length === expected.length && timingSafeEqual(given, expected);
    if (!valid) throw new AppError("LINK_INVALID", "This link isn't valid", 401);
    if (expires < Math.floor(Date.now() / 1000)) throw new AppError("LINK_EXPIRED", "This link has expired. Load the card again.", 401);
    const row = z.string().uuid().safeParse(id).success
      ? await queryOne<{ variants: Record<string, { key: string }> }>(
          `SELECT variants FROM attachments WHERE id = $1 AND owner_type = 'member' AND storage = 'private_local'`,
          [id],
        )
      : null;
    const file = row?.variants[variant] ? privatePath(row.variants[variant].key) : null;
    const body = file ? await readFile(file).catch(() => null) : null;
    if (!body) throw new AppError("FILE_NOT_FOUND", "This photo isn't available", 401);
    return new Response(new Uint8Array(body), {
      headers: { "Content-Type": "image/webp", "Cache-Control": `private, max-age=${Math.max(0, expires - Math.floor(Date.now() / 1000))}` },
    });
  },
  { skipVersionCheck: true },
);

// ---------------------------------------------------------------- upload

const notPicture = () => new AppError("FILE_NOT_IMAGE", "This file isn't a photo we can use. Upload a JPG, PNG or HEIC photo.");

async function uploadPhoto(memberId: string, req: NextRequest) {
  if (hitRateLimit(`card-photo:${memberId}`, 30, 60 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many uploads. Please try again later.");
  const form = await req.formData().catch(() => {
    throw new AppError("VALIDATION_ERROR", "Send multipart/form-data with \"side\" and \"file\"");
  });
  const side = String(form.get("side") ?? "");
  if (side !== "front" && side !== "back") throw new AppError("VALIDATION_ERROR", "side: front or back");
  const file = form.get("file");
  if (!file || typeof file === "string" || file.size === 0) throw new AppError("VALIDATION_ERROR", "Send the photo in the field \"file\"");
  if (file.size > MAX_BYTES) throw new AppError("FILE_TOO_LARGE", "The photo must be under 10 MB");
  const input = Buffer.from(await file.arrayBuffer());
  const meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata().catch(() => {
    throw notPicture();
  });
  if (!meta.format || !ACCEPTED.has(meta.format) || !meta.width || !meta.height) throw notPicture();

  const id = randomUUID();
  const now = new Date();
  const base = `members/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  const variants: Record<string, { key: string; width: number; height: number }> = {};
  for (const [name, max, quality] of [
    ["original", ORIGINAL_MAX, 90],
    ["preview", PREVIEW_MAX, 80],
  ] as const) {
    // Turned the right way up; location and other metadata stripped (sharp drops it unless asked)
    const { data, info } = await sharp(input, { limitInputPixels: MAX_PIXELS, animated: false })
      .rotate()
      .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });
    const key = `${base}-${name}.webp`;
    const full = privatePath(key)!;
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
    variants[name] = { key, width: info.width, height: info.height };
  }
  await queryOne(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants)
     VALUES ($1, 'member', $2, $3, $4, 'image/webp', $5, $6, $7, 'private_local', $8, $9)`,
    [id, memberId, `card_${side}`, (file.name || "photo").slice(0, 255), input.length, variants.original.width, variants.original.height, variants.original.key, JSON.stringify(variants)],
  );
  return {
    photoId: id,
    side,
    /** The photo (up to 3000 px), for the editor; crops are fractions of this size */
    url: signedUrl(req, id, "original"),
    /** A smaller copy (up to 1200 px) for showing the card */
    previewUrl: signedUrl(req, id, "preview"),
    width: variants.original.width,
    height: variants.original.height,
  };
}

// ---------------------------------------------------------------- the design

const cropSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) });
const sideSchema = z.object({ photoId: z.string().uuid("Upload the photo first"), crop: cropSchema }).nullable();
const designBody = z.object({ front: sideSchema, back: sideSchema });

type DesignRow = { front_photo_id: string | null; front_crop: Crop | null; back_photo_id: string | null; back_crop: Crop | null; updated_at: Date };

async function cardDetails(memberId: string) {
  return queryOne<{ name: string | null; card_number: string | null; membership_end: string | null; plan: string | null; type_id: string | null; type_en: string | null; type_ar: string | null; token: string | null }>(
    `SELECT m.name, m.card_number, m.membership_end::text, m.plan, t.id AS type_id, t.name_en AS type_en, t.name_ar AS type_ar,
            (SELECT q.token FROM member_qr_codes q WHERE q.member_id = m.id AND q.status = 'active') AS token
     FROM members m LEFT JOIN card_types t ON t.key = m.plan WHERE m.id = $1`,
    [memberId],
  );
}

async function presentDesign(memberId: string, req: NextRequest, locale: "en" | "ar") {
  const [design, card] = await Promise.all([
    queryOne<DesignRow>(`SELECT front_photo_id, front_crop, back_photo_id, back_crop, updated_at FROM member_card_designs WHERE member_id = $1`, [memberId]),
    cardDetails(memberId),
  ]);
  const ids = [design?.front_photo_id, design?.back_photo_id].filter(Boolean) as string[];
  const photos = new Map(
    (ids.length ? await queryRows<PhotoRow>(`SELECT id, owner_id, purpose, width, height, variants, status FROM attachments WHERE id = ANY($1::uuid[])`, [ids]) : []).map((p) => [p.id, p]),
  );
  const [art, template] = await Promise.all([
    card?.type_id ? picturesFor("card_type", [card.type_id]).then((m) => m.get(card.type_id!)) : undefined,
    // The physical card's design (dashboard "Card Design"); free card types have none
    card?.plan
      ? queryOne<{ version: number; layout: { canvas: unknown; front: unknown; back: unknown } }>(
          `SELECT c.version, c.layout FROM card_templates c JOIN card_types t ON t.key = c.card_type_key WHERE c.card_type_key = $1 AND NOT t.is_free`,
          [card.plan],
        )
      : null,
  ]);
  const defaultFrontUrl = pictureUrl(art?.card_front ?? null) ?? art?.card_front?.large ?? null;
  const defaultBackUrl = pictureUrl(art?.card_back ?? null) ?? art?.card_back?.large ?? null;
  const side = (photoId: string | null | undefined, crop: Crop | null | undefined) => {
    const photo = photoId ? photos.get(photoId) : undefined;
    if (!photo || !crop) return null;
    return {
      photoId: photo.id,
      url: signedUrl(req, photo.id, "original"),
      previewUrl: signedUrl(req, photo.id, "preview"),
      width: photo.width,
      height: photo.height,
      /** The visible part, as fractions of the photo: { x, y, w, h } */
      crop,
      /** Under ~1000 px across the visible part: may print blurry */
      lowResolution: crop.w * photo.width < PRINT_MIN_WIDTH,
    };
  };
  const end = card?.membership_end ? card.membership_end.split("-") : null;
  return {
    /** The member's own photo on the front, or null: show `defaultFrontUrl` */
    front: side(design?.front_photo_id, design?.front_crop),
    /** The member's own photo on the back, or null: show `defaultBackUrl` */
    back: side(design?.back_photo_id, design?.back_crop),
    /** The card type's default artwork (null until the admin uploads it) */
    defaultFrontUrl,
    defaultBackUrl,
    /** What to draw on the card (always current) */
    holderName: card?.name ?? "",
    cardNumber: card?.card_number ?? null,
    cardNumberDisplay: formatCardNumber(card?.card_number ?? null),
    /** "MM/YY"; null when the card has no end date (e.g. the Free card) */
    validThru: end ? `${end[1]}/${end[0].slice(2)}` : null,
    cardType: card?.plan ?? null,
    cardTypeName: (locale === "ar" ? card?.type_ar || card?.type_en : card?.type_en) ?? null,
    /** The QR on the back: the member's card QR (never the card number) */
    qr: card?.token ? cardQr(card.token) : null,
    updatedAt: design?.updated_at.toISOString() ?? null,
    /**
     * How to draw the card (set in the dashboard's Card Design), or null for a card type without a
     * physical card (Free). frontUrl / backUrl: the default artwork (the member's own photo, when set,
     * replaces it on that side). layout: positions and styles on an 816 x 514 card, scaled by the app;
     * expiry is left out when validThru is null. `version` changes when the layout or artwork changes.
     */
    template: template
      ? {
          cardType: card!.plan,
          version: template.version,
          // Round the card's corners by this much (card pixels, scaled like the layout: 4.2% of the width)
          cornerRadius: CORNER_RADIUS,
          // The sharpest copy (about 1600 px wide) for the card
          frontUrl: art?.card_front?.large ?? defaultFrontUrl,
          backUrl: art?.card_back?.large ?? defaultBackUrl,
          // The fixed details (logo, labels, the back's texts) as a transparent picture per side: drawn over the
          // background (frontUrl / backUrl, or the member's own photo) and under the member's details; null: none
          frontOverlayUrl: art?.card_front_overlay?.large ?? art?.card_front_overlay?.medium ?? null,
          backOverlayUrl: art?.card_back_overlay?.large ?? art?.card_back_overlay?.medium ?? null,
          // In the documented order (the database keeps JSON keys in its own order)
          layout: { canvas: template.layout.canvas, front: template.layout.front, back: template.layout.back },
        }
      : null,
  };
}

function checkCrop(crop: Crop, photo: PhotoRow, label: Side) {
  const bad = (message: string) => new AppError("CROP_INVALID", `${label}: ${message}`);
  if (crop.x + crop.w > 1.0001 || crop.y + crop.h > 1.0001) throw bad("the crop goes outside the photo");
  const aspect = (crop.w * photo.width) / (crop.h * photo.height);
  if (Math.abs(aspect / CARD_ASPECT - 1) > ASPECT_TOLERANCE) throw bad("the crop must have the card's shape (about 1.59 : 1)");
}

async function saveDesign(memberId: string, body: z.infer<typeof designBody>) {
  const wanted = [body.front?.photoId, body.back?.photoId].filter(Boolean) as string[];
  const photos = new Map(
    (wanted.length
      ? await queryRows<PhotoRow>(
          `SELECT id, owner_id, purpose, width, height, variants, status FROM attachments
           WHERE id = ANY($1::uuid[]) AND owner_type = 'member' AND owner_id = $2 AND purpose IN ('card_front', 'card_back')`,
          [wanted, memberId],
        )
      : []
    ).map((p) => [p.id, p]),
  );
  for (const [label, value] of [
    ["front", body.front],
    ["back", body.back],
  ] as const) {
    if (!value) continue;
    const photo = photos.get(value.photoId);
    if (!photo || photo.status !== "active") throw new AppError("PHOTO_NOT_FOUND", `${label}: upload the photo again`);
    checkCrop(value.crop, photo, label);
  }
  await withTransaction(async (tx) => {
    const { rows } = await tx.query<{ front_photo_id: string | null; back_photo_id: string | null }>(
      `SELECT front_photo_id, back_photo_id FROM member_card_designs WHERE member_id = $1 FOR UPDATE`,
      [memberId],
    );
    await tx.query(
      `INSERT INTO member_card_designs (member_id, front_photo_id, front_crop, back_photo_id, back_crop) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (member_id) DO UPDATE SET front_photo_id = EXCLUDED.front_photo_id, front_crop = EXCLUDED.front_crop,
         back_photo_id = EXCLUDED.back_photo_id, back_crop = EXCLUDED.back_crop`,
      [
        memberId,
        body.front?.photoId ?? null,
        body.front ? JSON.stringify(body.front.crop) : null,
        body.back?.photoId ?? null,
        body.back ? JSON.stringify(body.back.crop) : null,
      ],
    );
    // Photos no longer on the card are marked removed (kept, never deleted)
    const before = [rows[0]?.front_photo_id, rows[0]?.back_photo_id].filter(Boolean) as string[];
    const dropped = before.filter((id) => !wanted.includes(id));
    if (dropped.length) {
      await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE id = ANY($1::uuid[]) AND status = 'active'`, [dropped]);
    }
  });
}

// ---------------------------------------------------------------- routes

// GET /api/v1/profile/card-design  (signed in) -> everything to draw both sides of the member's card
export const get = route(async ({ req, member, locale }) => ok(await presentDesign(member.id, req, locale)), { empty: null });

// POST /api/v1/profile/card-design/photos  (signed in, multipart: side = front|back, file) -> 201 { photoId, side, url, previewUrl, width, height }
// Stores the photo only; the card changes when the design is saved (PUT).
export const upload = route(async ({ req, member }) => created(await uploadPhoto(member.id, req)));

// PUT /api/v1/profile/card-design  (signed in) { front: { photoId, crop } | null, back: { photoId, crop } | null } -> the design
// Saves both sides at once ("Save Changes"); null = the card type's default artwork on that side.
export const save = route(async ({ req, member, locale }) => {
  await saveDesign(member.id, await parseBody(req, designBody));
  return ok(await presentDesign(member.id, req, locale));
});

// DELETE /api/v1/profile/card-design  (signed in) -> the design with both sides back to the default ("Reset")
export const reset = route(async ({ req, member, locale }) => {
  await saveDesign(member.id, { front: null, back: null });
  return ok(await presentDesign(member.id, req, locale));
});
