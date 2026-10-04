import type { Locale } from "@/config/constants";
import { queryOne, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { findDefaultFreeCardType } from "@/modules/auth/auth.repository";
import { chooseCard } from "@/modules/auth/auth.service";
import type { MembershipPeriod } from "@/config/constants";
import { getProfile } from "./profile.service";

// The member changes their membership in the app:
//   * cancel: back to the Free card at once (the paid period ends today);
//   * upgrade: a higher card type (e.g. Premium -> VIP), starting today, for the period chosen.
// Nothing is deleted: the history (membership_periods) keeps every period, with a note saying what
// happened; the note of the current period shows in the dashboard. Payment isn't handled yet: an
// upgrade starts right away, like choosing a membership after sign-up.

type Current = { plan: string | null; period: string | null; is_free: boolean; type_en: string | null; period_en: string | null };

async function lockCurrent(memberId: string, q: Queryable) {
  return queryOne<Current>(
    `SELECT m.plan, m.membership_period AS period, COALESCE(t.is_free, true) AS is_free, t.name_en AS type_en, p.name_en AS period_en
     FROM members m LEFT JOIN card_types t ON t.key = m.plan LEFT JOIN periods p ON p.key = m.membership_period
     WHERE m.id = $1 FOR UPDATE OF m`,
    [memberId],
    q,
  );
}

/** Ends the member's current period today (kept, with the note). */
async function endCurrentPeriod(memberId: string, note: string, q: Queryable) {
  await q.query(
    `UPDATE membership_periods SET end_date = LEAST(COALESCE(end_date, CURRENT_DATE), CURRENT_DATE), ended_early_at = now(),
       note = CASE WHEN note IS NULL THEN $2 ELSE note || ' · ' || $2 END
     WHERE id = (SELECT id FROM membership_periods WHERE member_id = $1 ORDER BY start_date DESC, created_at DESC LIMIT 1)`,
    [memberId, note],
  );
}

/** A card type's level: its lowest monthly price (after discount) among the periods it's offered for. */
async function monthlyPrice(cardType: string, q: Queryable) {
  const row = await queryOne<{ monthly: string | null; free: boolean }>(
    `SELECT t.is_free AS free,
            (SELECT min(cp.price * (1 - cp.discount_percent / 100) / p.months) FROM card_type_prices cp JOIN periods p ON p.key = cp.period_key
             WHERE cp.card_type_key = t.key AND cp.is_active AND p.months IS NOT NULL)::text AS monthly
     FROM card_types t WHERE t.key = $1`,
    [cardType],
    q,
  );
  if (!row || row.free) return 0;
  return Number(row.monthly ?? 0);
}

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

/** POST /profile/membership/upgrade { cardType, membershipPeriod? }: a higher card type, from today. */
export async function upgradeMembership(memberId: string, cardType: string, period: MembershipPeriod | undefined, locale: Locale) {
  await withTransaction(async (tx) => {
    const current = await lockCurrent(memberId, tx);
    if (!current) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
    // The same period as now when the new card offers it, unless one was chosen
    const wanted = period ?? (current.period && current.period !== "none" ? (current.period as MembershipPeriod) : undefined);
    const target = await chooseCard(cardType, wanted).catch(async (error) => {
      if (!period && error instanceof AppError && error.code === "MEMBERSHIP_PERIOD_NOT_OFFERED") return chooseCard(cardType, undefined);
      throw error;
    });
    if (target.cardType === current.plan) throw new AppError("ALREADY_ON_THIS_CARD", "You already have this card");
    const [from, to] = await Promise.all([current.plan ? monthlyPrice(current.plan, tx) : 0, monthlyPrice(target.cardType, tx)]);
    if (target.period === "none" || to <= from) {
      throw new AppError("NOT_AN_UPGRADE", "Choose a higher card than your current one. To go back to the Free card, cancel your membership.");
    }
    const names = await queryOne<{ name: string }>(`SELECT name_en AS name FROM card_types WHERE key = $1`, [target.cardType], tx);
    const note = `Upgraded by the member from ${current.type_en ?? current.plan ?? "no card"} to ${names?.name ?? target.cardType}`;
    await endCurrentPeriod(memberId, note, tx);
    const { rows } = await tx.query<{ start_date: string; end_date: string | null }>(
      `UPDATE members SET plan = $2, membership_period = $3, membership_start = CURRENT_DATE,
         membership_end = (SELECT (CURRENT_DATE + make_interval(months => p.months) - interval '1 day')::date FROM periods p WHERE p.key = $3),
         card_number = COALESCE(card_number, next_card_number()), card_activated_at = COALESCE(card_activated_at, now())
       WHERE id = $1 RETURNING membership_start::text AS start_date, membership_end::text AS end_date`,
      [memberId, target.cardType, target.period],
    );
    await tx.query(
      `INSERT INTO membership_periods (member_id, period, start_date, end_date, card_type, source, note) VALUES ($1, $2, $3, $4, $5, 'upgrade', $6)`,
      [memberId, target.period, rows[0].start_date, rows[0].end_date, target.cardType, note],
    );
  });
  return getProfile(memberId, locale);
}
