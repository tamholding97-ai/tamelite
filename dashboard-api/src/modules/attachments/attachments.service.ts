import { randomUUID } from "node:crypto";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { splitCardSvg } from "@/lib/card-svg";
import { MAX_UPLOAD_BYTES, processImage, type ProcessedImage } from "@/lib/images";
import { mediaUrl, putObject, storageDriver } from "@/lib/storage";
import { requirePermission } from "@/middleware/auth.middleware";
import type { AuthUser } from "@/modules/auth/auth.types";
import { isUuid } from "@/utils/validation";
import {
  countActive,
  findActive,
  insertAttachment,
  listActiveFor,
  markRemoved,
  ownerExists,
  removeCurrentSingle,
  type AttachmentRow,
  type OwnerType,
  type Purpose,
} from "./attachments.repository";

// Pictures of categories (cover), offers (cover + gallery) and partners (logo + cover), and a
// partner's menu (a PDF or a picture). Files go to storage (lib/storage), one row per file in
// `attachments`. Nothing is deleted: a replaced or removed file is marked removed.

const ALLOWED: Record<OwnerType, Purpose[]> = {
  category: ["cover"],
  offer: ["cover", "gallery"],
  partner: ["logo", "cover", "menu"],
  // Its own logo; without one the app shows the partner's
  branch: ["logo"],
  // The card type's default card artwork, front and back (when a member hasn't put their own photo), and the
  // overlays: its fixed details as a transparent picture per side, drawn over the artwork or the member's photo
  card_type: ["card_front", "card_back", "card_front_overlay", "card_back_overlay"],
  // A partner promotion's picture (the banner the app shows)
  promotion: ["cover"],
  // A popular location's picture (optional)
  location: ["cover"],
};
const PERMISSION: Record<OwnerType, string> = {
  category: "categories.manage",
  offer: "offers.manage",
  partner: "partners.manage",
  branch: "partners.manage",
  card_type: "cardTypes.manage",
  promotion: "promotions.manage",
  location: "locations.manage",
};
const MAX_GALLERY = 10;
const PDF = "application/pdf";
const FOLDER: Record<OwnerType, string> = { category: "categories", offer: "offers", partner: "partners", branch: "branches", card_type: "card-types", promotion: "promotions", location: "locations" };

export function presentAttachment(row: AttachmentRow) {
  const url = (name: string) => (row.variants[name] ? mediaUrl(row.variants[name].key) : null);
  const isPdf = row.mime_type === PDF;
  return {
    id: row.id,
    purpose: row.purpose,
    /** "image/webp", or "application/pdf" for a menu uploaded as a PDF */
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    originalName: row.original_name,
    /** The file to open: the PDF, or the largest picture */
    url: isPdf ? mediaUrl(row.storage_key) : url("large") ?? url("medium") ?? url("small"),
    /** WebP: small (400 px wide), medium (900), large (1600); never larger than the upload. null for a PDF */
    urls: isPdf ? null : { small: url("small"), medium: url("medium"), large: url("large") },
  };
}

export type Picture = ReturnType<typeof presentAttachment>;
export type Pictures = {
  cover: Picture | null;
  logo: Picture | null;
  menu: Picture | null;
  gallery: Picture[];
  card_front: Picture | null;
  card_back: Picture | null;
  card_front_overlay: Picture | null;
  card_back_overlay: Picture | null;
};

/** Pictures of many owners at once: ownerId -> { cover, logo, gallery }. */
export async function picturesFor(ownerType: OwnerType, ownerIds: string[]) {
  const rows = await listActiveFor(ownerType, ownerIds);
  const out = new Map<string, Pictures>();
  for (const id of ownerIds) out.set(id, { cover: null, logo: null, menu: null, gallery: [], card_front: null, card_back: null, card_front_overlay: null, card_back_overlay: null });
  for (const row of rows) {
    const entry = out.get(row.owner_id);
    if (!entry) continue;
    if (row.purpose === "gallery") entry.gallery.push(presentAttachment(row));
    else entry[row.purpose] = presentAttachment(row);
  }
  return out;
}

export async function uploadAttachment(form: FormData, user: AuthUser) {
  const ownerType = String(form.get("ownerType") ?? "") as OwnerType;
  const ownerId = String(form.get("ownerId") ?? "");
  const purpose = String(form.get("purpose") ?? "") as Purpose;
  const file = form.get("file");
  if (!Object.hasOwn(ALLOWED, ownerType)) throw new AppError("VALIDATION_ERROR", "ownerType: category, offer, partner, branch, card_type, promotion or location");
  if (!ALLOWED[ownerType].includes(purpose)) throw new AppError("VALIDATION_ERROR", `purpose: ${ALLOWED[ownerType].join(" or ")}`);
  requirePermission(user, PERMISSION[ownerType]);
  if (!isUuid(ownerId) || !(await ownerExists(ownerType, ownerId))) {
    throw new AppError("ATTACHMENT_OWNER_NOT_FOUND", "What this picture is for doesn't exist anymore");
  }
  if (!(file instanceof File) || file.size === 0) throw new AppError("FILE_REQUIRED", purpose === "menu" ? "Choose the menu file" : "Choose a picture");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError("FILE_TOO_LARGE", purpose === "menu" ? "The file is too big. The limit is 10 MB." : "The picture is too big. The limit is 10 MB.");
  }
  if (purpose === "gallery" && (await countActive(ownerType, ownerId, purpose)) >= MAX_GALLERY) {
    throw new AppError("GALLERY_FULL", `Up to ${MAX_GALLERY} pictures. Remove one first.`);
  }

  const body = Buffer.from(await file.arrayBuffer());
  // A menu can be a PDF (checked by its content, kept as it is); everything else is a picture
  const pdf = purpose === "menu" && body.subarray(0, 5).toString("latin1") === "%PDF-";
  const image = pdf
    ? null
    : await processImage(body).catch((error) => {
        if (purpose === "menu" && error instanceof AppError && error.code === "FILE_NOT_IMAGE") {
          throw new AppError("FILE_NOT_MENU", "Upload the menu as a PDF or a picture (JPG, PNG or WebP).");
        }
        throw error;
      });
  const stored = await storeFile(ownerType, image ?? body);
  const row = await withTransaction(async (tx) => {
    if (purpose !== "gallery") await removeCurrentSingle(ownerType, ownerId, purpose, user.id, tx);
    return insertAttachment({ ...stored, ownerId, purpose, originalName: file.name.slice(0, 255), sizeBytes: file.size }, user.id, tx);
  });
  return presentAttachment(row!);
}

/** Puts a processed picture (its WebP widths) or a PDF in storage; the attachment row is still to insert. */
async function storeFile(ownerType: OwnerType, file: ProcessedImage | Buffer) {
  const id = randomUUID();
  const now = new Date();
  let storageKey = `${FOLDER[ownerType]}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  const variants: AttachmentRow["variants"] = {};
  const pdf = Buffer.isBuffer(file);
  if (pdf) {
    storageKey = `${storageKey}.pdf`;
    await putObject(storageKey, file);
  } else {
    for (const v of file.variants) {
      const key = `${storageKey}-${v.name}.webp`;
      await putObject(key, v.body);
      variants[v.name] = { key, width: v.width, height: v.height };
    }
  }
  return {
    id,
    ownerType,
    mimeType: pdf ? PDF : "image/webp",
    width: pdf ? null : file.width,
    height: pdf ? null : file.height,
    storage: storageDriver(),
    storageKey,
    variants,
  };
}

// A card side as one SVG with a "background" and a "details" layer (lib/card-svg): saved as the side's
// artwork and overlay together, both replaced. Without a "details" layer the side has no overlay.
export async function uploadCardSvg(form: FormData, user: AuthUser) {
  requirePermission(user, PERMISSION.card_type);
  const ownerId = String(form.get("cardTypeId") ?? "");
  const side = String(form.get("side") ?? "");
  const file = form.get("file");
  if (side !== "front" && side !== "back") throw new AppError("VALIDATION_ERROR", "side: front or back");
  if (!isUuid(ownerId) || !(await ownerExists("card_type", ownerId))) {
    throw new AppError("ATTACHMENT_OWNER_NOT_FOUND", "What this picture is for doesn't exist anymore");
  }
  if (!(file instanceof File) || file.size === 0) throw new AppError("FILE_REQUIRED", "Choose the SVG file");
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError("FILE_TOO_LARGE", "The file is too big. The limit is 10 MB.");

  const layers = await splitCardSvg(Buffer.from(await file.arrayBuffer()));
  const artwork = await storeFile("card_type", await processImage(layers.artwork));
  const overlay = layers.overlay ? await storeFile("card_type", await processImage(layers.overlay)) : null;
  const artworkPurpose: Purpose = side === "front" ? "card_front" : "card_back";
  const overlayPurpose: Purpose = side === "front" ? "card_front_overlay" : "card_back_overlay";
  // Both rows keep the SVG's name (Card Design opens the side in SVG mode) and size
  const named = { ownerId, originalName: file.name.slice(0, 255), sizeBytes: file.size };
  const rows = await withTransaction(async (tx) => {
    await removeCurrentSingle("card_type", ownerId, artworkPurpose, user.id, tx);
    await removeCurrentSingle("card_type", ownerId, overlayPurpose, user.id, tx);
    const a = await insertAttachment({ ...artwork, ...named, purpose: artworkPurpose }, user.id, tx);
    const o = overlay ? await insertAttachment({ ...overlay, ...named, purpose: overlayPurpose }, user.id, tx) : null;
    return { artwork: a!, overlay: o };
  });
  return { side, artwork: presentAttachment(rows.artwork), overlay: rows.overlay ? presentAttachment(rows.overlay) : null };
}

export async function removeAttachment(id: string, user: AuthUser) {
  const row = isUuid(id) ? await findActive(id) : null;
  if (!row) throw new AppError("ATTACHMENT_NOT_FOUND", "This picture was already removed");
  requirePermission(user, PERMISSION[row.owner_type]);
  await markRemoved(id, user.id);
  return { id, removed: true };
}
