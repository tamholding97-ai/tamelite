import { z } from "zod";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { pageQuery } from "@/modules/offers/offers.validation";
import { claimOffer, getCardQr, getClaimStatus, getMyRedemptions } from "./redemptions.service";

const blank = (v: unknown) => (v === "" ? null : v);

const claimBody = z
  .object({
    /** The branch the member is at (the one the offer page shows) */
    branchId: z.preprocess(blank, z.string().uuid().nullable().default(null)),
    /** Where the member is (optional, both or neither): picks the nearest branch and is kept with the redemption */
    latitude: z.preprocess(blank, z.number().min(-90).max(90).nullable().default(null)),
    longitude: z.preprocess(blank, z.number().min(-180).max(180).nullable().default(null)),
  })
  .refine((v) => (v.latitude === null) === (v.longitude === null), { message: "Send latitude and longitude together", path: ["latitude"] });


// POST /api/v1/offers/{id}/claim  (signed in)  { branchId?, latitude?, longitude? }
//   -> { qr, idempotencyKey, expiresAt, expiresInSeconds, offer, partner, branch }
// "Redeem Offer": checks the member can use it now (plan, not blocked after an earlier redemption) and
// starts a claim (5 minutes). Show `qr` as a QR code for the staff to scan in the partner app.
export const claim = route<{ id: string }>(async ({ req, params, member, locale, client, ip }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw new AppError("OFFER_NOT_FOUND", "This offer isn't available anymore");
  const body = await parseBody(req, claimBody);
  const near = body.latitude !== null && body.longitude !== null ? { lat: body.latitude, lng: body.longitude } : null;
  return ok(await claimOffer(member.id, params.id, { branchId: body.branchId, near }, locale, client, ip));
});

// POST /api/v1/offers/verify-partner-code (the partner's staff typed the partner's 4-digit code) is switched off:
// the staff scan the QR in the partner app now (modules/partner-app).

// GET /api/v1/offers/claims/{idempotencyKey}  (signed in) -> { status: pending | redeemed | expired | void, expiresAt, redemption }
export const claimStatus = route<{ key: string }>(
  async ({ params, member, locale }) => {
    if (!z.string().uuid().safeParse(params.key).success) throw new AppError("CLAIM_NOT_FOUND", "Start again from the offer");
    return ok(await getClaimStatus(member.id, params.key, locale));
  },
  { empty: null },
);

// GET /api/v1/profile/card-qr  (signed in) -> { qr, cardNumber, issuedAt }   the member's own QR (as on the card)
export const cardQrCode = route(async ({ member }) => ok(await getCardQr(member.id)), { empty: null });

// GET /api/v1/redemptions?page=&pageSize=  (signed in) -> { items, total, page, pageSize, hasMore, totalSaved, currency }
export const mine = route(
  async ({ req, member, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(await getMyRedemptions(member.id, locale, page, pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false, totalSaved: 0, currency: "QAR" } },
);
