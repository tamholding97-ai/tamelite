import { AppError } from "@/lib/errors";

// Reading a pin (latitude, longitude) from what an admin pastes: "25.3705, 51.5512", a Google Maps
// link (…/@25.37,51.55,17z, …!3d25.37!4d51.55, ?q=25.37,51.55), or a shortened maps.app.goo.gl
// link, which is followed to Google (only Google addresses, a few hops at most).

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PATTERNS = [
  new RegExp(String.raw`!3d${NUM}!4d${NUM}`), // the place itself (preferred over the map centre)
  new RegExp(String.raw`[?&](?:q|query|ll|destination|center|daddr)=${NUM}(?:,|%2C)\s*${NUM}`, "i"),
  new RegExp(String.raw`@${NUM},${NUM}`),
  new RegExp(String.raw`^\s*${NUM}\s*,\s*${NUM}\s*$`),
];

export function parsePin(text: string) {
  for (const pattern of PATTERNS) {
    const m = pattern.exec(text);
    if (!m) continue;
    const latitude = Number(m[1]);
    const longitude = Number(m[2]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return { latitude, longitude };
  }
  return null;
}

const SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "g.co"]);
const isGoogle = (host: string) => /(^|\.)google\.[a-z.]{2,6}$/.test(host) || SHORT_HOSTS.has(host);

export async function resolveMapLink(url: string) {
  const direct = parsePin(decodeURIComponent(url));
  if (direct) return direct;
  let current = new URL(url);
  for (let hop = 0; hop < 5; hop++) {
    if (current.protocol !== "https:" || !isGoogle(current.hostname)) break;
    const pin = parsePin(decodeURIComponent(current.href));
    if (pin) return pin;
    if (!SHORT_HOSTS.has(current.hostname)) break;
    const res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(5000) }).catch(() => null);
    const next = res?.headers.get("location");
    if (!next) break;
    current = new URL(next, current);
  }
  const pin = parsePin(decodeURIComponent(current.href));
  if (pin) return pin;
  throw new AppError("MAP_LINK_NO_PIN", "No location found in this link. Open the place in Google Maps and copy its link, or paste the coordinates.");
}
