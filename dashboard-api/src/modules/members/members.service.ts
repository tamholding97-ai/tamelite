import type { Locale } from "@/config/constants";
import { isUniqueViolation, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { requireActiveCardType } from "@/modules/card-types/card-types.service";
import { findCardTypeByKey } from "@/modules/card-types/card-types.repository";
import { isUuid, toIso } from "@/utils/validation";
import {
  findMemberById,
  findMemberConflict,
  listMembers,
  lockMember,
  setMemberPlan,
  turnOffTwoFactor,
  setMemberStatus,
  updateMember,
} from "./members.repository";
import type { Member, MemberRow } from "./members.types";
import type { ChangeMemberStatusBody, ListMembersQuery, RenewMemberBody, UpdateMemberBody } from "./members.validation";
import { isPeriodOffered } from "@/modules/card-types/card-types.repository";
import { startMembershipPeriod } from "@/modules/membership/membership.repository";
import { membershipRenewed } from "@/modules/notifications/notifications.templates";
import { notifyMember } from "@/modules/notifications/notifications.service";

const notFound = () => new AppError("MEMBER_NOT_FOUND", "Member not found");
const deactivatedError = () => new AppError("MEMBER_DEACTIVATED", "This member has been deactivated");
const deletedError = () => new AppError("MEMBER_DELETED", "This member deleted their account");
const emailTaken = () => new AppError("MEMBER_EMAIL_EXISTS", "A member with this email already exists");
const phoneTaken = () => new AppError("MEMBER_PHONE_EXISTS", "A member with this mobile number already exists");

/** Unique index -> error, for changes that race past the checks. */
function conflictError(error: unknown) {
  const index = isUniqueViolation(error) ? (error as { constraint?: string }).constraint : undefined;
  if (index === "members_email_unique") return emailTaken();
  if (index === "members_phone_unique") return phoneTaken();
  return error;
}

const present = (row: MemberRow, locale: Locale): Member => ({
  id: row.id,
  name: row.name,
  email: row.email,
  phone: row.phone,
  status: row.status,
  source: row.source,
  cardType: row.plan,
  cardTypeName: row.card_type_name_en
    ? localized(row as unknown as Record<string, unknown>, "card_type_name", locale)
    : row.plan,
  cardActivatedAt: toIso(row.card_activated_at),
  mustChangePassword: row.must_change_password,
  createdAt: toIso(row.created_at),
  statusChangedAt: toIso(row.status_changed_at),
  statusChangedBy: row.status_changed_by ? { id: row.status_changed_by, name: row.status_changed_by_name ?? "" } : null,
  closedByMember: row.status === "deleted" && Boolean(row.closed_by_member_at),
  twoFactorEnabled: row.two_factor_enabled,
  closeReason: row.close_reason,
  cardNumber: row.card_number,
  membershipPeriod: row.membership_period,
  membershipStart: row.membership_start,
  membershipEnd: row.membership_end,
  /** What happened to the current membership (e.g. cancelled or upgraded by the member) */
  membershipNote: row.membership_note,
  daysLeft: row.days_left,
  lastActiveAt: toIso(row.last_active_at),
  timeOnAppSeconds: row.app_time_seconds ?? 0,
  /** What they saved with offers so far */
  totalSaved: Number(row.total_saved ?? 0),
});

export async function getMembers(query: ListMembersQuery, locale: Locale) {
  const { rows, total } = await listMembers(query);
  return { items: rows.map((row) => present(row, locale)), total, page: query.page, pageSize: query.pageSize };
}

export async function getMember(id: string, locale: Locale) {
  const row = isUuid(id) ? await findMemberById(id) : null;
  if (!row) throw notFound();
  return present(row, locale);
}

/** Super admin: change a member's details. Email and mobile number stay unique among members. */
export async function editMember(id: string, input: UpdateMemberBody, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  if (!input.email && !input.phone) throw new AppError("EMAIL_OR_PHONE_REQUIRED", "Enter an email or a mobile number");
  await withTransaction(async (tx) => {
    const member = await lockMember(id, tx);
    if (!member) throw notFound();
    if (member.status === "deleted") throw deletedError();
    if (member.status === "deactivated") throw deactivatedError();
    // A type they already hold stays allowed even if it has since been deactivated
    if (input.cardType && input.cardType !== member.plan) await requireActiveCardType(input.cardType);

    const taken = await findMemberConflict(input.email, input.phone, id, tx);
    if (taken.email) throw emailTaken();
    if (taken.phone) throw phoneTaken();
    await updateMember(id, input, tx).catch((error) => {
      throw conflictError(error);
    });
  });
  return getMember(id, locale);
}

/**
 * Super admin changes a member's status: active, suspended (temporary block) or deactivated (can't
 * sign in; email and phone stay reserved). Nothing is ever removed from the database.
 * Activating a member who has never had a membership (e.g. "waiting") starts one: the card type
 * (theirs, or `cardType`) and, for a paid card, `period` — one it's offered for. They get a card
 * number, like an approved card request.
 */
export async function changeMemberStatus(id: string, input: ChangeMemberStatusBody, changedBy: string, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const member = await lockMember(id, tx);
    if (!member) throw notFound();
    if (member.status === input.status) return; // already there
    if (member.status === "deleted") throw deletedError(); // the member's own choice; they can sign up again

    if (member.status === "deactivated" && input.status !== "active") throw deactivatedError();
    // An expired membership comes back through Renew, which starts a new period
    if (member.status === "expired" && input.status === "active") {
      throw new AppError("MEMBERSHIP_EXPIRED", "This membership has ended. Renew it to reactivate the member.");
    }
    if (input.status === "active" && member.status === "deactivated") {
      // Their email or phone may have been registered by someone else since
      const taken = await findMemberConflict(member.email, member.phone, id, tx);
      if (taken.email) throw emailTaken();
      if (taken.phone) throw phoneTaken();
    }
    if (input.status === "active" && !member.membership_period) {
      const cardType = input.cardType ?? member.plan;
      if (!cardType) throw new AppError("MEMBER_HAS_NO_CARD", "Choose a card type to activate this member");
      const type = cardType === member.plan ? await findCardTypeByKey(cardType) : await requireActiveCardType(cardType);
      if (!type) throw new AppError("CARD_TYPE_NOT_FOUND", "Card type not found or inactive");
      let period = "none"; // free cards: no period
      if (!type.is_free) {
        if (!input.period) throw new AppError("MEMBERSHIP_PERIOD_REQUIRED", "Choose a membership period for a paid card type");
        if (!(await isPeriodOffered(cardType, input.period, tx))) {
          throw new AppError("MEMBERSHIP_PERIOD_NOT_OFFERED", "This card type isn't offered for that period");
        }
        period = input.period;
      }
      await setMemberPlan(id, cardType, tx);
      await startMembershipPeriod({ memberId: id, period, source: "approval", createdBy: changedBy }, tx);
    }
    await setMemberStatus(id, input.status, changedBy, tx).catch((error) => {
      throw conflictError(error);
    });
  });
  return getMember(id, locale);
}

/**
 * Super admin renews a membership. The new period starts the day after the current end date if
 * it hasn't passed yet (no gap, no overlap), otherwise today; the start and end dates move to the
 * new period and the old one stays in the membership history. An expired member becomes active.
 */
export async function renewMember(id: string, input: RenewMemberBody, renewedBy: string, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const member = await lockMember(id, tx);
    if (!member) throw notFound();
    if (member.status === "deleted") throw deletedError();
    if (member.status === "deactivated") throw deactivatedError();
    if (!member.plan) throw new AppError("MEMBER_HAS_NO_CARD", "Give this member a card type before renewing");
    if (member.membership_period === "lifetime") {
      throw new AppError("MEMBERSHIP_IS_LIFETIME", "This member has a lifetime membership; there's nothing to renew");
    }
    if (await isFreeCardType(member.plan, tx)) {
      throw new AppError("FREE_CARD_NO_RENEWAL", "Free cards have no period; there's nothing to renew");
    }
    if (!(await isPeriodOffered(member.plan, input.period, tx))) {
      throw new AppError("MEMBERSHIP_PERIOD_NOT_OFFERED", "This member's card type isn't offered for that period");
    }
    return startMembershipPeriod({ memberId: id, period: input.period, source: "renewal", createdBy: renewedBy }, tx);
  }).then((period) => notifyMember(id, "membership_renewed", membershipRenewed({ endDate: period.endDate })));
  return getMember(id, locale);
}

/**
 * Super admin turns off a member's two-factor authentication (after checking who they are, when
 * they've lost their phone and backup codes). They then sign in with just their password or code.
 */
export async function disableMemberTwoFactor(id: string, adminId: string, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const member = await lockMember(id, tx);
    if (!member) throw notFound();
    if (!(await turnOffTwoFactor(id, adminId, tx))) {
      throw new AppError("TWO_FACTOR_NOT_ENABLED", "Two-factor authentication is already off for this member");
    }
  });
  return getMember(id, locale);
}

/** Whether a card type is free (price 0). */
async function isFreeCardType(key: string, q: Queryable) {
  const { rows } = await q.query<{ free: boolean }>(`SELECT is_free AS free FROM card_types WHERE key = $1`, [key]);
  return Boolean(rows[0]?.free);
}
