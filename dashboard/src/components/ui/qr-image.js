"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** A QR code picture for `value` (made in the browser). */
export function QrImage({ value, size = 220, label }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { width: size * 2, margin: 1, errorCorrectionLevel: "M" })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [value, size]);
  if (!src) return <div style={{ width: size, height: size }} className="bg-ink/5 rounded-lg" aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element -- a generated data URL
  return <img src={src} width={size} height={size} alt={label} className="rounded-lg bg-white p-2" />;
}
