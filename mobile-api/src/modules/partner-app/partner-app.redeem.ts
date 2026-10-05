import type { Locale } from "@/config/constants";
import type { ClientInfo } from "@/lib/client-info";
import { hitRateLimit } from "@/lib/rate-limit";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { requireDevice } from "@/lib/client-info";
import { AppError } from "@/lib/errors";
import { pictureUrl } from "@/lib/flat";
import { pageOf } from "@/lib/list-options";
import { readQr } from "@/lib/qr";
import { accessView } from "@/modules/categories/categories.service";
import { memberPlan } from "@/modules/categories/categories.repository";
import { listPartnerOffers } from "@/modules/offers/offers.repository";
import { offerCards } from "@/modules/offers/offers.service";
import type { PartnerUser } from "./partner-app.auth";
import { sendRedemptionEmail } from "./redemption-email";
import { formatCardNumber } from "@/lib/card-number";

// Scanning and redeeming in the partner app.
//   POST /partner-app/scan { qr, branchId? }: who (and, for an app QR, which offer). Every scan is saved
//     in qr_scans with its result. An ok scan can be confirmed once, within 5 minutes.
//   POST /partner-app/redeem { scanId, offerId? }: confirms it. The card QR needs the offer the staff
//     member picked (from the scan's `offers`); the app QR already has its offer.
// After redeeming, the member can't redeem that offer again until the block for their card type ends
// (Redemption Rules in the dashboard; 1 month by default).

type ScanResult =
  | "ok"
  | "invalid_qr"
  | "replaced_qr"
  | "member_inactive"
  | "claim_expired"
  | "claim_used"
  | "other_partner"
  | "offer_unavailable"
  | "offer_locked"
  | "already_redeemed"
  | "partner_inactive"
  | "branch_required"
  | "qr_in_use"
  | "wrong_mode"
  | "other_branch";

const ERRORS: Record<Exclude<ScanResult, "ok">, [string, string]> = {
  invalid_qr: ["INVALID_QR", "This isn't a TAM Elite QR code"],
  replaced_qr: ["QR_REPLACED", "This card was replaced by a new one. Ask the member for their new card or the app."],
  member_inactive: ["MEMBER_INACTIVE", "This membership isn't active"],
  claim_expired: ["CLAIM_EXPIRED", "This QR timed out. Ask the member to tap Redeem again."],
  claim_used: ["CLAIM_ALREADY_USED", "This QR was already used"],
  other_partner: ["QR_OTHER_PARTNER", "This offer belongs to another partner"],
  offer_unavailable: ["OFFER_NOT_FOUND", "This offer isn't available at this branch now"],
  offer_locked: ["OFFER_LOCKED", "This offer isn't included in the member's card"],
  already_redeemed: ["OFFER_ALREADY_REDEEMED", "The member already used this offer. It's available again later."],
  partner_inactive: ["PARTNER_INACTIVE", "Your business isn't active in TAM Elite yet"],
  branch_required: ["BRANCH_REQUIRED", "Choose your branch first"],
  qr_in_use: ["QR_IN_USE", "This QR is already being scanned. Finish or cancel that scan first."],
  wrong_mode: ["WRONG_QR_TYPE", "This QR doesn't match the choice (card or app)"],
  other_branch: ["QR_OTHER_BRANCH", "This offer QR is for another branch"],
};

const LIVE_AT_BRANCH = `o.status = 'active' AND p.status = 'active'
  AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)
  AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = $2))`;

interface ScanInput {
  /** What the staff member chose before scanning: the member's card, or an offer QR in the TAM Elite app */
  mode: "card" | "app";
  qr: string;
  /** Card: the branch chosen in the dropdown. App: not needed (the QR carries the branch). */
  branchId: string | null;
}

type Where = { id: string; name: string; categoryId: string | null };

/** The branch the staff member is at: their account's, else the one sent, else the partner's only one. */
async function resolveBranch(partnerUser: PartnerUser, branchId: string | null): Promise<Where | null> {
  const rows = await queryRows<{ id: string; name_en: string; category_id: string | null }>(
    `SELECT b.id, b.name_en, COALESCE(b.category_id, p.category_id) AS category_id FROM partner_branches b JOIN partners p ON p.id = b.partner_id
     WHERE b.partner_id = $1 AND b.status = 'active' ORDER BY b.sort_order, b.created_at`,
    [partnerUser.partnerId],
  );
  const wanted = branchId ?? partnerUser.branchId;
  // An account tied to a branch scans there only
  if (partnerUser.branchId && wanted !== partnerUser.branchId) throw new AppError("BRANCH_NOT_FOUND", "This branch isn't one of yours");
  const row = wanted ? rows.find((r) => r.id === wanted) : rows.length === 1 ? rows[0] : undefined;
  if (wanted && !row) throw new AppError("BRANCH_NOT_FOUND", "This branch isn't one of yours");
  return row ? { id: row.id, name: row.name_en, categoryId: row.category_id } : null;
}

async function memberCard(memberId: string, locale: Locale) {
  const m = await queryOne<{ name: string | null; card_number: string | null; plan: string | null; status: string; type_en: string | null; type_ar: string | null }>(
    `SELECT m.name, m.card_number, m.plan, m.status, t.name_en AS type_en, t.name_ar AS type_ar
     FROM members m LEFT JOIN card_types t ON t.key = m.plan WHERE m.id = $1`,
    [memberId],
  );
  return {
    status: m?.status ?? "deleted",
    plan: m?.plan ?? null,
    info: {
      name: m?.name ?? "",
      cardNumber: m?.card_number ?? null,
      cardType: m?.plan ? { key: m.plan, name: (locale === "ar" ? m.type_ar || m.type_en : m.type_en) ?? m.plan } : null,
    },
  };
}

async function saveScan(
  partnerUser: PartnerUser,
  branch: Where | null,
  kind: "app" | "card" | "unknown",
  result: ScanResult,
  refs: { memberId?: string | null; memberQrId?: string | null; claimId?: string | null; offerId?: string | null },
  client: ClientInfo,
  ip: string,
  q?: Queryable,
) {
  const row = await queryOne<{ id: string; expires_at: Date }>(
    `INSERT INTO qr_scans (partner_user_id, partner_id, branch_id, qr_kind, member_id, member_qr_id, claim_id, offer_id, result, device_id, platform, app_version, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id, expires_at`,
    [
      partnerUser.id,
      partnerUser.partnerId,
      branch?.id ?? null,
      kind,
      refs.memberId ?? null,
      refs.memberQrId ?? null,
      refs.claimId ?? null,
      refs.offerId ?? null,
      result,
      client.deviceId,
      client.platform,
      client.appVersion,
      ip,
    ],
    q,
  );
  return row!;
}

const refuse = (result: Exclude<ScanResult, "ok">) => new AppError(ERRORS[result][0], ERRORS[result][1]);

/** Can this member redeem this offer here now? null = yes. */
async function blockedReason(memberId: string, offerId: string, partnerUser: PartnerUser, branch: Where, locale: Locale): Promise<Exclude<ScanResult, "ok"> | null> {
  const live = await queryOne<{ id: string }>(
    `SELECT o.id FROM offers o JOIN partners p ON p.id = o.partner_id WHERE o.id = $1 AND o.partner_id = $3 AND ${LIVE_AT_BRANCH}`,
    [offerId, branch.id, partnerUser.partnerId],
  );
  if (!live) return "offer_unavailable";
  const access = await accessView(memberId, locale);
  if (!branch.categoryId || access.isLocked(branch.categoryId)) return "offer_locked";
  // The offer must be for the member's card type (an offer without card types is for every card)
  const cards = await queryRows<{ card_type_key: string }>(`SELECT card_type_key FROM offer_card_prices WHERE offer_id = $1 AND is_active`, [offerId]);
  if (cards.length > 0 && !cards.some((c) => c.card_type_key === access.plan)) return "offer_locked";
  const done = await queryOne<{ id: string }>(
    `SELECT id FROM offer_redemptions WHERE member_id = $1 AND offer_id = $2 AND status = 'redeemed' AND available_again_at > now() LIMIT 1`,
    [memberId, offerId],
  );
  return done ? "already_redeemed" : null;
}

type Slot = { column: "claim_id" | "member_qr_id"; id: string };
type OpenScan = { id: string; expires_at: Date; partner_user_id: string; device_id: string | null; branch_id: string | null; branch_name: string | null; staff_name: string; seconds_left: number };

/**
 * One scan at a time per QR. Locks the QR (so two phones scanning it at the same moment queue up),
 * then: no scan in progress -> this one is saved (ok); the same account, phone and branch scanning it
 * again (e.g. the app restarted) -> the scan in progress is given back; anyone else -> busy.
 */
async function takeScanSlot(
  partnerUser: PartnerUser,
  branch: Where,
  kind: "app" | "card",
  slot: Slot,
  refs: Parameters<typeof saveScan>[4],
  client: ClientInfo,
  ip: string,
): Promise<{ scan: { id: string; expires_at: Date }; reused: boolean } | { busy: OpenScan }> {
  return withTransaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`qr-scan:${slot.column}:${slot.id}`]);
    const { rows } = await tx.query<OpenScan>(
      `SELECT s.id, s.expires_at, s.partner_user_id, s.device_id, s.branch_id, b.name_en AS branch_name, u.name AS staff_name,
              GREATEST(0, CEIL(EXTRACT(EPOCH FROM s.expires_at - now())))::int AS seconds_left
       FROM qr_scans s JOIN partner_users u ON u.id = s.partner_user_id LEFT JOIN partner_branches b ON b.id = s.branch_id
       WHERE s.${slot.column} = $1 AND s.result = 'ok' AND s.used_at IS NULL AND s.released_at IS NULL AND s.expires_at > now()
       ORDER BY s.scanned_at DESC LIMIT 1`,
      [slot.id],
    );
    const open = rows[0];
    if (open) {
      const same = open.partner_user_id === partnerUser.id && open.device_id === client.deviceId && open.branch_id === branch.id;
      return same ? { scan: open, reused: true } : { busy: open };
    }
    return { scan: await saveScan(partnerUser, branch, kind, "ok", refs, client, ip, tx), reused: false };
  });
}

async function scanInProgress(open: OpenScan, partnerUser: PartnerUser, branch: Where, kind: "app" | "card", refs: Parameters<typeof saveScan>[4], client: ClientInfo, ip: string, locale: Locale) {
  await saveScan(partnerUser, branch, kind, "qr_in_use", refs, client, ip);
  const where = open.branch_name ?? "";
  return new AppError(
    "QR_IN_USE",
    locale === "ar"
      ? `يجري مسح هذا الرمز الآن${where ? ` في ${where}` : ""}. أكمل ذلك المسح أو ألغه، أو حاول مجددًا بعد ${open.seconds_left} ثانية.`
      : `This QR is already being scanned${where ? ` at ${where}` : ""}. Finish or cancel that scan, or try again in ${open.seconds_left} seconds.`,
  );
}

export async function scanQr(partnerUser: PartnerUser, input: ScanInput, locale: Locale, client: ClientInfo, ip: string) {
  // Every scan must come from a known phone (the lock and the confirm are tied to it)
  requireDevice(client);
  if (hitRateLimit(`partner-scan:${partnerUser.id}`, 30, 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many scans. Please wait a moment.");
  const qr = readQr(input.qr);
  const kind = qr.kind;
  const refuseHere = async (result: Exclude<ScanResult, "ok">, branch: Where | null = null, refs: Parameters<typeof saveScan>[4] = {}) => {
    await saveScan(partnerUser, branch, kind, result, refs, client, ip);
    return refuse(result);
  };

  if (!partnerUser.partnerActive) throw await refuseHere("partner_inactive");
  if (qr.kind === "unknown") throw await refuseHere("invalid_qr");
  // The staff member chose Card or App before scanning: the QR must be that kind
  if (qr.kind !== input.mode) {
    await saveScan(partnerUser, null, kind, "wrong_mode", {}, client, ip);
    throw new AppError(
      "WRONG_QR_TYPE",
      qr.kind === "card"
        ? locale === "ar" ? "هذا رمز بطاقة العضوية: اختر «البطاقة»." : "This is a membership card QR: choose Card."
        : locale === "ar" ? "هذا رمز عرض من التطبيق: اختر «التطبيق»." : "This is an offer QR from the app: choose App.",
    );
  }

  if (qr.kind === "app") {
    const claim = await queryOne<{ id: string; member_id: string; offer_id: string; partner_id: string; branch_id: string | null; branch_name: string | null; status: string; is_expired: boolean }>(
      `SELECT r.id, r.member_id, r.offer_id, r.partner_id, r.branch_id, b.name_en AS branch_name, r.status, r.expires_at <= now() AS is_expired
       FROM offer_redemptions r LEFT JOIN partner_branches b ON b.id = r.branch_id WHERE r.idempotency_key = $1`,
      [qr.key],
    );
    if (!claim) throw await refuseHere("invalid_qr");
    const refs = { memberId: claim.member_id, claimId: claim.id, offerId: claim.offer_id };
    if (claim.partner_id !== partnerUser.partnerId) throw await refuseHere("other_partner", null, refs);
    // The app QR carries the branch the member chose: the staff don't choose one
    const branchId = claim.branch_id ?? input.branchId;
    if (!branchId) throw await refuseHere("branch_required", null, refs);
    if ((partnerUser.branchId && partnerUser.branchId !== branchId) || (input.branchId && claim.branch_id && input.branchId !== claim.branch_id)) {
      await saveScan(partnerUser, null, kind, "other_branch", refs, client, ip);
      throw new AppError(
        "QR_OTHER_BRANCH",
        locale === "ar"
          ? `هذا العرض لفرع ${claim.branch_name ?? "آخر"}، لا يمكن استخدامه في هذا الفرع.`
          : `This offer QR is for the ${claim.branch_name ?? "other"} branch. It can't be used at this branch.`,
      );
    }
    const branch = await resolveBranch(partnerUser, branchId);
    if (!branch) throw await refuseHere("branch_required", null, refs);
    if (claim.status === "redeemed" || claim.status === "void") throw await refuseHere("claim_used", branch, refs);
    if (claim.status !== "pending" || claim.is_expired) throw await refuseHere("claim_expired", branch, refs);
    const member = await memberCard(claim.member_id, locale);
    if (member.status !== "active") throw await refuseHere("member_inactive", branch, refs);
    const blocked = await blockedReason(claim.member_id, claim.offer_id, partnerUser, branch, locale);
    if (blocked) throw await refuseHere(blocked, branch, refs);
    const slot = await takeScanSlot(partnerUser, branch, "app", { column: "claim_id", id: claim.id }, refs, client, ip);
    if ("busy" in slot) throw await scanInProgress(slot.busy, partnerUser, branch, "app", refs, client, ip, locale);
    const access = await accessView(claim.member_id, locale);
    const { rows } = await listPartnerOffers(claim.member_id, partnerUser.partnerId, null, branch.id, access.visible.map((c) => c.id), 0, 500);
    const offer = (await offerCards(rows.filter((r) => r.id === claim.offer_id), access, locale, null, branch.id))[0];
    return {
      ...scanHead(slot, "app", branch, member.info),
      /** The offer the member chose in the app */
      offer: offer ? presentOffer(offer) : null,
    };
  }

  // The member's card: the branch comes from the dropdown
  if (!input.branchId && !partnerUser.branchId) throw await refuseHere("branch_required");
  const branch = await resolveBranch(partnerUser, input.branchId);
  if (!branch) throw await refuseHere("branch_required");
  const code = await queryOne<{ id: string; member_id: string; status: string }>(`SELECT id, member_id, status FROM member_qr_codes WHERE token = $1`, [qr.token]);
  if (!code) throw await refuseHere("invalid_qr", branch);
  const refs = { memberId: code.member_id, memberQrId: code.id };
  if (code.status !== "active") throw await refuseHere("replaced_qr", branch, refs);
  const member = await memberCard(code.member_id, locale);
  if (member.status !== "active") throw await refuseHere("member_inactive", branch, refs);
  const slot = await takeScanSlot(partnerUser, branch, "card", { column: "member_qr_id", id: code.id }, refs, client, ip);
  if ("busy" in slot) throw await scanInProgress(slot.busy, partnerUser, branch, "card", refs, client, ip, locale);
  const access = await accessView(code.member_id, locale);
  const { rows } = await listPartnerOffers(code.member_id, partnerUser.partnerId, null, branch.id, access.visible.map((c) => c.id), 0, 500);
  const offers = (await offerCards(rows, access, locale, null, branch.id)).map(presentOffer);
  return {
    ...scanHead(slot, "card", branch, member.info),
    /** Your offers at this branch: pick the one the member wants (only `canRedeem` ones can be redeemed) */
    offers,
  };
}

/** The flat top of a scan answer: the scan, the branch and the member (to check it's them). */
function scanHead(slot: { scan: { id: string; expires_at: Date }; reused: boolean }, mode: "app" | "card", branch: Where, member: Awaited<ReturnType<typeof memberCard>>["info"]) {
  return {
    scanId: slot.scan.id,
    mode,
    /** true: this phone was already scanning this QR; the same scan is given back */
    resumed: slot.reused,
    /** Confirm before this (POST /partner-app/redeem) */
    expiresAt: slot.scan.expires_at.toISOString(),
    branchId: branch.id,
    branchName: branch.name,
    memberName: member.name,
    cardNumber: member.cardNumber,
    /** As printed on the card: "9010 0000 0017" */
    cardNumberDisplay: formatCardNumber(member.cardNumber),
    cardType: member.cardType?.key ?? null,
    cardTypeName: member.cardType?.name ?? null,
  };
}

type Card = Awaited<ReturnType<typeof offerCards>>[number];
const presentOffer = (o: Card) => ({
  id: o.id,
  title: o.title,
  image: pictureUrl(o.image),
  originalPrice: o.originalPrice,
  /** The price for the scanned member's card type */
  offerPrice: o.offerPrice,
  savings: o.savings,
  discountPercent: o.discountPercent,
  currency: o.currency,
  /** Can be redeemed now */
  canRedeem: !o.isLocked && !o.isRedeemed,
  /** Not in the member's card type (its category, or the offer isn't for that card type) */
  isLocked: o.isLocked,
  /** Used already; `availableAgainAt` says when it can be used again */
  isRedeemed: o.isRedeemed,
  availableAgainAt: o.availableAgainAt,
});

type ScanRow = {
  id: string;
  partner_user_id: string;
  partner_id: string;
  branch_id: string | null;
  qr_kind: "app" | "card" | "unknown";
  member_id: string | null;
  claim_id: string | null;
  result: string;
  is_expired: boolean;
  used_at: Date | null;
  released_at: Date | null;
  device_id: string | null;
};

export async function confirmRedeem(partnerUser: PartnerUser, scanId: string, offerId: string | null, locale: Locale, client: ClientInfo) {
  requireDevice(client);
  const notFound = () => new AppError("SCAN_NOT_FOUND", "Scan the QR again");
  const peek = await queryOne<ScanRow>(
    `SELECT id, partner_user_id, partner_id, branch_id, qr_kind, member_id, claim_id, result, expires_at <= now() AS is_expired, used_at, released_at, device_id
     FROM qr_scans WHERE id = $1`,
    [scanId],
  );
  // Only the phone that scanned it can confirm it
  if (!peek || peek.partner_user_id !== partnerUser.id || peek.device_id !== client.deviceId || peek.result !== "ok" || !peek.member_id || !peek.branch_id) throw notFound();
  if (peek.released_at) throw new AppError("SCAN_CANCELLED", "This scan was cancelled. Scan the QR again.");
  const memberId = peek.member_id;
  const branch = await resolveBranch({ ...partnerUser, branchId: peek.branch_id }, null);
  if (!branch) throw notFound();

  // Which offer: the app QR's own, or the one the staff member picked for a card
  let chosen = offerId;
  if (peek.qr_kind === "app") {
    const claim = await queryOne<{ offer_id: string }>(`SELECT offer_id FROM offer_redemptions WHERE id = $1`, [peek.claim_id]);
    if (!claim) throw notFound();
    if (offerId && offerId !== claim.offer_id) throw new AppError("OFFER_MISMATCH", "This QR is for another offer");
    chosen = claim.offer_id;
  }
  if (!chosen) throw new AppError("OFFER_REQUIRED", "Choose the offer the member is using");
  const offerId_ = chosen;

  const redemptionId = await withTransaction(async (tx) => {
    const { rows: scans } = await tx.query<ScanRow>(`SELECT id, used_at, released_at, expires_at <= now() AS is_expired FROM qr_scans WHERE id = $1 FOR UPDATE`, [scanId]);
    if (scans[0].used_at) throw new AppError("SCAN_ALREADY_USED", "This scan was already confirmed");
    if (scans[0].released_at) throw new AppError("SCAN_CANCELLED", "This scan was cancelled. Scan the QR again.");
    // Checked once this scan is locked, so a second tap on the same scan always answers SCAN_ALREADY_USED
    const blocked = await blockedReason(memberId, offerId_, partnerUser, branch, locale);
    if (blocked) throw refuse(blocked);
    if (scans[0].is_expired) throw new AppError("SCAN_EXPIRED", "This scan timed out. Scan the QR again.");
    // One redemption at a time per member and offer
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`redeem:${memberId}:${offerId_}`]);
    const { rows: done } = await tx.query(
      `SELECT 1 FROM offer_redemptions WHERE member_id = $1 AND offer_id = $2 AND status = 'redeemed' AND available_again_at > now()`,
      [memberId, offerId_],
    );
    if (done.length) throw refuse("already_redeemed");

    let id: string;
    if (peek.qr_kind === "app") {
      const { rows: claims } = await tx.query<{ id: string; status: string; is_expired: boolean }>(
        `SELECT id, status, expires_at <= now() AS is_expired FROM offer_redemptions WHERE id = $1 FOR UPDATE`,
        [peek.claim_id],
      );
      const claim = claims[0];
      if (claim.status === "redeemed" || claim.status === "void") throw refuse("claim_used");
      if (claim.status !== "pending" || claim.is_expired) throw refuse("claim_expired");
      await tx.query(
        `UPDATE offer_redemptions r SET status = 'redeemed', source = 'app_qr', redeemed_at = now(),
           available_again_at = redeem_available_again(m.plan, now()), card_type_key = m.plan,
           branch_id = $2, branch_name = $3, partner_user_id = $4, scan_id = $5
         FROM members m WHERE r.id = $1 AND m.id = r.member_id`,
        [claim.id, branch.id, branch.name, partnerUser.id, scanId],
      );
      id = claim.id;
    } else {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO offer_redemptions (status, source, member_id, member_name, card_number, card_type_key, offer_id, offer_title_en, offer_title_ar,
           original_price, offer_price, savings, currency, partner_id, partner_name, branch_id, branch_name, locale,
           claimed_at, expires_at, redeemed_at, available_again_at, partner_user_id, scan_id)
         SELECT 'redeemed', 'card_qr', m.id, m.name, m.card_number, m.plan, o.id, o.title_en, o.title_ar,
                o.original_price, x.price, CASE WHEN o.original_price IS NOT NULL AND x.price IS NOT NULL THEN o.original_price - x.price END,
                o.currency, p.id, p.name_en, $3, $4, $5, now(), now(), now(), redeem_available_again(m.plan, now()), $6, $7
         FROM members m, offers o JOIN partners p ON p.id = o.partner_id
         -- The price for the member's card type (the offer's one price when it has none per card)
         CROSS JOIN LATERAL (SELECT COALESCE((SELECT c.offer_price FROM offer_card_prices c WHERE c.offer_id = o.id AND c.card_type_key = $8 AND c.is_active), o.offer_price) AS price) x
         WHERE m.id = $1 AND o.id = $2
         RETURNING id`,
        [memberId, offerId_, branch.id, branch.name, locale, partnerUser.id, scanId, await memberPlan(memberId)],
      );
      id = rows[0].id;
    }
    await tx.query(`UPDATE qr_scans SET used_at = now(), redemption_id = $2, offer_id = $3 WHERE id = $1`, [scanId, id, offerId_]);
    return id;
  });
  // The member gets a receipt by email (not waited for; a failed email never fails the redemption)
  void sendRedemptionEmail(redemptionId);
  return (await partnerAppRedemptions(partnerUser, { id: redemptionId, page: 1, pageSize: 1 }, locale)).items[0];
}

type HistoryRow = {
  id: string;
  source: string;
  member_name: string | null;
  card_number: string | null;
  offer_id: string;
  title_en: string;
  title_ar: string;
  savings: string | null;
  currency: string;
  branch_id: string | null;
  branch_name: string | null;
  staff_name: string | null;
  redeemed_at: Date;
  available_again_at: Date;
  status: string;
};

/** The partner's redemptions (a staff member tied to a branch sees that branch's), the latest first, with totals. */
export async function partnerAppRedemptions(
  partnerUser: PartnerUser,
  query: { id?: string; branchId?: string; dateFrom?: string; dateTo?: string; page: number; pageSize: number },
  locale: Locale,
) {
  // Which branch: an account tied to a branch sees that branch only; others may filter by one of theirs
  if (query.branchId && partnerUser.branchId && query.branchId !== partnerUser.branchId) {
    throw new AppError("BRANCH_NOT_FOUND", "This branch isn't one of yours");
  }
  const branchId = partnerUser.branchId ?? query.branchId ?? null;
  if (branchId && !partnerUser.branchId) {
    const own = await queryOne(`SELECT 1 FROM partner_branches WHERE id = $1 AND partner_id = $2`, [branchId, partnerUser.partnerId]);
    if (!own) throw new AppError("BRANCH_NOT_FOUND", "This branch isn't one of yours");
  }
  const where = [`r.partner_id = $1`, `r.status IN ('redeemed', 'void')`];
  const values: unknown[] = [partnerUser.partnerId];
  const add = (sql: string, value: unknown) => {
    values.push(value);
    where.push(sql.replace("?", `$${values.length}`));
  };
  if (branchId) add(`r.branch_id = ?`, branchId);
  if (query.id) add(`r.id = ?`, query.id);
  if (query.dateFrom) add(`(r.redeemed_at AT TIME ZONE 'Asia/Qatar')::date >= ?::date`, query.dateFrom);
  if (query.dateTo) add(`(r.redeemed_at AT TIME ZONE 'Asia/Qatar')::date <= ?::date`, query.dateTo);
  const sql = where.join(" AND ");
  const [rows, totals] = await Promise.all([
    queryRows<HistoryRow>(
      `SELECT r.id, r.source, COALESCE(m.name, r.member_name) AS member_name, COALESCE(m.card_number, r.card_number) AS card_number,
              r.offer_id, r.offer_title_en AS title_en, r.offer_title_ar AS title_ar, r.savings::text, r.currency, r.branch_id,
              COALESCE(b.name_en, r.branch_name) AS branch_name, u.name AS staff_name, r.redeemed_at, r.available_again_at, r.status
       FROM offer_redemptions r JOIN members m ON m.id = r.member_id
       LEFT JOIN partner_branches b ON b.id = r.branch_id LEFT JOIN partner_users u ON u.id = r.partner_user_id
       WHERE ${sql} ORDER BY r.redeemed_at DESC, r.id`,
      values,
    ),
    queryOne<{ today: number; today_saved: string | null; scans_today: number }>(
      `SELECT count(*) FILTER (WHERE r.status = 'redeemed' AND (r.redeemed_at AT TIME ZONE 'Asia/Qatar')::date = (now() AT TIME ZONE 'Asia/Qatar')::date)::int AS today,
              sum(r.savings) FILTER (WHERE r.status = 'redeemed' AND (r.redeemed_at AT TIME ZONE 'Asia/Qatar')::date = (now() AT TIME ZONE 'Asia/Qatar')::date)::text AS today_saved,
              (SELECT count(*)::int FROM qr_scans s WHERE s.partner_id = $1 AND ($2::uuid IS NULL OR s.branch_id = $2)
                 AND (s.scanned_at AT TIME ZONE 'Asia/Qatar')::date = (now() AT TIME ZONE 'Asia/Qatar')::date) AS scans_today
       FROM offer_redemptions r WHERE r.partner_id = $1 AND ($2::uuid IS NULL OR r.branch_id = $2)`,
      [partnerUser.partnerId, branchId],
    ),
  ]);
  const ar = locale === "ar";
  const items = rows.map((r) => ({
    id: r.id,
    reference: r.id.slice(0, 8).toUpperCase(),
    /** redeemed | void (cancelled by TAM Elite) */
    status: r.status,
    /** app_qr (the member's app) | card_qr (the membership card) | code */
    source: r.source,
    memberName: r.member_name,
    cardNumber: r.card_number,
    offerId: r.offer_id,
    offerTitle: ar ? r.title_ar || r.title_en : r.title_en,
    branchId: r.branch_id,
    branchName: r.branch_name,
    scannedBy: r.staff_name,
    savings: r.savings === null ? null : Number(r.savings),
    currency: r.currency,
    redeemedAt: r.redeemed_at.toISOString(),
    availableAgainAt: r.status === "redeemed" ? r.available_again_at.toISOString() : null,
  }));
  const redeemed = items.filter((i) => i.status === "redeemed");
  return {
    ...pageOf(items, query.page, query.pageSize),
    summary: {
      /** Matching the filters */
      redemptions: redeemed.length,
      membersSaved: Math.round(redeemed.reduce((s, i) => s + (i.savings ?? 0), 0) * 100) / 100,
      today: totals?.today ?? 0,
      savedToday: Number(totals?.today_saved ?? 0),
      scansToday: totals?.scans_today ?? 0,
      currency: "QAR",
    },
  };
}

/** The partner's open branches (an account tied to a branch: just that one). */
export async function partnerAppBranches(partnerUser: PartnerUser) {
  const rows = await queryRows<{ id: string; name_en: string; address_en: string | null }>(
    `SELECT id, name_en, address_en FROM partner_branches WHERE partner_id = $1 AND status = 'active' AND ($2::uuid IS NULL OR id = $2) ORDER BY sort_order, created_at`,
    [partnerUser.partnerId, partnerUser.branchId],
  );
  return { items: rows.map((r) => ({ id: r.id, name: r.name_en, address: r.address_en ?? "" })) };
}

/** POST /partner-app/scans/{scanId}/cancel: the staff member tapped Cancel; the QR can be scanned again at once. */
export async function cancelScan(partnerUser: PartnerUser, scanId: string, client: ClientInfo) {
  requireDevice(client);
  const row = await queryOne<{ id: string }>(
    `UPDATE qr_scans SET released_at = now(), release_reason = 'cancelled'
     WHERE id = $1 AND partner_user_id = $2 AND device_id = $3 AND result = 'ok' AND used_at IS NULL AND released_at IS NULL RETURNING id`,
    [scanId, partnerUser.id, client.deviceId],
  );
  if (row) return { scanId, cancelled: true };
  const scan = await queryOne<{ used_at: Date | null; released_at: Date | null; partner_user_id: string }>(
    `SELECT used_at, released_at, partner_user_id FROM qr_scans WHERE id = $1`,
    [scanId],
  );
  if (scan && scan.partner_user_id === partnerUser.id && scan.used_at) throw new AppError("SCAN_ALREADY_USED", "This scan was already confirmed");
  if (scan && scan.partner_user_id === partnerUser.id && scan.released_at) return { scanId, cancelled: true };
  throw new AppError("SCAN_NOT_FOUND", "Scan the QR again");
}
