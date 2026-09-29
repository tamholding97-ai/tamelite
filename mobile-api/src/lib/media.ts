import { env } from "@/config/env";
import { queryRows } from "@/lib/db";

// Pictures uploaded in the dashboard (the `attachments` table). The files are served at
// MEDIA_BASE_URL; each picture comes in three WebP widths.

export interface Picture {
  /** WebP, about 400 / 900 / 1600 pixels wide (never larger than the upload): lists use small or medium */
  small: string | null;
  medium: string | null;
  large: string | null;
  width: number | null;
  height: number | null;
}

type OwnerType = "category" | "offer" | "partner";

const mediaUrl = (key: string) => `${env().MEDIA_BASE_URL.replace(/\/$/, "")}/${key}`;

/** ownerId -> { cover, logo, gallery } for the active pictures of these owners. */
export async function picturesFor(ownerType: OwnerType, ownerIds: string[]) {
  const out = new Map<string, { cover: Picture | null; logo: Picture | null; gallery: Picture[] }>();
  for (const id of ownerIds) out.set(id, { cover: null, logo: null, gallery: [] });
  if (ownerIds.length === 0) return out;
  const rows = await queryRows<{
    owner_id: string;
    purpose: "cover" | "logo" | "gallery";
    width: number | null;
    height: number | null;
    variants: Record<string, { key: string }>;
  }>(
    `SELECT owner_id, purpose, width, height, variants FROM attachments
     WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) AND status = 'active'
     ORDER BY sort_order, created_at`,
    [ownerType, ownerIds],
  );
  for (const row of rows) {
    const url = (name: string) => (row.variants[name] ? mediaUrl(row.variants[name].key) : null);
    const picture = { small: url("small"), medium: url("medium"), large: url("large"), width: row.width, height: row.height };
    const entry = out.get(row.owner_id)!;
    if (row.purpose === "gallery") entry.gallery.push(picture);
    else entry[row.purpose] = picture;
  }
  return out;
}
