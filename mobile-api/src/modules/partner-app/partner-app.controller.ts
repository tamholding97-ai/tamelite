import { z } from "zod";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, publicRoute } from "@/middleware/route";
import { partnerAppLogin, partnerAppLogout, partnerAppMe, partnerAppRefresh, partnerAppRoute } from "./partner-app.auth";
import { cancelScan, confirmRedeem, partnerAppBranches, partnerAppRedemptions, scanQr } from "./partner-app.redeem";

// The partner app (a partner's staff). Every route but login / refresh / logout needs
// "Authorization: Bearer <partnerUser access token>" - a member's token doesn't work here.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const loginBody = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email").max(254), password: z.string().min(1, "Enter the password").max(200) });
const refreshBody = z.object({ refreshToken: z.string().min(20).max(500) });
const scanBody = z.object({
  /** Chosen first: "card" (the member's TAM Elite card) or "app" (an offer QR in the member's app) */
  mode: z.enum(["card", "app"], { errorMap: () => ({ message: "Choose Card or App" }) }),
  /** Card: chosen next, from the dropdown (GET /partner-app/branches). App: leave it out (the QR carries the branch). */
  branchId: z.preprocess(blank, z.string().uuid("Choose the branch").nullable().default(null)),
  /** Then the whole text of the scanned QR */
  qr: z.string().trim().min(1, "Scan a QR code").max(500),
});
const redeemBody = z.object({
  scanId: z.string().uuid("Scan the QR again"),
  /** Card QR: the offer picked from the scan's `offers`. App QR: optional (it has its offer). */
  offerId: z.preprocess(blank, z.string().uuid().nullable().default(null)),
});
const historyQuery = z.object({
  /** One branch only (GET /partner-app/branches); empty: all the partner's branches (an account tied to a branch: that one) */
  branchId: z.preprocess(blank, z.string().uuid("Choose a branch").optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
  dateFrom: z.preprocess(blank, isoDay.optional()),
  dateTo: z.preprocess(blank, isoDay.optional()),
});

// POST /api/v1/partner-app/auth/login { email, password } -> { accessToken, refreshToken, expiresIn, tokenType, user }
export const login = publicRoute(
  async ({ req, ip, client }) => {
    const body = await parseBody(req, loginBody);
    return ok(await partnerAppLogin(body.email, body.password, ip, client));
  },
  { skipVersionCheck: true },
);

// POST /api/v1/partner-app/auth/refresh { refreshToken } -> new { accessToken, refreshToken, ... } (the old refresh token stops working)
export const refresh = publicRoute(async ({ req }) => ok(await partnerAppRefresh((await parseBody(req, refreshBody)).refreshToken)), { skipVersionCheck: true });

// POST /api/v1/partner-app/auth/logout { refreshToken }
export const logout = publicRoute(async ({ req }) => ok(await partnerAppLogout((await parseBody(req, refreshBody)).refreshToken)), { skipVersionCheck: true });

// GET /api/v1/partner-app/me -> { id, name, email, partner, branch }
export const me = partnerAppRoute(async ({ partnerUser }) => ok(await partnerAppMe(partnerUser)), { empty: null });

// GET /api/v1/partner-app/branches -> { items: [{ id, name, address }] }
export const branches = partnerAppRoute(async ({ partnerUser }) => ok(await partnerAppBranches(partnerUser)), { empty: { items: [] } });

// POST /api/v1/partner-app/scan { mode: card | app, branchId (card only), qr } -> { scanId, kind: "app" | "card", expiresAt, branch, member, offer | offers }
export const scan = partnerAppRoute(async ({ req, partnerUser, locale, client, ip }) => ok(await scanQr(partnerUser, await parseBody(req, scanBody), locale, client, ip)));

// POST /api/v1/partner-app/redeem { scanId, offerId? } -> the redemption
export const redeem = partnerAppRoute(async ({ req, partnerUser, locale, client }) => {
  const body = await parseBody(req, redeemBody);
  return ok(await confirmRedeem(partnerUser, body.scanId, body.offerId, locale, client));
});

// POST /api/v1/partner-app/scans/{scanId}/cancel -> { scanId, cancelled: true }   frees the QR for another scan
export const cancel = partnerAppRoute(async ({ params, partnerUser, client }) => {
  const scanId = String(params.scanId ?? "");
  if (!z.string().uuid().safeParse(scanId).success) throw new AppError("SCAN_NOT_FOUND", "Scan the QR again");
  return ok(await cancelScan(partnerUser, scanId, client));
});

// GET /api/v1/partner-app/redemptions?branchId=&page=&pageSize=&dateFrom=&dateTo= -> { items, total, page, pageSize, hasMore, summary }
export const redemptions = partnerAppRoute(async ({ req, partnerUser, locale }) => ok(await partnerAppRedemptions(partnerUser, parseQuery(req, historyQuery), locale)), {
  empty: { items: [], total: 0, page: 1, pageSize: 20, hasMore: false, summary: null },
});
