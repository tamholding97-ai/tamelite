import QRCode from "qrcode";
import { CARD_HEIGHT, CARD_WIDTH, DEFAULT_LAYOUT, groupDigits } from "@/features/card-design/components/card-preview";

// A member's whole card as one file: the front above the back, each side drawn like CardFace draws it
// (artwork or their own photo, the overlay, their name / number / expiry or their QR, at the Card Design
// positions). SVG (vector, the page's fonts embedded), PNG (3x, transparent around the card) or PDF (one
// page, the card at its real size: 85.6 x 54 mm a side).

const PAD = 40;
const GAP = 40;
const SHEET = { width: CARD_WIDTH + 2 * PAD, height: 2 * CARD_HEIGHT + GAP + 2 * PAD };
// The card's rounded corner (CARD_ROUNDED: 4.2% of the width, 6.67% of the height)
const RX = CARD_WIDTH * 0.042;
const RY = CARD_HEIGHT * 0.0667;
const PNG_SCALE = 3;
const PDF_SCALE = 4;
// A side is 85.6 mm wide: points per card unit (72 points an inch)
const PT = ((85.6 / 25.4) * 72) / CARD_WIDTH;

const num = (value, fallback = 0) => {
  const n = Number(value);
  return value === "" || value === null || value === undefined || !Number.isFinite(n) ? fallback : n;
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A picture as a data URL and a decoded image (its natural size, and for drawing on a canvas). */
async function loadPicture(url) {
  if (!url) return null;
  // Not from the browser's cache: a copy cached when an <img> showed it (no CORS) can't be read here
  const res = await fetch(url, { mode: "cors", credentials: "omit", cache: "no-store" });
  if (!res.ok) throw new Error(`Picture ${res.status}`);
  const blob = await res.blob();
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  return { dataUrl, img, width: img.naturalWidth, height: img.naturalHeight };
}

/** The page font (as the card on screen uses it), for measuring and drawing the texts. */
const pageFont = () => getComputedStyle(document.body).fontFamily;
const fontOf = (style) => `${num(style.fontWeight, 400)} ${num(style.fontSize, 12)}px ${pageFont()}`;

let measurer;
function measure(text, style) {
  measurer ??= document.createElement("canvas").getContext("2d");
  measurer.font = fontOf(style);
  const m = measurer.measureText(text);
  const size = num(style.fontSize, 12);
  return {
    width: m.width + num(style.letterSpacing) * text.length,
    ascent: m.fontBoundingBoxAscent ?? size * 0.92,
    descent: m.fontBoundingBoxDescent ?? size * 0.28,
  };
}

/** A text as CardFace places it: its line box (line height 1.2) starts at y; cut with "…" past maxWidth. */
function placeText(text, style, maxWidth) {
  let shown = text;
  if (maxWidth && measure(shown, style).width > maxWidth) {
    while (shown.length > 1 && measure(`${shown}…`, style).width > maxWidth) shown = shown.slice(0, -1);
    shown = `${shown.trimEnd()}…`;
  }
  const { ascent, descent } = measure(shown, style);
  const size = num(style.fontSize, 12);
  return { text: shown, x: num(style.x), baseline: num(style.y) + (size * 1.2 - (ascent + descent)) / 2 + ascent, style };
}

/** What a side is made of, back to front, on an 816 x 514 card. */
function sideParts(side, data) {
  const { card, layout, pictures, qr } = data;
  const parts = [{ kind: "fill", color: card.cardColor ?? "#11718C" }];
  const photo = pictures.photos[side];
  const crop = card.photos[side]?.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const window = layout[side]?.photoWindow ?? null;
  if (photo && !window) {
    // Their photo fills the side, framed as they cropped it
    parts.push({ kind: "image", pic: photo, x: (-crop.x / crop.w) * CARD_WIDTH, y: (-crop.y / crop.h) * CARD_HEIGHT, w: CARD_WIDTH / crop.w, h: CARD_HEIGHT / crop.h });
  } else if (pictures.artwork[side]) {
    // The artwork covering the card
    const a = pictures.artwork[side];
    const s = Math.max(CARD_WIDTH / a.width, CARD_HEIGHT / a.height);
    parts.push({ kind: "image", pic: a, x: (CARD_WIDTH - a.width * s) / 2, y: (CARD_HEIGHT - a.height * s) / 2, w: a.width * s, h: a.height * s });
  }
  if (photo && window) {
    // Their photo covering the window, centred, inside its rounded corners
    const width = num(window.width, 100);
    const height = num(window.height, 100);
    const aspect = CARD_WIDTH / CARD_HEIGHT;
    const inner = width / height > aspect ? { w: width, h: width / aspect } : { w: height * aspect, h: height };
    const left = num(window.x) + (width - inner.w) / 2;
    const top = num(window.y) + (height - inner.h) / 2;
    parts.push({
      kind: "image",
      pic: photo,
      x: left + (-crop.x / crop.w) * inner.w,
      y: top + (-crop.y / crop.h) * inner.h,
      w: inner.w / crop.w,
      h: inner.h / crop.h,
      clip: { x: num(window.x), y: num(window.y), w: width, h: height, r: num(window.cornerRadius) },
    });
  }
  if (pictures.overlays[side]) parts.push({ kind: "image", pic: pictures.overlays[side], x: 0, y: 0, w: CARD_WIDTH, h: CARD_HEIGHT });
  if (side === "front") {
    const f = layout.front;
    const name = f.holderName.uppercase ? card.holderName.toUpperCase() : card.holderName;
    parts.push({ kind: "text", ...placeText(name, f.holderName, f.holderName.maxWidth === "" ? null : num(f.holderName.maxWidth, 0) || null) });
    if (card.cardNumber) parts.push({ kind: "text", ...placeText(groupDigits(card.cardNumber, f.cardNumber.groupBy), f.cardNumber) });
    if (card.validThru) parts.push({ kind: "text", ...placeText(card.validThru, f.expiry) });
  } else if (qr) {
    const q = layout.back.qr;
    const size = num(q.size, 100);
    const padding = num(q.padding);
    parts.push({ kind: "qr", x: num(q.x), y: num(q.y), size, padding, inner: Math.max(10, size - 2 * padding), r: num(q.cornerRadius), background: q.background, value: qr });
  }
  return parts;
}

/** Everything the file needs: the pictures loaded, the QR's value, the layout. */
async function prepare(card, qrValue) {
  const sides = ["front", "back"];
  const load = (urls) => Promise.all(sides.map((s) => loadPicture(urls[s]))).then(([front, back]) => ({ front, back }));
  const [artwork, overlays, photos] = await Promise.all([load(card.artwork), load(card.overlays ?? {}), load({ front: card.photos.front?.url, back: card.photos.back?.url })]);
  await document.fonts.ready;
  const layout = card.template?.layout ?? DEFAULT_LAYOUT;
  // The texts' font (its weights) loaded before measuring
  await Promise.all(Object.values(layout.front).filter((s) => s && typeof s === "object" && "fontSize" in s).map((s) => document.fonts.load(fontOf(s), card.holderName)));
  const data = { card, layout, pictures: { artwork, overlays, photos }, qr: qrValue };
  return { front: sideParts("front", data), back: sideParts("back", data) };
}

// The 135deg gradient CardFace uses without artwork, as a line across the card
function gradientLine() {
  const half = ((CARD_WIDTH + CARD_HEIGHT) * Math.SQRT1_2) / 2;
  const d = Math.SQRT1_2 * half;
  return { x1: CARD_WIDTH / 2 - d, y1: CARD_HEIGHT / 2 - d, x2: CARD_WIDTH / 2 + d, y2: CARD_HEIGHT / 2 + d };
}

function roundedRect(ctx, x, y, w, h, rx, ry = rx) {
  ctx.beginPath();
  ctx.moveTo(x + rx, y);
  ctx.lineTo(x + w - rx, y);
  ctx.ellipse(x + w - rx, y + ry, rx, ry, 0, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - ry);
  ctx.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, Math.PI / 2);
  ctx.lineTo(x + rx, y + h);
  ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + ry);
  ctx.ellipse(x + rx, y + ry, rx, ry, 0, Math.PI, (3 * Math.PI) / 2);
  ctx.closePath();
}

async function drawSide(ctx, parts) {
  ctx.save();
  roundedRect(ctx, 0, 0, CARD_WIDTH, CARD_HEIGHT, RX, RY);
  ctx.clip();
  for (const p of parts) {
    if (p.kind === "fill") {
      const g = gradientLine();
      const gradient = ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2);
      gradient.addColorStop(0, p.color);
      gradient.addColorStop(0.45, `${p.color}cc`);
      gradient.addColorStop(1, "#0b1b22");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    } else if (p.kind === "image") {
      ctx.save();
      if (p.clip) {
        roundedRect(ctx, p.clip.x, p.clip.y, p.clip.w, p.clip.h, p.clip.r);
        ctx.clip();
      }
      ctx.drawImage(p.pic.img, p.x, p.y, p.w, p.h);
      ctx.restore();
    } else if (p.kind === "text") {
      ctx.font = fontOf(p.style);
      ctx.fillStyle = p.style.color;
      ctx.textBaseline = "alphabetic";
      const spacing = num(p.style.letterSpacing);
      if ("letterSpacing" in ctx) {
        ctx.letterSpacing = `${spacing}px`;
        ctx.fillText(p.text, p.x, p.baseline);
        ctx.letterSpacing = "0px";
      } else {
        let x = p.x;
        for (const ch of p.text) {
          ctx.fillText(ch, x, p.baseline);
          x += ctx.measureText(ch).width + spacing;
        }
      }
    } else if (p.kind === "qr") {
      ctx.fillStyle = p.background;
      roundedRect(ctx, p.x, p.y, p.size, p.size, p.r);
      ctx.fill();
      const qrImage = new Image();
      qrImage.src = await QRCode.toDataURL(p.value, { width: Math.round(p.inner * 6), margin: 0, errorCorrectionLevel: "M" });
      await qrImage.decode();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qrImage, p.x + p.padding, p.y + p.padding, p.inner, p.inner);
      ctx.imageSmoothingEnabled = true;
    }
  }
  ctx.restore();
}

async function toCanvas(sides, scale, background) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(SHEET.width * scale);
  canvas.height = Math.round(SHEET.height * scale);
  const ctx = canvas.getContext("2d");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.scale(scale, scale);
  for (const [i, side] of ["front", "back"].entries()) {
    ctx.save();
    ctx.translate(PAD, PAD + i * (CARD_HEIGHT + GAP));
    await drawSide(ctx, sides[side]);
    ctx.restore();
  }
  return canvas;
}

const canvasBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the picture"))), type, quality));

/** The page's @font-face rules for the card's font, with their files embedded (the SVG looks the same anywhere). */
async function embeddedFonts() {
  const families = pageFont()
    .split(",")
    .map((f) => f.trim().replace(/^["']|["']$/g, ""));
  const rules = [];
  for (const sheet of document.styleSheets) {
    let list;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of list) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const family = rule.style.getPropertyValue("font-family").trim().replace(/^["']|["']$/g, "");
      if (!families.includes(family)) continue;
      const src = rule.style.getPropertyValue("src").match(/url\(["']?([^"')]+)["']?\)/)?.[1];
      if (!src) continue;
      try {
        const file = await loadFontFile(new URL(src, sheet.href ?? location.href).href);
        const descriptors = ["font-style", "font-weight", "unicode-range"]
          .map((p) => [p, rule.style.getPropertyValue(p)])
          .filter(([, v]) => v)
          .map(([p, v]) => `${p}:${v};`)
          .join("");
        rules.push(`@font-face{font-family:"${family}";src:url(${file}) format("woff2");${descriptors}}`);
      } catch {
        // Without it, the viewer's own font is used for that part
      }
    }
  }
  return rules.join("");
}

async function loadFontFile(url) {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.replace(/^data:[^;]*/, "data:font/woff2"));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function toSvg(sides) {
  const g = gradientLine();
  const defs = [];
  const body = [];
  let id = 0;
  for (const [i, side] of ["front", "back"].entries()) {
    const clip = `card${i}`;
    defs.push(`<clipPath id="${clip}"><rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="${RX}" ry="${RY}"/></clipPath>`);
    const items = [];
    for (const p of sides[side]) {
      if (p.kind === "fill") {
        const grad = `fill${i}`;
        defs.push(
          `<linearGradient id="${grad}" gradientUnits="userSpaceOnUse" x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}"><stop offset="0" stop-color="${esc(p.color)}"/><stop offset="0.45" stop-color="${esc(p.color)}" stop-opacity="0.8"/><stop offset="1" stop-color="#0b1b22"/></linearGradient>`,
        );
        items.push(`<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#${grad})"/>`);
      } else if (p.kind === "image") {
        let clipAttr = "";
        if (p.clip) {
          const c = `window${id++}`;
          defs.push(`<clipPath id="${c}"><rect x="${p.clip.x}" y="${p.clip.y}" width="${p.clip.w}" height="${p.clip.h}" rx="${p.clip.r}"/></clipPath>`);
          clipAttr = ` clip-path="url(#${c})"`;
        }
        items.push(`<image x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" preserveAspectRatio="none" href="${p.pic.dataUrl}"${clipAttr}/>`);
      } else if (p.kind === "text") {
        const s = p.style;
        items.push(
          `<text x="${p.x}" y="${p.baseline}" font-family="${esc(pageFont())}" font-size="${num(s.fontSize, 12)}" font-weight="${num(s.fontWeight, 400)}" letter-spacing="${num(s.letterSpacing)}" fill="${esc(s.color)}" xml:space="preserve">${esc(p.text)}</text>`,
        );
      } else if (p.kind === "qr") {
        const code = await QRCode.toString(p.value, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
        const inner = code.replace(/<\?xml[^>]*>/, "").replace("<svg ", `<svg x="${p.x + p.padding}" y="${p.y + p.padding}" width="${p.inner}" height="${p.inner}" `);
        items.push(`<rect x="${p.x}" y="${p.y}" width="${p.size}" height="${p.size}" rx="${p.r}" fill="${esc(p.background)}"/>${inner}`);
      }
    }
    body.push(`<g transform="translate(${PAD} ${PAD + i * (CARD_HEIGHT + GAP)})"><g clip-path="url(#${clip})">${items.join("")}</g></g>`);
  }
  const fonts = await embeddedFonts();
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET.width}" height="${SHEET.height}" viewBox="0 0 ${SHEET.width} ${SHEET.height}">
<defs>${fonts ? `<style>${fonts}</style>` : ""}${defs.join("")}</defs>
${body.join("\n")}
</svg>`;
  return new Blob([svg], { type: "image/svg+xml" });
}

/** One page with the picture (a JPEG) filling it, sized in points. */
async function toPdf(sides) {
  const canvas = await toCanvas(sides, PDF_SCALE, "#ffffff");
  const jpeg = new Uint8Array(await (await canvasBlob(canvas, "image/jpeg", 0.92)).arrayBuffer());
  const w = +(SHEET.width * PT).toFixed(2);
  const h = +(SHEET.height * PT).toFixed(2);
  const enc = new TextEncoder();
  const content = `q ${w} 0 0 ${h} 0 0 cm /Card Do Q`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Card 4 0 R >> >> /Contents 5 0 R >>`,
    [`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream"],
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  const chunks = [enc.encode("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")];
  let length = chunks[0].length;
  const offsets = [];
  const add = (part) => {
    const bytes = typeof part === "string" ? enc.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  objects.forEach((object, i) => {
    offsets.push(length);
    add(`${i + 1} 0 obj\n`);
    for (const part of Array.isArray(object) ? object : [object]) add(part);
    add("\nendobj\n");
  });
  const xref = length;
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: "application/pdf" });
}

/**
 * Downloads the member's card (`card`: GET /members/:id/card, `qrValue`: their QR's value or null) as
 * "svg" | "png" | "pdf", named after their card number (or name).
 */
export async function downloadMemberCard({ card, qrValue, format }) {
  const sides = await prepare(card, qrValue);
  const blob = format === "svg" ? await toSvg(sides) : format === "pdf" ? await toPdf(sides) : await canvasBlob(await toCanvas(sides, PNG_SCALE), "image/png");
  const base = (card.cardNumber ?? card.holderName).replace(/[^\p{L}\p{N}_-]+/gu, "-");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `card-${base}.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
