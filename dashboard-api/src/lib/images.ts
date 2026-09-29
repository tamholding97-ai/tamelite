import sharp from "sharp";
import { AppError } from "@/lib/errors";

// Uploaded pictures are checked by reading them (not by their name or type), turned the right way
// up, stripped of their metadata (location etc.) and saved as WebP in three widths. Smaller pictures
// are never enlarged.

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ACCEPTED = new Set(["jpeg", "png", "webp", "avif", "heif", "gif"]);
const MAX_PIXELS = 40_000_000;

export const VARIANTS = { small: 400, medium: 900, large: 1600 } as const;
export type VariantName = keyof typeof VARIANTS;

export interface ProcessedImage {
  width: number;
  height: number;
  variants: { name: VariantName; body: Buffer; width: number; height: number }[];
}

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const meta = await sharp(input, { limitInputPixels: MAX_PIXELS })
    .metadata()
    .catch(() => {
      throw new AppError("FILE_NOT_IMAGE", "This file isn't a picture we can use. Upload a JPG, PNG or WebP.");
    });
  if (!meta.format || !ACCEPTED.has(meta.format) || !meta.width || !meta.height) {
    throw new AppError("FILE_NOT_IMAGE", "This file isn't a picture we can use. Upload a JPG, PNG or WebP.");
  }
  // Width and height as shown (after turning it the right way up)
  const turned = (meta.orientation ?? 1) >= 5;
  const width = turned ? meta.height : meta.width;
  const height = turned ? meta.width : meta.height;
  if (width < 200 || height < 200) throw new AppError("IMAGE_TOO_SMALL", "The picture is too small. Use one at least 200 × 200 pixels.");

  const variants = await Promise.all(
    (Object.entries(VARIANTS) as [VariantName, number][]).map(async ([name, maxWidth]) => {
      const { data, info } = await sharp(input, { limitInputPixels: MAX_PIXELS, animated: false })
        .rotate()
        .resize({ width: maxWidth, withoutEnlargement: true })
        .webp({ quality: name === "small" ? 75 : 80 })
        .toBuffer({ resolveWithObject: true });
      return { name, body: data, width: info.width, height: info.height };
    }),
  );
  return { width, height, variants };
}
