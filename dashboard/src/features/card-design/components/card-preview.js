"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

// One side of the card as the app draws it: the artwork as the background, and the layout's text / QR
// at their positions on an 816 x 514 card, scaled to the box. Always left to right (it's the card).

export const CARD_WIDTH = 816;
export const CARD_HEIGHT = 514;
// The card's rounded corner as the designs draw it (36 on an 856 x 540 card), as a share of the width
// and height so it's the same at any size
export const CARD_ROUNDED = "rounded-[4.2%/6.67%]";

const SAMPLE = { name: "Ahmed Al-Mansouri", number: "901000000017", expiry: "12/27", qr: "https://tamelite.com/m/SAMPLE-CARD" };

const num = (value, fallback = 0) => {
  const n = Number(value);
  return value === "" || value === null || value === undefined || !Number.isFinite(n) ? fallback : n;
};

/** "901000000017" in groups of 4 -> "9010 0000 0017"; 0 = no spaces. */
export function groupDigits(digits, size) {
  const n = num(size);
  return n > 0 ? digits.replace(new RegExp(`(.{${n}})(?=.)`, "g"), "$1 ") : digits;
}

function useScale() {
  const ref = useRef(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / CARD_WIDTH));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, scale];
}

function textStyle(style) {
  return {
    position: "absolute",
    left: num(style.x),
    top: num(style.y),
    fontSize: num(style.fontSize, 12),
    letterSpacing: num(style.letterSpacing),
    fontWeight: num(style.fontWeight, 400),
    color: style.color,
    lineHeight: 1.2,
    whiteSpace: "nowrap",
  };
}

function Qr({ style, value, extra }) {
  const size = num(style.size, 100);
  const padding = num(style.padding);
  const inner = Math.max(10, size - 2 * padding);
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { width: Math.round(inner * 2), margin: 0, errorCorrectionLevel: "M" })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [inner, value]);
  return (
    <div
      style={{
        position: "absolute",
        left: num(style.x),
        top: num(style.y),
        width: size,
        height: size,
        padding,
        background: style.background,
        borderRadius: num(style.cornerRadius),
        ...extra?.style,
      }}
      onClick={extra?.onClick}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL */}
      {src && <img src={src} alt="" width={inner} height={inner} style={{ width: inner, height: inner, display: "block" }} />}
    </div>
  );
}

/** A member's photo (`url`, `crop`: { x, y, w, h } fractions, card-shaped) filling its box: the crop scaled up by 1 / w and moved by x / y. */
function CroppedPhoto({ url, crop }) {
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a signed link to the member's photo
    <img
      src={url}
      alt=""
      draggable={false}
      style={{ position: "absolute", left: `${(-c.x / c.w) * 100}%`, top: `${(-c.y / c.h) * 100}%`, width: `${100 / c.w}%`, height: `${100 / c.h}%`, maxWidth: "none" }}
    />
  );
}

/**
 * The photo window on a side: the member's photo inside it (covering it, centred: the photo is card-shaped,
 * the window may not be), or a placeholder box in Card Design's preview.
 */
function PhotoWindow({ box, photo, placeholder, extra }) {
  const width = num(box.width, 100);
  const height = num(box.height, 100);
  const aspect = CARD_WIDTH / CARD_HEIGHT;
  // The card-shaped photo covering the window
  const inner = width / height > aspect ? { w: width, h: width / aspect } : { w: height * aspect, h: height };
  return (
    <div
      style={{ position: "absolute", left: num(box.x), top: num(box.y), width, height, borderRadius: num(box.cornerRadius), overflow: "hidden", ...extra?.style }}
      onClick={extra?.onClick}
    >
      {photo ? (
        <div style={{ position: "absolute", left: (width - inner.w) / 2, top: (height - inner.h) / 2, width: inner.w, height: inner.h, overflow: "hidden" }}>
          <CroppedPhoto url={photo.url} crop={photo.crop} />
        </div>
      ) : (
        placeholder && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              textAlign: "center",
              padding: 12,
              fontSize: 22,
              color: "#ffffff",
              background: "repeating-linear-gradient(45deg, rgba(255,255,255,0.18) 0 14px, rgba(255,255,255,0.08) 14px 28px)",
              border: "3px dashed rgba(255,255,255,0.75)",
              borderRadius: num(box.cornerRadius),
            }}
          >
            {placeholder}
          </div>
        )
      )}
    </div>
  );
}

/**
 * One side of the card, filling its box's width (card shape). `side`: "front" | "back"; `image`: the
 * artwork's URL or null (then `background`, a CSS background, or dark); `layout`: a card layout (values
 * may be strings while typing); `sample`: { name, number, expiry, qr } to show (expiry / qr null = left
 * out). `crop`: { x, y, w, h } fractions of `image` to show (a member's own photo, framed by them).
 * `overlay`: the card type's fixed details (a transparent picture), drawn over the background and under the details.
 * `photo`: the member's own photo on this side ({ url, crop }): in the layout's photo window when the side has one
 * (the artwork stays around it), else filling the side instead of the artwork. `photoPlaceholder`: shown in an
 * empty window (Card Design's preview).
 */
export function CardFace({ side, image, crop, photo, photoPlaceholder, overlay, layout, sample = SAMPLE, background, emptyLabel, className, style, highlight, onPick }) {
  const [ref, scale] = useScale();
  const front = layout.front;
  // Card Design: the part being edited is outlined, and a click on a part picks it
  const pickable = (key) => ({
    onClick: onPick
      ? (e) => {
          e.stopPropagation();
          onPick(key);
        }
      : undefined,
    style: {
      ...(onPick ? { cursor: "pointer" } : {}),
      ...(highlight === key ? { outline: "3px dashed #ffffff", outlineOffset: 6, boxShadow: "0 0 0 9px rgba(15, 23, 42, 0.35)" } : {}),
    },
  });
  const photoWindow = layout[side]?.photoWindow ?? null;
  // Without a window, the member's photo is the whole side's background
  const fullPhoto = photo && !photoWindow ? photo : null;
  return (
    <div
      ref={ref}
      dir="ltr"
      className={className ?? `border-line relative w-full overflow-hidden border ${CARD_ROUNDED}`}
      style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}`, background: background ?? "#1d2433", ...style }}
    >
      <div style={{ width: CARD_WIDTH, height: CARD_HEIGHT, transform: `scale(${scale})`, transformOrigin: "top left", position: "relative" }}>
        {fullPhoto ? (
          <CroppedPhoto url={fullPhoto.url} crop={fullPhoto.crop} />
        ) : image ? (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
          <img
            src={image}
            alt=""
            draggable={false}
            style={
              crop
                ? // The cropped part fills the card: the photo scaled up by 1 / w and moved left / up by x / y
                  { position: "absolute", left: `${(-crop.x / crop.w) * 100}%`, top: `${(-crop.y / crop.h) * 100}%`, width: `${100 / crop.w}%`, height: `${100 / crop.h}%`, maxWidth: "none" }
                : { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }
            }
          />
        ) : (
          emptyLabel && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#ffffff80", fontSize: 28 }}>{emptyLabel}</div>
        )}
        {photoWindow && <PhotoWindow box={photoWindow} photo={photo} placeholder={photoPlaceholder} extra={pickable("photoWindow")} />}
        {overlay && (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
          <img src={overlay} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        )}
        {side === "front" ? (
          <>
            <span
              onClick={pickable("holderName").onClick}
              style={{
                ...pickable("holderName").style,
                ...textStyle(front.holderName),
                textTransform: front.holderName.uppercase ? "uppercase" : "none",
                maxWidth: front.holderName.maxWidth === "" ? undefined : num(front.holderName.maxWidth, undefined),
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {sample.name}
            </span>
            {sample.number && <span onClick={pickable("cardNumber").onClick} style={{ ...textStyle(front.cardNumber), ...pickable("cardNumber").style }}>{groupDigits(sample.number, front.cardNumber.groupBy)}</span>}
            {sample.expiry && <span onClick={pickable("expiry").onClick} style={{ ...textStyle(front.expiry), ...pickable("expiry").style }}>{sample.expiry}</span>}
          </>
        ) : (
          sample.qr && <Qr style={layout.back.qr} value={sample.qr} extra={pickable("qr")} />
        )}
      </div>
    </div>
  );
}

/** A labelled side of the card (Card Design's preview). */
export function CardPreview({ side, image, overlay, layout, label, emptyLabel, photoPlaceholder }) {
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="text-ink text-sm font-medium">{label}</figcaption>
      <CardFace side={side} image={image} overlay={overlay} layout={layout} emptyLabel={emptyLabel} photoPlaceholder={photoPlaceholder} />
    </figure>
  );
}

/** The default layout (the same as the database's), for a card type without a Card Design yet. */
export const DEFAULT_LAYOUT = {
  canvas: { width: CARD_WIDTH, height: CARD_HEIGHT },
  front: {
    holderName: { x: 60, y: 263, fontSize: 29.4, letterSpacing: 3.3, fontWeight: 600, color: "#F7ECDE", maxWidth: 560, uppercase: true },
    cardNumber: { x: 60, y: 320, fontSize: 40.8, letterSpacing: 4.9, fontWeight: 600, color: "#F7ECDE", groupBy: 4 },
    expiry: { x: 60, y: 424, fontSize: 26.1, fontWeight: 600, color: "#F7ECDE", format: "MM/YY" },
  },
  back: { qr: { x: 68, y: 155, size: 144, background: "#FFFFFF", cornerRadius: 10, padding: 12 } },
};
