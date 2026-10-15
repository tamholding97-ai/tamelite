import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid, toIso } from "@/utils/validation";
import { getMember } from "./members.service";

// The member page in the dashboard (Members -> a member): everything about one member, read only.
// GET /members/{id}/profile is the top of the page (details, card, membership, counts); each tab is a
// section, one page at a time (GET /members/{id}/history/{section}), newest first.

const pick = (en: string | null, ar: string | null, locale: Locale) => (locale === "ar" ? ar || en : en) ?? null;
const money = (v: string | null) => (v === null ? null : Number(v));

/** GET /members/{id}/profile: the member, their card and membership, and how much of each section there is. */
export async function getMemberProfile(id: string, locale: Locale) {
  const member = await getMember(id, locale);
  const [qr, design, counts, openRequest, turnedOff, cardType] = await Promise.all([
    queryOne<{ id: string; issued_at: Date; replaced_count: number }>(
      `SELECT q.id, q.issued_at, (SELECT count(*)::int FROM member_qr_codes r WHERE r.member_id = q.member_id AND r.status = 'replaced') AS replaced_count
       FROM member_qr_codes q WHERE q.member_id = $1 AND q.status = 'active' ORDER BY q.issued_at DESC LIMIT 1`,
      [id],
    ),
    queryOne<{ front: boolean; back: boolean; updated_at: Date }>(
      `SELECT front_photo_id IS NOT NULL AS front, back_photo_id IS NOT NULL AS back, updated_at FROM member_card_designs WHERE member_id = $1`,
      [id],
    ),
    queryOne<Record<string, number | string | null>>(
      `SELECT
         (SELECT count(*)::int FROM offer_redemptions WHERE member_id = $1 AND status = 'redeemed') AS redemptions,
         (SELECT COALESCE(sum(savings), 0)::text FROM offer_redemptions WHERE member_id = $1 AND status = 'redeemed') AS saved,
         (SELECT count(*)::int FROM membership_periods WHERE member_id = $1) AS memberships,
         (SELECT count(*)::int FROM membership_requests WHERE member_id = $1) AS requests,
         (SELECT count(*)::int FROM member_selected_interests WHERE member_id = $1 AND removed_at IS NULL) AS interests,
         (SELECT count(*)::int FROM member_favorite_offers WHERE member_id = $1 AND removed_at IS NULL) AS liked_offers,
         (SELECT count(*)::int FROM member_favorite_branches WHERE member_id = $1 AND removed_at IS NULL) AS liked_branches,
         (SELECT count(*)::int FROM member_favorite_partners WHERE member_id = $1 AND removed_at IS NULL) AS liked_partners,
         (SELECT count(*)::int FROM member_sign_ins WHERE member_id = $1) AS sign_ins,
         (SELECT count(*)::int FROM member_devices WHERE member_id = $1) AS devices,
         (SELECT count(*)::int FROM member_app_sessions WHERE member_id = $1) AS sessions,
         (SELECT count(*)::int FROM notifications WHERE member_id = $1) AS notifications,
         (SELECT count(*)::int FROM notifications WHERE member_id = $1 AND read_at IS NULL) AS unread,
         (SELECT count(*)::int FROM member_recent_searches WHERE member_id = $1) AS searches,
         (SELECT count(*)::int FROM member_usage_events WHERE member_id = $1) AS activity,
         (SELECT count(*)::int FROM qr_scans WHERE member_id = $1) AS scans,
         (SELECT count(*)::int FROM partner_applications WHERE member_id = $1) AS applications,
         (SELECT count(*)::int FROM card_requests WHERE member_id = $1) AS card_requests,
         (SELECT count(*)::int FROM feedback_tickets WHERE member_id = $1) AS support,
         (SELECT count(*)::int FROM app_feedback WHERE member_id = $1) AS feedback`,
      [id],
    ),
    queryOne<{ kind: string; card_type_key: string; amount: string; created_at: Date; expires_at: Date | null }>(
      `SELECT kind, card_type_key, amount::text, created_at, expires_at FROM membership_requests WHERE member_id = $1 AND status = 'pending_payment' LIMIT 1`,
      [id],
    ),
    queryRows<{ type_key: string; name_en: string; name_ar: string }>(
      `SELECT s.type_key, t.name_en, t.name_ar FROM member_notification_settings s JOIN notification_types t ON t.key = s.type_key
       WHERE s.member_id = $1 AND NOT s.enabled ORDER BY t.sort_order`,
      [id],
    ),
    member.cardType ? queryOne<{ is_free: boolean }>(`SELECT is_free FROM card_types WHERE key = $1`, [member.cardType]) : null,
  ]);
  const c = counts ?? {};
  const n = (key: string) => Number(c[key] ?? 0);
  return {
    member,
    card: {
      /** The member's own QR is active (scanned by partners); how many were replaced before */
      /** The card type is the Free card (no physical card); null without a card type */
      isFree: cardType ? cardType.is_free : null,
      hasQr: qr !== null,
      qrIssuedAt: toIso(qr?.issued_at ?? null),
      qrReplacedCount: qr?.replaced_count ?? 0,
      /** The member put their own photos on the card (front / back) */
      design: design ? { front: design.front, back: design.back, updatedAt: toIso(design.updated_at) } : null,
    },
    /** A membership change waiting for payment */
    openRequest: openRequest
      ? { kind: openRequest.kind, cardType: openRequest.card_type_key, amount: Number(openRequest.amount), createdAt: toIso(openRequest.created_at), expiresAt: toIso(openRequest.expires_at) }
      : null,
    /** Notification types the member turned off in the app */
    notificationsOff: turnedOff.map((t) => ({ key: t.type_key, name: pick(t.name_en, t.name_ar, locale) })),
    /** Total saved with redeemed offers */
    totalSaved: Number(c.saved ?? 0),
    /** How many rows each section (tab) has */
    counts: {
      redemptions: n("redemptions"),
      memberships: n("memberships"),
      requests: n("requests"),
      interests: n("interests"),
      likedOffers: n("liked_offers"),
      likedBranches: n("liked_branches"),
      likedPartners: n("liked_partners"),
      signIns: n("sign_ins"),
      devices: n("devices"),
      sessions: n("sessions"),
      notifications: n("notifications"),
      unreadNotifications: n("unread"),
      searches: n("searches"),
      activity: n("activity"),
      scans: n("scans"),
      applications: n("applications"),
      cardRequests: n("card_requests"),
      support: n("support"),
      feedback: n("feedback"),
    },
  };
}

// ---------------------------------------------------------------- sections (tabs), one page at a time

type Row = Record<string, unknown>;
interface Section {
  /** FROM ... WHERE ... (with $1 = the member) */
  from: string;
  select: string;
  order: string;
  present: (row: Row, locale: Locale) => Record<string, unknown>;
}

const d = (v: unknown) => (v instanceof Date ? v.toISOString() : ((v as string | null) ?? null));
const s = (v: unknown) => (v as string | null) ?? null;

const SECTIONS: Record<string, Section> = {
  // Offers used (and claims that weren't completed)
  redemptions: {
    select: `r.id, r.status, r.source, r.offer_id, r.offer_title_en, r.offer_title_ar, r.partner_id, r.partner_name, r.branch_name,
             r.card_type_key, r.original_price::text, r.offer_price::text, r.savings::text, r.currency, r.claimed_at, r.redeemed_at,
             r.available_again_at, r.voided_at, r.void_reason, r.created_at`,
    from: `offer_redemptions r WHERE r.member_id = $1`,
    order: `COALESCE(r.redeemed_at, r.claimed_at, r.created_at) DESC`,
    present: (r, locale) => ({
      id: r.id,
      /** claimed | redeemed | expired | cancelled | voided */
      status: r.status,
      /** app_qr | card_qr | code */
      source: r.source,
      offer: { id: r.offer_id, title: pick(s(r.offer_title_en), s(r.offer_title_ar), locale) },
      partner: { id: r.partner_id, name: r.partner_name },
      branchName: r.branch_name,
      cardType: r.card_type_key,
      originalPrice: money(s(r.original_price)),
      offerPrice: money(s(r.offer_price)),
      savings: money(s(r.savings)),
      currency: r.currency,
      redeemedAt: d(r.redeemed_at),
      claimedAt: d(r.claimed_at),
      availableAgainAt: d(r.available_again_at),
      voidedAt: d(r.voided_at),
      voidReason: r.void_reason,
    }),
  },
  // Every membership period (current and past)
  memberships: {
    select: `p.id, p.period, p.start_date::text, p.end_date::text, p.card_type, t.name_en, t.name_ar, p.source, p.note, p.ended_early_at, p.created_at, u.name AS created_by_name`,
    from: `membership_periods p LEFT JOIN card_types t ON t.key = p.card_type LEFT JOIN users u ON u.id = p.created_by WHERE p.member_id = $1`,
    order: `p.start_date DESC, p.created_at DESC`,
    present: (r, locale) => ({
      id: r.id,
      cardType: { key: r.card_type, name: pick(s(r.name_en), s(r.name_ar), locale) ?? r.card_type },
      period: r.period,
      startDate: r.start_date,
      endDate: r.end_date,
      /** card_request | app_signup | renewal | app_choice | app_upgrade | app_renewal | ... */
      source: r.source,
      note: r.note,
      endedEarlyAt: d(r.ended_early_at),
      createdBy: r.created_by_name ?? null,
      createdAt: d(r.created_at),
    }),
  },
  // Membership changes the member asked for in the app (choose, upgrade, renew) and their payment
  requests: {
    select: `q.id, q.kind, q.card_type_key, t.name_en, t.name_ar, q.period_key, q.amount::text, q.currency, q.status, q.starts_on::text, q.completed_at, q.created_at`,
    from: `membership_requests q LEFT JOIN card_types t ON t.key = q.card_type_key WHERE q.member_id = $1`,
    order: `q.created_at DESC`,
    present: (r, locale) => ({
      id: r.id,
      kind: r.kind,
      cardType: { key: r.card_type_key, name: pick(s(r.name_en), s(r.name_ar), locale) ?? r.card_type_key },
      period: r.period_key,
      amount: money(s(r.amount)),
      currency: r.currency,
      status: r.status,
      startsOn: r.starts_on,
      completedAt: d(r.completed_at),
      createdAt: d(r.created_at),
    }),
  },
  // The sub-categories the member picked in the app ("Your interests"), including ones taken out
  interests: {
    select: `i.category_id, c.name_en, c.name_ar, pc.name_en AS parent_en, pc.name_ar AS parent_ar, i.selected_at, i.removed_at`,
    from: `member_selected_interests i JOIN categories c ON c.id = i.category_id LEFT JOIN categories pc ON pc.id = c.parent_id WHERE i.member_id = $1`,
    order: `i.removed_at IS NOT NULL, i.selected_at DESC`,
    present: (r, locale) => ({
      id: r.category_id,
      name: pick(s(r.name_en), s(r.name_ar), locale),
      parentName: pick(s(r.parent_en), s(r.parent_ar), locale),
      likedAt: d(r.selected_at),
      removedAt: d(r.removed_at),
    }),
  },
  likedOffers: {
    select: `f.offer_id, o.title_en, o.title_ar, o.status, p.id AS partner_id, p.name_en AS partner_en, p.name_ar AS partner_ar, f.liked_at, f.removed_at`,
    from: `member_favorite_offers f JOIN offers o ON o.id = f.offer_id JOIN partners p ON p.id = o.partner_id WHERE f.member_id = $1`,
    order: `f.removed_at IS NOT NULL, f.liked_at DESC`,
    present: (r, locale) => ({
      id: r.offer_id,
      title: pick(s(r.title_en), s(r.title_ar), locale),
      partner: { id: r.partner_id, name: pick(s(r.partner_en), s(r.partner_ar), locale) },
      isActive: r.status === "active",
      likedAt: d(r.liked_at),
      /** Taken out of My List (kept) */
      removedAt: d(r.removed_at),
    }),
  },
  likedBranches: {
    select: `f.branch_id, b.name_en, b.name_ar, b.status, p.id AS partner_id, p.name_en AS partner_en, p.name_ar AS partner_ar, f.liked_at, f.removed_at`,
    from: `member_favorite_branches f JOIN partner_branches b ON b.id = f.branch_id JOIN partners p ON p.id = b.partner_id WHERE f.member_id = $1`,
    order: `f.removed_at IS NOT NULL, f.liked_at DESC`,
    present: (r, locale) => ({
      id: r.branch_id,
      name: pick(s(r.name_en), s(r.name_ar), locale),
      partner: { id: r.partner_id, name: pick(s(r.partner_en), s(r.partner_ar), locale) },
      isActive: r.status === "active",
      likedAt: d(r.liked_at),
      removedAt: d(r.removed_at),
    }),
  },
  likedPartners: {
    select: `f.partner_id, p.name_en, p.name_ar, p.status, f.liked_at, f.removed_at`,
    from: `member_favorite_partners f JOIN partners p ON p.id = f.partner_id WHERE f.member_id = $1`,
    order: `f.removed_at IS NOT NULL, f.liked_at DESC`,
    present: (r, locale) => ({
      id: r.partner_id,
      name: pick(s(r.name_en), s(r.name_ar), locale),
      isActive: r.status === "active",
      likedAt: d(r.liked_at),
      removedAt: d(r.removed_at),
    }),
  },
  // Sign-in attempts in the app (successful or not)
  signIns: {
    select: `id, method, success, failure_code, platform, device_model, os_version, app_version, ip, created_at`,
    from: `member_sign_ins WHERE member_id = $1`,
    order: `created_at DESC`,
    present: (r) => ({
      id: r.id,
      method: r.method,
      success: r.success,
      failureCode: r.failure_code,
      platform: r.platform,
      deviceModel: r.device_model,
      osVersion: r.os_version,
      appVersion: r.app_version,
      ip: r.ip,
      at: d(r.created_at),
    }),
  },
  devices: {
    select: `id, platform, os_version, app_version, locale, is_active, inactive_reason, last_seen_at, created_at, fcm_token IS NOT NULL AS can_push`,
    from: `member_devices WHERE member_id = $1`,
    order: `is_active DESC, last_seen_at DESC`,
    present: (r) => ({
      id: r.id,
      platform: r.platform,
      osVersion: r.os_version,
      appVersion: r.app_version,
      language: r.locale,
      isActive: r.is_active,
      inactiveReason: r.inactive_reason,
      /** Push notifications can reach it */
      canPush: r.can_push,
      lastSeenAt: d(r.last_seen_at),
      firstSeenAt: d(r.created_at),
    }),
  },
  // Time spent in the app, one row per app session
  sessions: {
    select: `id, platform, app_version, started_at, duration_seconds`,
    from: `member_app_sessions WHERE member_id = $1`,
    order: `started_at DESC`,
    present: (r) => ({ id: r.id, platform: r.platform, appVersion: r.app_version, startedAt: d(r.started_at), durationSeconds: r.duration_seconds }),
  },
  notifications: {
    select: `id, kind, title_en, title_ar, body_en, body_ar, push_status, email_status, read_at, created_at`,
    from: `notifications WHERE member_id = $1`,
    order: `created_at DESC`,
    present: (r, locale) => ({
      id: r.id,
      kind: r.kind,
      title: pick(s(r.title_en), s(r.title_ar), locale),
      body: pick(s(r.body_en), s(r.body_ar), locale),
      pushStatus: r.push_status,
      emailStatus: r.email_status,
      readAt: d(r.read_at),
      at: d(r.created_at),
    }),
  },
  searches: {
    select: `id, query, result_count, search_count, searched_at, removed_at`,
    from: `member_recent_searches WHERE member_id = $1`,
    order: `searched_at DESC`,
    present: (r) => ({ id: r.id, query: r.query, results: r.result_count, times: r.search_count, at: d(r.searched_at), removedAt: d(r.removed_at) }),
  },
  // What the member opened in the app (categories, partners, branches, offers, screens)
  activity: {
    select: `e.id, e.kind, e.screen, e.search_text, e.platform, e.occurred_at, c.name_en AS cat_en, c.name_ar AS cat_ar, p.name_en AS partner_en, p.name_ar AS partner_ar,
             b.name_en AS branch_en, b.name_ar AS branch_ar, o.title_en AS offer_en, o.title_ar AS offer_ar`,
    from: `member_usage_events e LEFT JOIN categories c ON c.id = e.category_id LEFT JOIN partners p ON p.id = e.partner_id
           LEFT JOIN partner_branches b ON b.id = e.branch_id LEFT JOIN offers o ON o.id = e.offer_id WHERE e.member_id = $1`,
    order: `e.occurred_at DESC`,
    present: (r, locale) => ({
      id: r.id,
      kind: r.kind,
      /** What was opened, in words */
      what:
        pick(s(r.offer_en), s(r.offer_ar), locale) ??
        pick(s(r.branch_en), s(r.branch_ar), locale) ??
        pick(s(r.partner_en), s(r.partner_ar), locale) ??
        pick(s(r.cat_en), s(r.cat_ar), locale) ??
        r.search_text ??
        r.screen ??
        null,
      partner: pick(s(r.partner_en), s(r.partner_ar), locale),
      /** The app screen's name (e.g. "card") when kind is screen: the dashboard shows it in words */
      screen: r.screen,
      platform: r.platform,
      at: d(r.occurred_at),
    }),
  },
  // Partner app scans of the member's QRs (any result)
  scans: {
    select: `q.id, q.qr_kind, q.result, q.scanned_at, p.name_en AS partner_en, p.name_ar AS partner_ar, b.name_en AS branch_en, b.name_ar AS branch_ar, u.name AS staff`,
    from: `qr_scans q LEFT JOIN partners p ON p.id = q.partner_id LEFT JOIN partner_branches b ON b.id = q.branch_id LEFT JOIN partner_users u ON u.id = q.partner_user_id WHERE q.member_id = $1`,
    order: `q.scanned_at DESC`,
    present: (r, locale) => ({
      id: r.id,
      kind: r.qr_kind,
      result: r.result,
      partner: pick(s(r.partner_en), s(r.partner_ar), locale),
      branch: pick(s(r.branch_en), s(r.branch_ar), locale),
      staff: r.staff,
      at: d(r.scanned_at),
    }),
  },
  applications: {
    select: `id, business_name, status, review_note, reviewed_at, partner_id, created_at`,
    from: `partner_applications WHERE member_id = $1`,
    order: `created_at DESC`,
    present: (r) => ({ id: r.id, businessName: r.business_name, status: r.status, reviewNote: r.review_note, decidedAt: d(r.reviewed_at), partnerId: r.partner_id, at: d(r.created_at) }),
  },
  cardRequests: {
    select: `r.id, r.card_type, t.name_en, t.name_ar, r.membership_period, r.status, r.note, r.requested_at, r.reviewed_at, u.name AS requested_by`,
    from: `card_requests r LEFT JOIN card_types t ON t.key = r.card_type LEFT JOIN users u ON u.id = r.requested_by WHERE r.member_id = $1`,
    order: `r.requested_at DESC`,
    present: (r, locale) => ({
      id: r.id,
      cardType: { key: r.card_type, name: pick(s(r.name_en), s(r.name_ar), locale) ?? r.card_type },
      period: r.membership_period,
      status: r.status,
      note: r.note,
      requestedBy: r.requested_by,
      requestedAt: d(r.requested_at),
      reviewedAt: d(r.reviewed_at),
    }),
  },
  // Their support tickets, latest activity first
  support: {
    select: `t.id, t.number, t.subject, t.category, t.status, t.priority, t.last_message_at, t.created_at`,
    from: `feedback_tickets t WHERE t.member_id = $1`,
    order: `t.last_message_at DESC`,
    present: (r) => ({
      id: r.id,
      ticket: `FB-${r.number}`,
      subject: r.subject,
      category: r.category,
      status: r.status,
      priority: r.priority,
      lastMessageAt: d(r.last_message_at),
      at: d(r.created_at),
    }),
  },
  // Their one-way feedback from the app (issue / improvement / general), newest first
  feedback: {
    select: `f.id, f.type, f.message, f.platform, f.app_version, f.reviewed_at, f.created_at`,
    from: `app_feedback f WHERE f.member_id = $1`,
    order: `f.created_at DESC`,
    present: (r) => ({
      id: r.id,
      type: r.type,
      message: r.message,
      platform: r.platform,
      appVersion: r.app_version,
      reviewed: !!r.reviewed_at,
      at: d(r.created_at),
    }),
  },
  // Everything the member did, one list, newest first (for support: "what happened before it failed?")
  timeline: {
    select: `t.kind, t.at, t.detail, t.name_en, t.name_ar, t.place_en, t.place_ar, t.amount, t.platform`,
    from: `(
      SELECT CASE WHEN success THEN 'signIn' ELSE 'signInFailed' END AS kind, created_at AS at, CASE WHEN success THEN method ELSE COALESCE(failure_code, 'failed') END AS detail,
             NULL::text AS name_en, NULL::text AS name_ar, device_model AS place_en, NULL::text AS place_ar, NULL::text AS amount, platform
        FROM member_sign_ins WHERE member_id = $1
      UNION ALL
      SELECT 'searched', searched_at, result_count::text, query, NULL, NULL, NULL, NULL, NULL
        FROM member_recent_searches WHERE member_id = $1
      UNION ALL
      SELECT e.kind, e.occurred_at, COALESCE(e.screen, e.search_text),
             COALESCE(o.title_en, b.name_en, c.name_en), COALESCE(o.title_ar, b.name_ar, c.name_ar), p.name_en, p.name_ar, NULL, e.platform
        FROM member_usage_events e LEFT JOIN categories c ON c.id = e.category_id LEFT JOIN partners p ON p.id = e.partner_id
        LEFT JOIN partner_branches b ON b.id = e.branch_id LEFT JOIN offers o ON o.id = e.offer_id WHERE e.member_id = $1
      UNION ALL
      SELECT 'scan', q.scanned_at, q.result, b.name_en, b.name_ar, p.name_en, p.name_ar, NULL, q.platform
        FROM qr_scans q LEFT JOIN partners p ON p.id = q.partner_id LEFT JOIN partner_branches b ON b.id = q.branch_id WHERE q.member_id = $1
      UNION ALL
      SELECT 'redemption', COALESCE(r.redeemed_at, r.claimed_at, r.created_at), r.status, r.offer_title_en, r.offer_title_ar, r.partner_name, r.partner_name,
             CASE WHEN r.status = 'redeemed' THEN r.savings::text END, r.platform
        FROM offer_redemptions r WHERE r.member_id = $1
      UNION ALL
      SELECT 'notification', created_at, CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'unread' END, title_en, title_ar, NULL, NULL, NULL, NULL
        FROM notifications WHERE member_id = $1
      UNION ALL
      SELECT 'session', started_at, duration_seconds::text, NULL, NULL, NULL, NULL, NULL, platform
        FROM member_app_sessions WHERE member_id = $1
    ) t`,
    order: `t.at DESC`,
    present: (r, locale) => ({
      /**
       * signIn | signInFailed | searched (typed a search) | search (opened a search result) | category | screen | partner
       * | branch | offer | scan | redemption | notification | session
       */
      kind: r.kind,
      at: d(r.at),
      /**
       * signIn: method; signInFailed: failure code; searched: result count; screen: its name; search: the text;
       * scan: result; redemption: status; notification: read | unread; session: seconds in the app
       */
      detail: r.detail,
      /** What it was about: the offer, branch, category, search text, scanning branch or notification title */
      name: pick(s(r.name_en), s(r.name_ar), locale),
      /** Where: the partner (or the device model for a sign-in) */
      place: pick(s(r.place_en), s(r.place_ar), locale),
      /** Saved with a redemption */
      amount: r.amount === null ? null : Number(r.amount),
      platform: r.platform,
    }),
  },
};

export const MEMBER_SECTIONS = Object.keys(SECTIONS) as [string, ...string[]];

/** GET /members/{id}/history/{section}?page=&pageSize=: one page of a section, newest first. */
export async function getMemberSection(id: string, section: string, page: number, pageSize: number, locale: Locale) {
  const def = SECTIONS[section];
  if (!def) throw new AppError("SECTION_NOT_FOUND", "Unknown section");
  if (!isUuid(id) || !(await queryOne(`SELECT 1 FROM members WHERE id = $1`, [id]))) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  const [rows, total] = await Promise.all([
    queryRows<Row>(`SELECT ${def.select} FROM ${def.from} ORDER BY ${def.order} LIMIT $2 OFFSET $3`, [id, pageSize, (page - 1) * pageSize]),
    queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM ${def.from}`, [id]),
  ]);
  const count = total?.n ?? 0;
  return { section, items: rows.map((r) => def.present(r, locale)), total: count, page, pageSize, hasMore: page * pageSize < count };
}
