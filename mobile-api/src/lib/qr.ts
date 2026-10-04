import { env } from "@/config/env";

// What the QR codes contain:
//   card QR (one per member, printed on the card): MEMBER_QR_BASE_URL + 32 hex characters
//   app QR (one claim, one offer, 5 minutes):     "TAMELITE-R:" + the claim's idempotency key (UUID)

const APP_PREFIX = "TAMELITE-R:";

export const appQr = (idempotencyKey: string) => `${APP_PREFIX}${idempotencyKey}`;

export const cardQr = (token: string) => `${env().MEMBER_QR_BASE_URL.replace(/\/?$/, "/")}${token}`;

export type ScannedQr = { kind: "app"; key: string } | { kind: "card"; token: string } | { kind: "unknown" };

/** Reads what the partner app scanned (the whole QR text). */
export function readQr(text: string): ScannedQr {
  const value = text.trim();
  if (value.toUpperCase().startsWith(APP_PREFIX)) {
    const key = value.slice(APP_PREFIX.length).toLowerCase();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key) ? { kind: "app", key } : { kind: "unknown" };
  }
  // The card: the full address, or just its code
  const card = value.match(/(?:^|\/)([0-9a-fA-F]{32})\/?$/);
  return card ? { kind: "card", token: card[1].toLowerCase() } : { kind: "unknown" };
}
