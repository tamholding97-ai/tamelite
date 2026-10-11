import { randomUUID } from "node:crypto";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { MAX_UPLOAD_BYTES, processImage } from "@/lib/images";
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
  const id = randomUUID();
  const now = new Date();
  let storageKey = `${FOLDER[ownerType]}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  const variants: AttachmentRow["variants"] = {};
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
  if (pdf) {
    storageKey = `${storageKey}.pdf`;
    await putObject(storageKey, body);
  }
  for (const v of image?.variants ?? []) {
    const key = `${storageKey}-${v.name}.webp`;
    await putObject(key, v.body);
    variants[v.name] = { key, width: v.width, height: v.height };
  }
  const row = await withTransaction(async (tx) => {
    if (purpose !== "gallery") await removeCurrentSingle(ownerType, ownerId, purpose, user.id, tx);
    return insertAttachment(
      {
        id,
        ownerType,
        ownerId,
        purpose,
        originalName: file.name.slice(0, 255),
        mimeType: pdf ? PDF : "image/webp",
        sizeBytes: file.size,
        width: image?.width ?? null,
        height: image?.height ?? null,
        storage: storageDriver(),
        storageKey,
        variants,
      },
      user.id,
      tx,
    );
  });
  return presentAttachment(row!);
}

export async function removeAttachment(id: string, user: AuthUser) {
  const row = isUuid(id) ? await findActive(id) : null;
  if (!row) throw new AppError("ATTACHMENT_NOT_FOUND", "This picture was already removed");
  requirePermission(user, PERMISSION[row.owner_type]);
  await markRemoved(id, user.id);
  return { id, removed: true };
}
