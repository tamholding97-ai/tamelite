import type { Locale } from "@/config/constants";
import type { ClientInfo } from "@/lib/client-info";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { pageOf } from "@/lib/list-options";
import { appQr, cardQr } from "@/lib/qr";
import { memberPhoto } from "@/modules/profile/member-photo";
import { hitRateLimit } from "@/lib/rate-limit";
import { offerForRedeem, type Near } from "@/modules/offers/offers.service";
import { formatCardNumber } from "@/lib/card-number";

// Redeeming an offer in the app:
//   1. POST /offers/{id}/claim ("Redeem Offer"): checks the member can use it now and makes a claim
//      with a unique idempotency key (pending, 5 minutes). The app shows it as a QR (`qr`).
//   2. The partner's staff scan it in the partner app and confirm (modules/partner-app); the app can
//      follow it with GET /offers/claims/{idempotencyKey}.
// A redeemed offer can't be redeemed again by the member until the block for their card type ends
// (Redemption Rules in the dashboard; one month by default; server time).

// The app QR works for 5 minutes (tap Redeem again for a new one)
const CLAIM_MINUTES = 5;
// const MAX_CODE_TRIES = 5;

const dateText = (date: Date, locale: Locale) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-QA" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Qatar" }).format(date);

const alreadyRedeemed = (availableAgainAt: Date, locale: Locale) =>
  new AppError(
    "OFFER_ALREADY_REDEEMED",
    locale === "ar"
      ? `لقد استخدمت هذا العرض. يمكنك استخدامه مجددًا في ${dateText(availableAgainAt, locale)}.`
      : `You've already used this offer. You can use it again on ${dateText(availableAgainAt, locale)}.`,
  );

function lastRedemption(memberId: string, offerId: string) {
  return queryOne<{ available_again_at: Date }>(
    `SELECT available_again_at FROM offer_redemptions
     WHERE member_id = $1 AND offer_id = $2 AND status = 'redeemed' AND available_again_at > now()
     ORDER BY available_again_at DESC LIMIT 1`,
    [memberId, offerId],
  );
}

export interface ClaimInput {
  branchId: string | null;
  near: Near;
}

/** Step 1: "Redeem Offer". */
export async function claimOffer(memberId: string, offerId: string, input: ClaimInput, locale: Locale, client: ClientInfo, ip: string) {
  if (hitRateLimit(`redeem-claim:${memberId}`, 30, 60 * 60_000)) {
    throw new AppError("TOO_MANY_ATTEMPTS", "Too many tries. Please wait a while and try again.");
  }
  const { row, offer } = await offerForRedeem(memberId, offerId, locale, input.near, input.branchId);
  if (offer.isLocked) throw new AppError("OFFER_LOCKED", "This offer isn't in your membership. Upgrade to use it.");
  const last = await lastRedemption(memberId, offerId);
  if (last) throw alreadyRedeemed(last.available_again_at, locale);

  // Where: the branch the member chose, else the nearest (with lat / lng), else the only one. The QR
  // carries it: the staff scanning it don't choose a branch.
  let branch: (typeof offer.branches)[number] | null = offer.branches[0] ?? null;
  if (input.branchId) {
    branch = offer.branches.find((b) => b.id === input.branchId) ?? null;
    if (!branch) throw new AppError("BRANCH_NOT_FOUND", "This offer can't be used at this branch");
  } else if (!input.near && offer.branches.length > 1) {
    // The QR carries the branch (the partner app doesn't ask for it): the member must choose one
    throw new AppError("BRANCH_REQUIRED", "Choose the branch where you'll use this offer");
  }

  const member = await queryOne<{ name: string | null; card_number: string | null; plan: string | null }>(
    `SELECT name, card_number, plan FROM members WHERE id = $1`,
    [memberId],
  );
  const claim = await withTransaction(async (tx) => {
    // An earlier unfinished claim for this offer is replaced by this one
    await tx.query(`UPDATE offer_redemptions SET status = 'expired' WHERE member_id = $1 AND offer_id = $2 AND status = 'pending'`, [memberId, offerId]);
    const { rows } = await tx.query<{ id: string; idempotency_key: string; expires_at: Date }>(
      `INSERT INTO offer_redemptions (member_id, member_name, card_number, card_type_key, offer_id, offer_title_en, offer_title_ar,
         original_price, offer_price, savings, currency, partner_id, partner_name, branch_id, branch_name, latitude, longitude, distance_m,
         device_id, platform, app_version, ip, locale, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23,
               now() + make_interval(mins => ${CLAIM_MINUTES}))
       RETURNING id, idempotency_key, expires_at`,
      [
        memberId,
        member?.name ?? null,
        member?.card_number ?? null,
        member?.plan ?? null,
        offerId,
        row.title_en,
        row.title_ar,
        offer.originalPrice,
        offer.offerPrice,
        offer.savings,
        offer.currency,
        row.partner_id,
        row.partner_name_en,
        branch?.id ?? null,
        branch ? (locale === "ar" ? null : branch.name) : null,
        input.near?.lat ?? null,
        input.near?.lng ?? null,
        branch?.distanceKm !== null && branch?.distanceKm !== undefined ? Math.round(branch.distanceKm * 1000) : null,
        client.deviceId,
        client.platform,
        client.appVersion,
        ip,
        locale,
      ],
    );
    return rows[0];
  });
  if (branch && locale === "ar") {
    // Keep the branch's English name for the dashboard
    await queryOne(`UPDATE offer_redemptions r SET branch_name = b.name_en FROM partner_branches b WHERE r.id = $1 AND b.id = r.branch_id`, [claim.id]);
  }
  return {
    /** Show this as a QR code for the staff to scan in the partner app */
    qr: appQr(claim.idempotency_key),
    /** Follow it with GET /offers/claims/{idempotencyKey} (redeemed once the staff confirm) */
    idempotencyKey: claim.idempotency_key,
    expiresAt: claim.expires_at.toISOString(),
    expiresInSeconds: CLAIM_MINUTES * 60,
    offerId: offer.id,
    offerTitle: offer.title,
    savings: offer.savings,
    currency: offer.currency,
    partnerId: offer.partner.id,
    partnerName: offer.partner.name,
    /** Where it will be used (the staff scanning it don't choose a branch) */
    branchId: branch?.id ?? null,
    branchName: branch?.name ?? null,
  };
}

// The earlier step 2 (the partner's staff typed the partner's 4-digit code) is switched off: the partner's staff
// now scan a QR in the partner app (modules/partner-app). Kept for reference.
// type ClaimRow = {
//   id: string;
//   member_id: string;
//   offer_id: string;
//   partner_id: string;
//   branch_id: string | null;
//   status: "pending" | "redeemed" | "expired" | "failed" | "void";
//   is_expired: boolean;
//   code_attempts: number;
// };
//
// type Outcome =
//   | { kind: "redeemed"; id: string }
//   | { kind: "wrong"; left: number }
//   | { kind: "error"; error: AppError };
//
// /** Step 2: the partner's code. The claim row is locked, so the same key can't redeem twice even at the same moment. */
// export async function verifyPartnerCode(memberId: string, idempotencyKey: string, partnerCode: string, locale: Locale) {
//   // Guessing codes across many claims: at most 10 wrong codes an hour per member (checked before trying this one)
//   const wrong = await queryOne<{ n: number }>(
//     `SELECT COALESCE(sum(code_attempts), 0)::int AS n FROM offer_redemptions
//      WHERE member_id = $1 AND status <> 'redeemed' AND last_attempt_at > now() - interval '1 hour'`,
//     [memberId],
//   );
//   if ((wrong?.n ?? 0) >= 10) throw new AppError("TOO_MANY_ATTEMPTS", "Too many wrong codes. Please try again later.");
//   const outcome = await withTransaction<Outcome>(async (tx) => {
//     const { rows } = await tx.query<ClaimRow>(
//       `SELECT id, member_id, offer_id, partner_id, branch_id, status, expires_at <= now() AS is_expired, code_attempts FROM offer_redemptions
//        WHERE idempotency_key = $1 FOR UPDATE`,
//       [idempotencyKey],
//     );
//     const claim = rows[0];
//     if (!claim || claim.member_id !== memberId) return { kind: "error", error: new AppError("CLAIM_NOT_FOUND", "Start again from the offer") };
//     if (claim.status === "redeemed" || claim.status === "void") {
//       return { kind: "error", error: new AppError("CLAIM_ALREADY_USED", "This offer was already redeemed with this request") };
//     }
//     if (claim.status === "failed") return { kind: "error", error: new AppError("CLAIM_FAILED", "Too many wrong codes. Start again from the offer.") };
//     if (claim.status === "expired" || claim.is_expired) {
//       await tx.query(`UPDATE offer_redemptions SET status = 'expired' WHERE id = $1`, [claim.id]);
//       return { kind: "error", error: new AppError("CLAIM_EXPIRED", "This request timed out. Start again from the offer.") };
//     }
//     // One redemption at a time per member and offer
//     await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`redeem:${memberId}:${claim.offer_id}`]);
//     const { rows: done } = await tx.query<{ available_again_at: Date }>(
//       `SELECT available_again_at FROM offer_redemptions WHERE member_id = $1 AND offer_id = $2 AND status = 'redeemed' AND available_again_at > now() LIMIT 1`,
//       [memberId, claim.offer_id],
//     );
//     if (done[0]) {
//       await tx.query(`UPDATE offer_redemptions SET status = 'expired' WHERE id = $1`, [claim.id]);
//       return { kind: "error", error: alreadyRedeemed(done[0].available_again_at, locale) };
//     }
//     // Still live, at an active partner (and branch)
//     const { rows: live } = await tx.query<{ code: string }>(
//       `SELECT p.code FROM offers o JOIN partners p ON p.id = o.partner_id
//        WHERE o.id = $1 AND o.status = 'active' AND p.status = 'active'
//          AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)
//          AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM partner_branches b WHERE b.id = $2 AND b.status = 'active'))`,
//       [claim.offer_id, claim.branch_id],
//     );
//     if (!live[0]) {
//       await tx.query(`UPDATE offer_redemptions SET status = 'expired' WHERE id = $1`, [claim.id]);
//       return { kind: "error", error: new AppError("OFFER_NOT_FOUND", "This offer isn't available anymore") };
//     }
//     if (live[0].code !== partnerCode) {
//       const tries = claim.code_attempts + 1;
//       await tx.query(
//         `UPDATE offer_redemptions SET code_attempts = $2, last_attempt_at = now(), status = CASE WHEN $2 >= ${MAX_CODE_TRIES} THEN 'failed' ELSE status END WHERE id = $1`,
//         [claim.id, tries],
//       );
//       return { kind: "wrong", left: MAX_CODE_TRIES - tries };
//     }
//     await tx.query(
//       `UPDATE offer_redemptions SET status = 'redeemed', code_attempts = code_attempts + 1, last_attempt_at = now(),
//          redeemed_at = now(), available_again_at = now() + interval '1 month' WHERE id = $1`,
//       [claim.id],
//     );
//     return { kind: "redeemed", id: claim.id };
//   });
//
//   if (outcome.kind === "error") throw outcome.error;
//   if (outcome.kind === "wrong") {
//     if (outcome.left <= 0) throw new AppError("CLAIM_FAILED", "Too many wrong codes. Start again from the offer.");
//     throw new AppError(
//       "WRONG_PARTNER_CODE",
//       locale === "ar"
//         ? `رمز الشريك غير صحيح. المحاولات المتبقية: ${outcome.left}.`
//         : `That partner code isn't right. ${outcome.left} ${outcome.left === 1 ? "try" : "tries"} left.`,
//     );
//   }
//   return (await listRedemptions(memberId, locale, { id: outcome.id }))[0];
// }

type RedemptionRow = {
  id: string;
  status: "redeemed" | "void";
  offer_id: string;
  title_en: string;
  title_ar: string;
  partner_id: string;
  partner_en: string;
  partner_ar: string;
  branch_id: string | null;
  branch_en: string | null;
  branch_ar: string | null;
  savings: string | null;
  currency: string;
  redeemed_at: Date;
  available_again_at: Date;
};

async function listRedemptions(memberId: string, locale: Locale, only: { id?: string } = {}) {
  const rows = await queryRows<RedemptionRow>(
    `SELECT r.id, r.status, r.offer_id, r.offer_title_en AS title_en, r.offer_title_ar AS title_ar, r.partner_id,
            COALESCE(p.name_en, r.partner_name) AS partner_en, COALESCE(NULLIF(p.name_ar, ''), p.name_en, r.partner_name) AS partner_ar,
            r.branch_id, COALESCE(b.name_en, r.branch_name) AS branch_en, COALESCE(NULLIF(b.name_ar, ''), b.name_en, r.branch_name) AS branch_ar,
            r.savings::text, r.currency, r.redeemed_at, r.available_again_at
     FROM offer_redemptions r
     LEFT JOIN partners p ON p.id = r.partner_id LEFT JOIN partner_branches b ON b.id = r.branch_id
     WHERE r.member_id = $1 AND r.status IN ('redeemed', 'void') AND ($2::uuid IS NULL OR r.id = $2)
     ORDER BY r.redeemed_at DESC, r.id`,
    [memberId, only.id ?? null],
  );
  const ar = locale === "ar";
  return rows.map((r) => ({
    id: r.id,
    /** A short reference to show the partner's staff / support */
    reference: r.id.slice(0, 8).toUpperCase(),
    /** redeemed | void (cancelled by TAM Elite) */
    status: r.status,
    offerId: r.offer_id,
    offerTitle: ar ? r.title_ar || r.title_en : r.title_en,
    partnerId: r.partner_id,
    partnerName: ar ? r.partner_ar : r.partner_en,
    branchId: r.branch_id,
    branchName: r.branch_id ? ((ar ? r.branch_ar : r.branch_en) ?? "") : null,
    savings: r.savings === null ? null : Number(r.savings),
    currency: r.currency,
    redeemedAt: r.redeemed_at.toISOString(),
    /** When the member can redeem this offer again (null when voided) */
    availableAgainAt: r.status === "redeemed" ? r.available_again_at.toISOString() : null,
  }));
}

/** GET /redemptions: the member's redeemed offers, the latest first, with the total saved. */
export async function getMyRedemptions(memberId: string, locale: Locale, page: number, pageSize: number) {
  const all = await listRedemptions(memberId, locale);
  const saved = all.filter((r) => r.status === "redeemed").reduce((sum, r) => sum + (r.savings ?? 0), 0);
  return { ...pageOf(all, page, pageSize), totalSaved: Math.round(saved * 100) / 100, currency: "QAR" };
}

/** GET /offers/claims/{idempotencyKey}: what happened to the QR the app is showing (poll while it's on screen). */
export async function getClaimStatus(memberId: string, idempotencyKey: string, locale: Locale) {
  const row = await queryOne<{ id: string; status: string; is_expired: boolean; expires_at: Date }>(
    `SELECT id, status, expires_at <= now() AS is_expired, expires_at FROM offer_redemptions WHERE idempotency_key = $1 AND member_id = $2`,
    [idempotencyKey, memberId],
  );
  if (!row) throw new AppError("CLAIM_NOT_FOUND", "Start again from the offer");
  let status = row.status === "pending" && row.is_expired ? "expired" : row.status === "failed" ? "expired" : row.status;
  if (status === "pending") {
    const scanning = await queryOne(
      `SELECT 1 FROM qr_scans WHERE claim_id = $1 AND result = 'ok' AND used_at IS NULL AND released_at IS NULL AND expires_at > now()`,
      [row.id],
    );
    if (scanning) status = "scanned";
  }
  return {
    /** pending (waiting for the scan) | scanned (the staff are confirming it) | redeemed | expired (tap Redeem again) | void */
    status,
    expiresAt: row.expires_at.toISOString(),
    /** Once redeemed: the redemption (show the "Saved" screen) */
    redemption: status === "redeemed" || status === "void" ? ((await listRedemptions(memberId, locale, { id: row.id }))[0] ?? null) : null,
  };
}

/** GET /profile/card-qr: the member's own QR (the same as on their physical card). */
export async function getCardQr(memberId: string) {
  const row = await queryOne<{ token: string; issued_at: Date; card_number: string | null }>(
    `SELECT q.token, q.issued_at, m.card_number FROM member_qr_codes q JOIN members m ON m.id = q.member_id WHERE q.member_id = $1 AND q.status = 'active'`,
    [memberId],
  );
  if (!row) throw new AppError("CARD_QR_NOT_FOUND", "Your card QR isn't ready yet");
  return {
    /** Show this as a QR code: staff scan it in the partner app and pick the offer you're using */
    qr: cardQr(row.token),
    cardNumber: row.card_number,
    /** As printed: "9010 0000 0017" */
    cardNumberDisplay: formatCardNumber(row.card_number),
    /** The member's photo (medium URL), as on the card; null when not added */
    photo: (await memberPhoto(memberId))?.medium ?? null,
    issuedAt: row.issued_at.toISOString(),
  };
}
