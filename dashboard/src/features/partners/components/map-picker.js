"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, ExternalLink, LocateFixed, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { partnersService } from "@/services/partners.service";

// Choosing a branch's exact pin: click the map or drag the pin, search a place, or paste a Google
// Maps link / "25.37, 51.55". Map: OpenStreetMap (no key needed). Search: OpenStreetMap's Nominatim
// (in Qatar first); for a shop it doesn't know, paste its Google Maps link instead.

const DOHA = [25.2854, 51.531];
const QATAR = { minLat: 24.4, maxLat: 26.3, minLng: 50.6, maxLng: 51.8 };
const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PATTERNS = [
  new RegExp(String.raw`!3d${NUM}!4d${NUM}`),
  new RegExp(String.raw`[?&](?:q|query|ll|destination|center|daddr)=${NUM}(?:,|%2C)\s*${NUM}`, "i"),
  new RegExp(String.raw`@${NUM},${NUM}`),
  new RegExp(String.raw`^\s*${NUM}\s*,\s*${NUM}\s*$`),
];

/** A pin from pasted text, or null (short links are read by the API). */
export function parsePin(text) {
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    // keep the text as it is
  }
  for (const pattern of PATTERNS) {
    const m = pattern.exec(decoded);
    if (!m) continue;
    const latitude = Number(m[1]);
    const longitude = Number(m[2]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return { latitude, longitude };
  }
  return null;
}

const round = (n) => Math.round(n * 1e6) / 1e6;
export const outsideQatar = (pin) =>
  Boolean(pin) && (pin.latitude < QATAR.minLat || pin.latitude > QATAR.maxLat || pin.longitude < QATAR.minLng || pin.longitude > QATAR.maxLng);

const PIN_HTML =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="42" viewBox="0 0 32 42"><path d="M16 0C7.2 0 0 7 0 15.7 0 27.5 16 42 16 42s16-14.5 16-26.3C32 7 24.8 0 16 0z" fill="#0f5c72"/><circle cx="16" cy="15.5" r="6" fill="#fff"/></svg>';

export function MapPicker({ value, onChange, idPrefix = "pin" }) {
  const t = useTranslations("partners.map");
  const errorMessage = useErrorMessage();
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const leafletRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState(null);
  const [reading, setReading] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // The map, once
  useEffect(() => {
    let cancelled = false;
    import("leaflet").then(({ default: L }) => {
      if (cancelled || !boxRef.current || mapRef.current) return;
      leafletRef.current = L;
      const start = value ? [value.latitude, value.longitude] : DOHA;
      const map = L.map(boxRef.current, { center: start, zoom: value ? 17 : 11 });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      map.on("click", (e) => onChangeRef.current({ latitude: round(e.latlng.lat), longitude: round(e.latlng.lng) }));
      mapRef.current = map;
      setReady(true);
      // The dialog may still be animating in: measure again once it has its size
      setTimeout(() => map.invalidateSize(), 200);
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; the pin follows `value` below
  }, []);

  // The pin follows the value
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    const at = [value.latitude, value.longitude];
    if (!markerRef.current) {
      const icon = L.divIcon({ html: PIN_HTML, className: "", iconSize: [32, 42], iconAnchor: [16, 42] });
      markerRef.current = L.marker(at, { draggable: true, icon, keyboard: false }).addTo(map);
      markerRef.current.on("dragend", (e) => {
        const p = e.target.getLatLng();
        onChangeRef.current({ latitude: round(p.lat), longitude: round(p.lng) });
      });
    } else {
      markerRef.current.setLatLng(at);
    }
    if (!map.getBounds().pad(-0.1).contains(at)) map.setView(at, Math.max(map.getZoom(), 16));
  }, [value, ready]);

  const search = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const params = new URLSearchParams({ format: "jsonv2", q: query, limit: "6", countrycodes: "qa", "accept-language": document.documentElement.lang || "en" });
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
      const list = res.ok ? await res.json() : [];
      setResults(list.map((r) => ({ id: r.place_id, label: r.display_name, latitude: round(Number(r.lat)), longitude: round(Number(r.lon)) })));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };
  const choose = (pin) => {
    onChange(pin);
    mapRef.current?.setView([pin.latitude, pin.longitude], 17);
  };
  const readPaste = async () => {
    setPasteError(null);
    const text = paste.trim();
    if (!text) return;
    const pin = parsePin(text);
    if (pin) {
      choose({ latitude: round(pin.latitude), longitude: round(pin.longitude) });
      return setPaste("");
    }
    if (!/^https?:\/\//i.test(text)) return setPasteError(t("pasteInvalid"));
    setReading(true);
    try {
      const found = await partnersService.resolveMapLink(text);
      choose({ latitude: round(found.latitude), longitude: round(found.longitude) });
      setPaste("");
    } catch (error) {
      setPasteError(errorMessage(error));
    } finally {
      setReading(false);
    }
  };
  const setCoordinate = (key) => (e) => {
    const n = Number(e.target.value);
    if (e.target.value === "" || Number.isNaN(n)) return;
    const next = { latitude: value?.latitude ?? DOHA[0], longitude: value?.longitude ?? DOHA[1], [key]: round(n) };
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2" dir="ltr">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                search();
              }
            }}
            placeholder={t("searchPlaceholder")}
            aria-label={t("search")}
            className="ps-9"
          />
        </div>
        <Button type="button" variant="secondary" onClick={search} loading={searching}>
          {t("search")}
        </Button>
      </div>
      {results && (
        <ul className="border-line bg-surface max-h-40 overflow-y-auto rounded-lg border text-sm" role="listbox" aria-label={t("results")}>
          {results.length === 0 ? (
            <li className="text-muted px-3 py-2">{t("noResults")}</li>
          ) : (
            results.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="hover:bg-paper w-full cursor-pointer px-3 py-2 text-start"
                  onClick={() => {
                    choose(r);
                    setResults(null);
                  }}
                >
                  {r.label}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      <div ref={boxRef} className="border-line relative z-0 h-72 w-full overflow-hidden rounded-lg border" aria-label={t("mapLabel")} />
      <p className="text-muted text-[13px]">{t("hint")}</p>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-60 flex-1">
          <label htmlFor={`${idPrefix}-paste`} className="text-ink mb-1 block text-sm font-medium">
            {t("paste")}
          </label>
          <Input
            id={`${idPrefix}-paste`}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                readPaste();
              }
            }}
            placeholder="https://maps.app.goo.gl/…  ·  25.3705, 51.5512"
          />
        </div>
        <Button type="button" variant="secondary" onClick={readPaste} loading={reading}>
          <LocateFixed className="size-4" aria-hidden />
          {t("usePaste")}
        </Button>
      </div>
      {pasteError && (
        <p role="alert" className="text-danger text-[13px]">
          {pasteError}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
        <div>
          <label htmlFor={`${idPrefix}-lat`} className="text-muted mb-1 block text-xs">
            {t("latitude")}
          </label>
          <Input id={`${idPrefix}-lat`} key={`lat-${value?.latitude}`} defaultValue={value?.latitude ?? ""} inputMode="decimal" onBlur={setCoordinate("latitude")} />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-lng`} className="text-muted mb-1 block text-xs">
            {t("longitude")}
          </label>
          <Input id={`${idPrefix}-lng`} key={`lng-${value?.longitude}`} defaultValue={value?.longitude ?? ""} inputMode="decimal" onBlur={setCoordinate("longitude")} />
        </div>
      </div>
      {value && (
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${value.latitude},${value.longitude}`}
            target="_blank"
            rel="noreferrer"
            className="text-brand inline-flex items-center gap-1 hover:underline"
          >
            <ExternalLink className="size-3.5" aria-hidden />
            {t("check")}
          </a>
          {outsideQatar(value) && (
            <span className="text-warning inline-flex items-center gap-1">
              <AlertTriangle className="size-3.5" aria-hidden />
              {t("outsideQatar")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
