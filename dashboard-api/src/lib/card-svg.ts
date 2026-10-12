import sharp from "sharp";
import { AppError } from "@/lib/errors";

// A card side uploaded as one SVG: the designer names two layers (groups), "background" (the artwork)
// and "details" (logo, labels, badge: the overlay). Each layer is drawn on its own, the other one
// hidden, as a PNG the card's width (then saved like any picture). Text must be converted to outlines
// (the server's fonts differ), and the file may only use pictures embedded in it.

const TARGET_WIDTH = 1632;
const MAX_PIXELS = 40_000_000;
const LAYER = /<([A-Za-z][\w:.-]*)\b[^>]*?\sid\s*=\s*["'](background|details)["'][^>]*>/gi;

const notSvg = () => new AppError("SVG_NOT_VALID", "This file isn't an SVG we can read. Export the card side from your design tool as SVG.");
const unsafe = () =>
  new AppError("SVG_UNSAFE", "The SVG has scripts or links to other files. Export it again with pictures embedded and without scripts.");

/** Refuses what a card picture never needs and the renderer shouldn't see: scripts, events, entities, outside files. */
function checkSafe(svg: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(svg)) throw unsafe();
  if (/<\s*(script|foreignObject|iframe|object|embed)\b/i.test(svg)) throw unsafe();
  if (/\son[a-z]+\s*=/i.test(svg)) throw unsafe();
  // href / xlink:href to anything but an id in the file or an embedded picture
  for (const m of svg.matchAll(/\s(?:xlink:)?href\s*=\s*["']\s*([^"']*)["']/gi)) {
    const target = m[1];
    if (!target.startsWith("#") && !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(target)) throw unsafe();
  }
  // url(...) in styles: only ids in the file (gradients, clips, filters)
  for (const m of svg.matchAll(/url\(\s*["']?([^"')]*)/gi)) if (!m[1].trim().startsWith("#")) throw unsafe();
  if (/@import/i.test(svg)) throw unsafe();
}

/** The SVG with one layer hidden: its opening tag gets display="none" (any display it had is dropped). */
function hide(svg: string, tag: { index: number; text: string }) {
  const opened = tag.text
    .replace(/\sdisplay\s*=\s*["'][^"']*["']/i, "")
    .replace(/(\sstyle\s*=\s*["'][^"']*?)display\s*:\s*[^;"']*;?/i, "$1")
    .replace(/\/?>$/, (end) => ` display="none"${end}`);
  return svg.slice(0, tag.index) + opened + svg.slice(tag.index + tag.text.length);
}

async function render(svg: string) {
  const input = Buffer.from(svg);
  const meta = await sharp(input, { limitInputPixels: MAX_PIXELS })
    .metadata()
    .catch(() => {
      throw notSvg();
    });
  if (meta.format !== "svg" || !meta.width || !meta.height) throw notSvg();
  // Drawn at the density that makes it the card's width (an SVG is 72 dpi at its own size)
  const density = Math.min(2400, Math.max(1, (72 * TARGET_WIDTH) / meta.width));
  return sharp(input, { density, limitInputPixels: MAX_PIXELS })
    .resize({ width: TARGET_WIDTH })
    .png()
    .toBuffer()
    .catch(() => {
      throw notSvg();
    });
}

/** The card side's artwork and its details (null when the SVG has no "details" layer), as PNGs. */
export async function splitCardSvg(input: Buffer) {
  const svg = input.toString("utf8").replace(/^﻿/, "");
  if (!/<svg[\s>]/i.test(svg)) throw notSvg();
  checkSafe(svg);

  const layers = new Map<string, { index: number; text: string }>();
  for (const m of svg.matchAll(LAYER)) {
    const name = m[2].toLowerCase();
    if (layers.has(name)) throw new AppError("SVG_LAYERS_INVALID", `The SVG has more than one "${name}" layer. Name one layer "background" and one "details".`);
    layers.set(name, { index: m.index!, text: m[0] });
  }
  const background = layers.get("background");
  const details = layers.get("details");
  if (!background) {
    throw new AppError("SVG_LAYERS_INVALID", 'The SVG has no layer named "background". Name the artwork layer "background" and the fixed details layer "details".');
  }
  // The artwork without the background layer's own clip (usually the card's rounded outline: the card
  // is rounded where it's shown), so it reaches the corners
  const unclipped = svg.slice(0, background.index) + background.text.replace(/\sclip-path\s*=\s*["'][^"']*["']/i, "") + svg.slice(background.index + background.text.length);
  const shift = unclipped.length - svg.length;
  const artwork = await render(details ? hide(unclipped, { ...details, index: details.index + (details.index > background.index ? shift : 0) }) : unclipped);
  const overlay = details ? await render(hide(svg, background)) : null;
  // An empty result: a layer that's empty, or one layer put inside the other (hidden with it)
  if (!(await drawsSomething(artwork))) {
    throw new AppError("SVG_LAYERS_INVALID", 'The "background" layer draws nothing. Keep "background" and "details" as two separate layers, not one inside the other.');
  }
  if (overlay && !(await drawsSomething(overlay))) {
    throw new AppError("SVG_LAYERS_INVALID", 'The "details" layer draws nothing. Keep "background" and "details" as two separate layers, not one inside the other.');
  }
  return { artwork: await fillEdges(artwork), overlay };
}

/**
 * The artwork filling the whole card shape: the card is rounded where it's shown (app, dashboard), so
 * the SVG's own rounded corners and soft edges would show as gaps there. The edges are filled by
 * stretching the artwork's colours just inside them outwards (under the artwork, which stays as drawn).
 */
async function fillEdges(png: Buffer) {
  const { width, height } = await sharp(png).metadata();
  if (!width || !height) return png;
  const inset = Math.ceil(Math.min(width, height) * 0.08);
  const backdrop = await sharp(png)
    .extract({ left: inset, top: inset, width: width - 2 * inset, height: height - 2 * inset })
    .extend({ top: inset, bottom: inset, left: inset, right: inset, extendWith: "copy" })
    .flatten({ background: "#000000" })
    .png()
    .toBuffer();
  return sharp(backdrop).composite([{ input: png }]).png().toBuffer();
}

async function drawsSomething(png: Buffer) {
  const { channels } = await sharp(png).ensureAlpha().stats();
  return channels[3].max > 0;
}
