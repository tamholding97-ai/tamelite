import type { Locale, MembershipPeriod } from "@/config/constants";
import { env } from "@/config/env";
import { queryOne, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { findDefaultFreeCardType } from "@/modules/auth/auth.repository";
import { chooseCard } from "@/modules/auth/auth.service";
import { getProfile } from "./profile.service";

// The member's membership in the app:
//   * choose: a paid card after sign-up (or after it ended / was cancelled), from today;
//   * upgrade: a higher card type (a higher priority, set in Card Types; e.g. Premium -> VIP): the full price of the new card, from today;
//     the days left on the old card are not carried over;
//   * renew: their paid card again. While it runs: only in its last 15 days, once (the new period
//     starts the day after it ends). After it ended: any time, from today;
//   * cancel: back to the Free card at once.
// Choose, upgrade and renew are membership requests with their price (membership_requests). With
// payments connected (PAYMENTS_ENABLED) a paid request waits for the payment (30 minutes); until then
// a paid request is refused (PAYMENT_UNAVAILABLE; MEMBERSHIP_WITHOUT_PAYMENT completes it at once, for
// development and tests only). A member can't send another while one is pending (the database enforces it).
// Nothing is deleted: the history (membership_periods) keeps every period, with notes.

const RENEW_WINDOW_DAYS = 15;
const PENDING_MINUTES = 30;
const paymentsEnabled = () => env().PAYMENTS_ENABLED;

type Kind = "choose" | "upgrade" | "renew";

type Current = {
  plan: string | null;
  period: string | null;
  status: string;
  is_free: boolean;
  type_en: string | null;
  period_en: string | null;
  start_date: string | null;
  end_date: string | null;
  days_left: number | null;
  future_start: boolean;
};

async function lockCurrent(memberId: string, q: Queryable) {
  return queryOne<Current>(
    `SELECT m.plan, m.membership_period AS period, m.status, COALESCE(t.is_free, true) AS is_free, t.name_en AS type_en, p.name_en AS period_en,
            m.membership_start::text AS start_date, m.membership_end::text AS end_date, (m.membership_end - CURRENT_DATE) AS days_left,
            COALESCE(m.membership_start > CURRENT_DATE, false) AS future_start
     FROM members m LEFT JOIN card_types t ON t.key = m.plan LEFT JOIN periods p ON p.key = m.membership_period
     WHERE m.id = $1 FOR UPDATE OF m`,
    [memberId],
    q,
  );
}

/** On a paid card that hasn't ended yet. */
const runningPaid = (c: Current) => c.status === "active" && !c.is_free && !!c.period && c.period !== "none" && (c.days_left === null || c.days_left >= 0);

/** Ends the member's current period today (kept, with the note). */
async function endCurrentPeriod(memberId: string, note: string, q: Queryable) {
  await q.query(
    `UPDATE membership_periods SET end_date = LEAST(COALESCE(end_date, CURRENT_DATE), CURRENT_DATE), ended_early_at = now(),
       note = CASE WHEN note IS NULL THEN $2 ELSE note || ' · ' || $2 END
     WHERE id = (SELECT id FROM membership_periods WHERE member_id = $1 ORDER BY start_date DESC, created_at DESC LIMIT 1)`,
    [memberId, note],
  );
}

/** A card type's place: its priority, set by the super admin (1 = the highest; no card = below every card). */
async function priorityOf(cardType: string | null, q: Queryable) {
  if (!cardType) return Infinity;
  const row = await queryOne<{ priority: number }>(`SELECT priority FROM card_types WHERE key = $1`, [cardType], q);
  return row?.priority ?? Infinity;
}

/** The price to pay for a card and period (after its discount). */
async function priceOf(cardType: string, period: string, q: Queryable) {
  const row = await queryOne<{ amount: string }>(
    `SELECT round(price * (1 - discount_percent / 100), 2)::text AS amount FROM card_type_prices WHERE card_type_key = $1 AND period_key = $2`,
    [cardType, period],
    q,
  );
  return Number(row?.amount ?? 0);
}

type RequestRow = { id: string; kind: Kind; card_type_key: string; period_key: string; amount: string; currency: string; status: string; starts_on: string | null; expires_at: Date | null; created_at: Date };

const presentRequest = (r: RequestRow) => ({
  id: r.id,
  /** choose | upgrade | renew */
  kind: r.kind,
  cardType: r.card_type_key,
  period: r.period_key,
  amount: Number(r.amount),
  currency: r.currency,
  /** pending_payment (waiting for the payment) | completed | cancelled | expired | failed */
  status: r.status,
  startsOn: r.starts_on,
  /** A pending request is cancelled by itself after this */
  expiresAt: r.expires_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
});

/** The member's pending request (timed-out ones are marked expired first), or null. */
async function openRequest(memberId: string, q: Queryable) {
  await q.query(`UPDATE membership_requests SET status = 'expired' WHERE member_id = $1 AND status = 'pending_payment' AND expires_at <= now()`, [memberId]);
  return queryOne<RequestRow>(
    `SELECT id, kind, card_type_key, period_key, amount::text, currency, status, starts_on::text, expires_at, created_at
     FROM membership_requests WHERE member_id = $1 AND status = 'pending_payment'`,
    [memberId],
    q,
  );
}

type Plan = { cardType: string; period: MembershipPeriod; startsAfterEnd: boolean; endNote: string | null; periodNote: string | null };

/** Puts the plan in place: the member's card and period, and a history row. */
async function applyPlan(memberId: string, kind: Kind, plan: Plan, q: Queryable) {
  if (plan.endNote) await endCurrentPeriod(memberId, plan.endNote, q);
  const { rows } = await q.query<{ start_date: string; end_date: string | null }>(
    `WITH current AS (
       SELECT CASE WHEN $4 THEN membership_end + 1 ELSE CURRENT_DATE END AS start_date, (SELECT months FROM periods WHERE key = $3) AS months
       FROM members WHERE id = $1
     )
     UPDATE members m SET plan = $2, membership_period = $3, membership_start = current.start_date,
       membership_end = CASE WHEN current.months IS NULL THEN NULL ELSE (current.start_date + make_interval(months => current.months) - interval '1 day')::date END,
       card_number = COALESCE(m.card_number, next_card_number()), card_activated_at = COALESCE(m.card_activated_at, now()),
       status = CASE WHEN m.status = 'expired' THEN 'active' ELSE m.status END,
       status_changed_at = CASE WHEN m.status = 'expired' THEN now() ELSE m.status_changed_at END
     FROM current WHERE m.id = $1
     RETURNING m.membership_start::text AS start_date, m.membership_end::text AS end_date`,
    [memberId, plan.cardType, plan.period, plan.startsAfterEnd],
  );
  const source = kind === "choose" ? "app_signup" : kind === "upgrade" ? "upgrade" : "renewal";
  await q.query(
    `INSERT INTO membership_periods (member_id, period, start_date, end_date, card_type, source, note) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [memberId, plan.period, rows[0].start_date, rows[0].end_date, plan.cardType, source, plan.periodNote],
  );
  return rows[0].start_date;
}

/**
 * One membership request: checks there's no pending one, works out the plan, then completes it at
 * once (payments not connected, or nothing to pay) or leaves it waiting for the payment.
 */
async function submit(memberId: string, kind: Kind, locale: Locale, resolve: (current: Current, q: Queryable) => Promise<Plan>) {
  const request = await withTransaction(async (tx) => {
    const current = await lockCurrent(memberId, tx);
    if (!current) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
    const pending = await openRequest(memberId, tx);
    if (pending) {
      throw new AppError("REQUEST_PENDING", "You already have a membership request waiting for payment. Finish or cancel it first.");
    }
    const plan = await resolve(current, tx);
    const amount = await priceOf(plan.cardType, plan.period, tx);
    // No payment gateway yet: a paid card can't be started (nothing free is given away)
    if (amount > 0 && !paymentsEnabled() && !env().MEMBERSHIP_WITHOUT_PAYMENT) {
      throw new AppError("PAYMENT_UNAVAILABLE", "Payments aren't available right now, so paid memberships can't be started yet. Please try again later.");
    }
    const waits = paymentsEnabled() && amount > 0;
    const startsOn = waits ? null : await applyPlan(memberId, kind, plan, tx);
    const { rows } = await tx.query<RequestRow>(
      `INSERT INTO membership_requests (member_id, kind, card_type_key, period_key, amount, status, starts_on, expires_at, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, ${waits ? `now() + make_interval(mins => ${PENDING_MINUTES})` : "NULL"}, ${waits ? "NULL" : "now()"})
       RETURNING id, kind, card_type_key, period_key, amount::text, currency, status, starts_on::text, expires_at, created_at`,
      [memberId, kind, plan.cardType, plan.period, amount, waits ? "pending_payment" : "completed", startsOn],
    );
    return rows[0];
  });
  return { ...(await getProfile(memberId, locale)), /** This request: completed, or waiting for the payment */ request: presentRequest(request) };
}

// ---------------------------------------------------------------- choose / upgrade / renew

/** POST /profile/membership { cardType, membershipPeriod? }: a membership after sign-up (or after it ended). */
export function chooseMembership(memberId: string, input: { cardType: string; membershipPeriod?: string }, locale: Locale) {
  return submit(memberId, "choose", locale, async (current) => {
    if (runningPaid(current)) throw new AppError("MEMBERSHIP_ALREADY_CHOSEN", "You already have a membership. To change it, upgrade it.");
    const card = await chooseCard(input.cardType, input.membershipPeriod as MembershipPeriod | undefined);
    return { cardType: card.cardType, period: card.period, startsAfterEnd: false, endNote: null, periodNote: null };
  });
}

/** POST /profile/membership/upgrade { cardType, membershipPeriod? }: a higher card, full price, from today. */
export function upgradeMembership(memberId: string, cardType: string, period: MembershipPeriod | undefined, locale: Locale) {
  return submit(memberId, "upgrade", locale, async (current, tx) => {
    // The same period as now when the new card offers it, unless one was chosen
    const wanted = period ?? (current.period && current.period !== "none" ? (current.period as MembershipPeriod) : undefined);
    const target = await chooseCard(cardType, wanted).catch(async (error) => {
      if (!period && error instanceof AppError && error.code === "MEMBERSHIP_PERIOD_NOT_OFFERED") return chooseCard(cardType, undefined);
      throw error;
    });
    if (target.cardType === current.plan) throw new AppError("ALREADY_ON_THIS_CARD", "You already have this card");
    const [from, to] = await Promise.all([priorityOf(current.plan, tx), priorityOf(target.cardType, tx)]);
    // Higher = a smaller priority number (1 is the top card)
    if (target.period === "none" || to >= from) {
      throw new AppError("NOT_AN_UPGRADE", "Choose a higher card than your current one. To go back to the Free card, cancel your membership.");
    }
    const names = await queryOne<{ name: string }>(`SELECT name_en AS name FROM card_types WHERE key = $1`, [target.cardType], tx);
    const note = `Upgraded by the member from ${current.type_en ?? current.plan ?? "no card"} to ${names?.name ?? target.cardType}`;
    return { cardType: target.cardType, period: target.period, startsAfterEnd: false, endNote: runningPaid(current) ? note : null, periodNote: note };
  });
}

/** POST /profile/membership/renew { membershipPeriod? }: the member's paid card again. */
export function renewMembership(memberId: string, period: MembershipPeriod | undefined, locale: Locale) {
  return submit(memberId, "renew", locale, async (current, tx) => {
    let cardType: string | undefined;
    let lastPeriod: MembershipPeriod | undefined;
    let startsAfterEnd = false;
    if (runningPaid(current)) {
      // While it runs: once, in its last 15 days; the new period follows the current one
      if (current.period === "lifetime" || current.end_date === null) throw new AppError("MEMBERSHIP_IS_LIFETIME", "Your membership never ends: there's nothing to renew");
      if (current.future_start) throw new AppError("ALREADY_RENEWED", "Your next membership period is already booked");
      if ((current.days_left ?? 0) > RENEW_WINDOW_DAYS) {
        const opens = await queryOne<{ day: string }>(`SELECT ($1::date - $2::int)::text AS day`, [current.end_date, RENEW_WINDOW_DAYS], tx);
        throw new AppError("RENEWAL_NOT_OPEN", `You can renew from ${opens?.day ?? "15 days before it ends"}, 15 days before your membership ends.`);
      }
      cardType = current.plan!;
      lastPeriod = current.period as MembershipPeriod;
      startsAfterEnd = true;
    } else {
      const last = await lastPaidMembership(memberId, tx);
      if (!last) throw new AppError("NOTHING_TO_RENEW", "You don't have a membership to renew yet. Choose one.");
      if (last.period === "lifetime") throw new AppError("MEMBERSHIP_IS_LIFETIME", "Your membership never ends: there's nothing to renew");
      cardType = last.card_type;
      lastPeriod = last.period as MembershipPeriod;
    }
    const card = await chooseCard(cardType, period ?? lastPeriod).catch(async (error) => {
      if (!period && error instanceof AppError && error.code === "MEMBERSHIP_PERIOD_NOT_OFFERED") return chooseCard(cardType, undefined);
      throw error;
    });
    return { cardType: card.cardType, period: card.period, startsAfterEnd, endNote: null, periodNote: "Renewed by the member in the app" };
  });
}

// ---------------------------------------------------------------- the pending request

/** GET /profile/membership/request: the request waiting for payment, or null. */
export async function getOpenRequest(memberId: string) {
  const row = await withTransaction((tx) => openRequest(memberId, tx));
  return { request: row ? presentRequest(row) : null };
}

/** DELETE /profile/membership/request: the member cancels the request waiting for payment. */
export async function cancelOpenRequest(memberId: string) {
  const row = await queryOne<RequestRow>(
    `UPDATE membership_requests SET status = 'cancelled' WHERE member_id = $1 AND status = 'pending_payment'
     RETURNING id, kind, card_type_key, period_key, amount::text, currency, status, starts_on::text, expires_at, created_at`,
    [memberId],
  );
  if (!row) throw new AppError("NO_PENDING_REQUEST", "There's no membership request waiting for payment");
  return { request: presentRequest(row) };
}

// ---------------------------------------------------------------- cancel the membership

/** POST /profile/membership/cancel: back to the Free card at once. */
export async function cancelMembership(memberId: string, reason: string | null, locale: Locale) {
  await withTransaction(async (tx) => {
    const current = await lockCurrent(memberId, tx);
    if (!current) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
    if (current.is_free || !current.period || current.period === "none") {
      throw new AppError("NO_MEMBERSHIP_TO_CANCEL", "You're on the Free card: there's no membership to cancel");
    }
    const free = await findDefaultFreeCardType(tx);
    if (!free) throw new AppError("FREE_CARD_MISSING", "The Free card isn't available right now. Please contact us.");
    const was = [current.type_en ?? current.plan, current.period_en ?? current.period].filter(Boolean).join(", ");
    const note = `Membership cancelled by the member (was ${was})${reason ? `: ${reason}` : ""}`.slice(0, 500);
    await endCurrentPeriod(memberId, note, tx);
    await tx.query(
      `UPDATE members SET plan = $2, membership_period = 'none', membership_start = CURRENT_DATE, membership_end = NULL WHERE id = $1`,
      [memberId, free],
    );
    await tx.query(
      `INSERT INTO membership_periods (member_id, period, start_date, end_date, card_type, source, note) VALUES ($1, 'none', CURRENT_DATE, NULL, $2, 'member_cancel', $3)`,
      [memberId, free, note],
    );
  });
  return getProfile(memberId, locale);
}

// ---------------------------------------------------------------- the state on the profile

type LastPaid = { card_type: string; period: string; end_date: string | null; type_en: string; type_ar: string; type_active: boolean; period_en: string | null; period_ar: string | null };

/** The member's latest paid membership (any status), or null when they never had one. */
async function lastPaidMembership(memberId: string, q?: Queryable) {
  return queryOne<LastPaid>(
    `SELECT mp.card_type, mp.period, mp.end_date::text, t.name_en AS type_en, t.name_ar AS type_ar, t.is_active AS type_active,
            p.name_en AS period_en, p.name_ar AS period_ar
     FROM membership_periods mp JOIN card_types t ON t.key = mp.card_type LEFT JOIN periods p ON p.key = mp.period
     WHERE mp.member_id = $1 AND NOT t.is_free AND mp.period <> 'none'
     ORDER BY mp.start_date DESC, mp.created_at DESC LIMIT 1`,
    [memberId],
    q,
  );
}

/**
 * For the profile: the paid membership's state, so the app shows "Membership expired", the Renew
 * button (when renewing is open) and a request waiting for payment.
 */
export async function membershipState(memberId: string, locale: Locale) {
  const [current, last, latest, pending] = await Promise.all([
    queryOne<Current & { opens_on: string | null }>(
      `SELECT m.plan, m.membership_period AS period, m.status, COALESCE(t.is_free, true) AS is_free, NULL AS type_en, NULL AS period_en,
              m.membership_start::text AS start_date, m.membership_end::text AS end_date, (m.membership_end - CURRENT_DATE) AS days_left,
              COALESCE(m.membership_start > CURRENT_DATE, false) AS future_start, (m.membership_end - ${RENEW_WINDOW_DAYS})::text AS opens_on
       FROM members m LEFT JOIN card_types t ON t.key = m.plan WHERE m.id = $1`,
      [memberId],
    ),
    lastPaidMembership(memberId),
    queryOne<{ source: string }>(`SELECT source FROM membership_periods WHERE member_id = $1 ORDER BY start_date DESC, created_at DESC LIMIT 1`, [memberId]),
    queryOne<RequestRow>(
      `SELECT id, kind, card_type_key, period_key, amount::text, currency, status, starts_on::text, expires_at, created_at
       FROM membership_requests WHERE member_id = $1 AND status = 'pending_payment' AND expires_at > now()`,
      [memberId],
    ),
  ]);
  const running = current ? runningPaid(current) : false;
  const status = running ? "active" : !last ? "none" : latest?.source === "member_cancel" ? "cancelled" : "expired";
  const lifetime = (running ? current!.period : last?.period) === "lifetime";
  const windowOpen = running ? !current!.future_start && current!.end_date !== null && (current!.days_left ?? 0) <= RENEW_WINDOW_DAYS : true;
  const ar = locale === "ar";
  return {
    /** active (a paid membership now) | expired (it ended: show "Membership expired" + Renew) | cancelled (the member cancelled it) | none (never had one) */
    status,
    /** The paid membership that ended (expired or cancelled); null otherwise */
    endedMembership:
      status === "expired" || status === "cancelled"
        ? {
            cardType: last!.card_type,
            cardTypeName: ar ? last!.type_ar || last!.type_en : last!.type_en,
            period: last!.period,
            periodName: (ar ? last!.period_ar || last!.period_en : last!.period_en) ?? last!.period,
            endedOn: last!.end_date,
          }
        : null,
    /** Show the Renew button: after it ended, or in the last 15 days of the current one (once) */
    canRenew: Boolean(last && last.type_active && !lifetime && windowOpen && !pending),
    /** While it runs: the first day renewing is possible (15 days before the end) */
    renewOpensOn: running && current!.end_date && !current!.future_start ? current!.opens_on : null,
    /** Already renewed: the next period is booked */
    renewed: running ? current!.future_start : false,
    /** The card the Renew button renews */
    renewCardType: last && last.type_active ? last.card_type : null,
    /** A request waiting for payment (no other can be sent until it's paid, cancelled or expired) */
    pendingRequest: pending ? presentRequest(pending) : null,
  };
}
