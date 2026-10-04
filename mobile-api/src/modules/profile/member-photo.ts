import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { NextRequest } from "next/server";
import { env } from "@/config/env";
import { queryOne, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { pictureUrl } from "@/lib/flat";
import { picturesFor } from "@/lib/media";
import { hitRateLimit } from "@/lib/rate-limit";

// The member's own photo, added in the app: printed on their physical card and shown to partner staff
// when they scan it (to check it's them). Checked by reading it (not by its name), turned the right
// way up, stripped of its metadata (location...) and saved as WebP in three widths, in the same
// folder as the dashboard's pictures (UPLOADS_DIR, served at MEDIA_BASE_URL). A new photo replaces
// the old one, which is kept (marked removed).

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const MIN_SIDE = 200;
const ACCEPTED = new Set(["jpeg", "png", "webp", "heif", "avif"]);
const VARIANTS = { small: 200, medium: 600, large: 1200 } as const;

const uploadsDir = () => path.resolve(env().UPLOADS_DIR || path.join(process.cwd(), "..", "uploads"));

async function save(key: string, body: Buffer) {
  const root = uploadsDir();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Invalid storage key: ${key}`);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, body);
}

const notPicture = () => new AppError("FILE_NOT_IMAGE", "This file isn't a photo we can use. Upload a JPG, PNG or HEIC photo.");

/** The member's photo URLs, or null. */
export async function memberPhoto(memberId: string) {
  const photo = (await picturesFor("member", [memberId])).get(memberId)?.photo ?? null;
  return photo ? { small: pictureUrl(photo, "small"), medium: pictureUrl(photo), large: photo.large ?? pictureUrl(photo) } : null;
}

/** POST /profile/photo (multipart/form-data, field "photo"). */
export async function uploadMemberPhoto(memberId: string, req: NextRequest) {
  if (hitRateLimit(`member-photo:${memberId}`, 10, 60 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many uploads. Please try again later.");
  const form = await req.formData().catch(() => {
    throw new AppError("VALIDATION_ERROR", "Send the photo as multipart/form-data in the field \"photo\"");
  });
  const file = form.get("photo");
  if (!file || typeof file === "string") throw new AppError("VALIDATION_ERROR", "Send the photo in the field \"photo\"");
  if (file.size === 0) throw notPicture();
  if (file.size > MAX_BYTES) throw new AppError("FILE_TOO_LARGE", "The photo must be under 8 MB");
  const input = Buffer.from(await file.arrayBuffer());

  const meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata().catch(() => {
    throw notPicture();
  });
  if (!meta.format || !ACCEPTED.has(meta.format) || !meta.width || !meta.height) throw notPicture();
  const turned = (meta.orientation ?? 1) >= 5;
  const width = turned ? meta.height : meta.width;
  const height = turned ? meta.width : meta.height;
  if (Math.min(width, height) < MIN_SIDE) throw new AppError("PHOTO_TOO_SMALL", "The photo is too small: use one at least 200 × 200 pixels");

  const id = randomUUID();
  const now = new Date();
  const base = `members/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  const variants: Record<string, { key: string; width: number; height: number }> = {};
  for (const [name, max] of Object.entries(VARIANTS)) {
    const { data, info } = await sharp(input, { limitInputPixels: MAX_PIXELS, animated: false })
      .rotate()
      .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
      .webp({ quality: name === "small" ? 75 : 82 })
      .toBuffer({ resolveWithObject: true });
    const key = `${base}-${name}.webp`;
    await save(key, data);
    variants[name] = { key, width: info.width, height: info.height };
  }

  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'member' AND owner_id = $1 AND purpose = 'photo' AND status = 'active'`,
      [memberId],
    );
    await tx.query(
      `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage_key, variants)
       VALUES ($1, 'member', $2, 'photo', $3, 'image/webp', $4, $5, $6, $7, $8)`,
      [id, memberId, (file.name || "photo").slice(0, 255), input.length, width, height, variants.large.key, JSON.stringify(variants)],
    );
  });
  return { photo: await memberPhoto(memberId) };
}

/** DELETE /profile/photo: removed from the profile and card (the file is kept, marked removed). */
export async function removeMemberPhoto(memberId: string) {
  await queryOne(
    `UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'member' AND owner_id = $1 AND purpose = 'photo' AND status = 'active'`,
    [memberId],
  );
  return { photo: null };
}
