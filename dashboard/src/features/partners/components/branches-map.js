"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

const DOHA = [25.2854, 51.531];
const pinHtml = (color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="37" viewBox="0 0 32 42"><path d="M16 0C7.2 0 0 7 0 15.7 0 27.5 16 42 16 42s16-14.5 16-26.3C32 7 24.8 0 16 0z" fill="${color}"/><circle cx="16" cy="15.5" r="6" fill="#fff"/></svg>`;

/** Every branch with a pin, on one map (read-only). Closed branches are grey. */
export function BranchesMap({ branches, label }) {
  const boxRef = useRef(null);

  useEffect(() => {
    let map;
    let cancelled = false;
    const pinned = branches.filter((b) => b.hasPin);
    import("leaflet").then(({ default: L }) => {
      if (cancelled || !boxRef.current) return;
      map = L.map(boxRef.current, { center: DOHA, zoom: 10 });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      for (const b of pinned) {
        const icon = L.divIcon({ html: pinHtml(b.isActive ? "#0f5c72" : "#9aa3a8"), className: "", iconSize: [28, 37], iconAnchor: [14, 37] });
        L.marker([b.latitude, b.longitude], { icon, keyboard: false, title: b.name }).addTo(map).bindTooltip(b.name, { direction: "top", offset: [0, -34] });
      }
      if (pinned.length === 1) map.setView([pinned[0].latitude, pinned[0].longitude], 15);
      else if (pinned.length > 1) map.fitBounds(pinned.map((b) => [b.latitude, b.longitude]), { padding: [40, 40], maxZoom: 15 });
      setTimeout(() => map.invalidateSize(), 150);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [branches]);

  return <div ref={boxRef} dir="ltr" aria-label={label} className="border-line relative z-0 h-72 w-full overflow-hidden rounded-xl border" />;
}
