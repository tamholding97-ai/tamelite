"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

// One side of the card as the app draws it: the artwork as the background, and the layout's text / QR
// at their positions on an 816 x 514 card, scaled to the box. Always left to right (it's the card).

export const CARD_WIDTH = 816;
export const CARD_HEIGHT = 514;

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

function Qr({ style }) {
  const size = num(style.size, 100);
  const padding = num(style.padding);
  const inner = Math.max(10, size - 2 * padding);
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(SAMPLE.qr, { width: Math.round(inner * 2), margin: 0, errorCorrectionLevel: "M" })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [inner]);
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
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL */}
      {src && <img src={src} alt="" width={inner} height={inner} style={{ width: inner, height: inner, display: "block" }} />}
    </div>
  );
}

/** `side`: "front" | "back"; `image`: the artwork's URL or null; `layout`: the form's layout (values may be strings). */
export function CardPreview({ side, image, layout, label, emptyLabel }) {
  const [ref, scale] = useScale();
  const front = layout.front;
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="text-ink text-sm font-medium">{label}</figcaption>
      <div ref={ref} dir="ltr" className="border-line relative w-full overflow-hidden rounded-2xl border bg-[#1d2433]" style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}>
        <div style={{ width: CARD_WIDTH, height: CARD_HEIGHT, transform: `scale(${scale})`, transformOrigin: "top left", position: "relative" }}>
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
            <img src={image} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#ffffff80", fontSize: 28 }}>{emptyLabel}</div>
          )}
          {side === "front" ? (
            <>
              <span
                style={{
                  ...textStyle(front.holderName),
                  textTransform: front.holderName.uppercase ? "uppercase" : "none",
                  maxWidth: front.holderName.maxWidth === "" ? undefined : num(front.holderName.maxWidth, undefined),
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {SAMPLE.name}
              </span>
              <span style={textStyle(front.cardNumber)}>{groupDigits(SAMPLE.number, front.cardNumber.groupBy)}</span>
              <span style={textStyle(front.expiry)}>{SAMPLE.expiry}</span>
            </>
          ) : (
            <Qr style={layout.back.qr} />
          )}
        </div>
      </div>
    </figure>
  );
}
