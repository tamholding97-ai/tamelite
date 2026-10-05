import type { Locale } from "@/config/constants";
import { db, isUniqueViolation, queryOne, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { sendMail, type MailResult } from "@/lib/mailer";
import { generateTemporaryPassword, hashPassword } from "@/lib/password";
import type { MembershipPeriod } from "@/config/constants";
import { findCardTypeByKey, isPeriodOffered } from "@/modules/card-types/card-types.repository";
import { requireActiveCardType } from "@/modules/card-types/card-types.service";
import { findMemberConflict, lockMember, setTemporaryPassword } from "@/modules/members/members.repository";
import { startMembershipPeriod } from "@/modules/membership/membership.repository";
import { cardApproved } from "@/modules/notifications/notifications.templates";
import { notifyMember } from "@/modules/notifications/notifications.service";
import { isUuid, toIso } from "@/utils/validation";
import {
  activateMemberCard,
  markCardRequestDeleted,
  findCardRequestById,
  findPendingConflict,
  insertCardRequest,
  insertMemberFromRequest,
  listCardRequests,
  lockCardRequest,
  lockMemberById,
  markReviewed,
  memberExists,
  updateCardRequest,
} from "./card-requests.repository";
import { welcomeMemberEmail } from "./card-requests.emails";
import type { CardRequest, CardRequestRow, ResendPasswordResult, ReviewResult } from "./card-requests.types";
import type {
  CreateCardRequestBody,
  ListCardRequestsQuery,
  ReviewCardRequestBody,
  UpdateCardRequestBody,
} from "./card-requests.validation";

const notFound = () => new AppError("CARD_REQUEST_NOT_FOUND", "Card request not found");

async function cardNumberOf(memberId: string, q: Queryable) {
  return (await queryOne<{ card_number: string | null }>(`SELECT card_number FROM members WHERE id = $1`, [memberId], q))?.card_number ?? null;
}

// Email and mobile number are unique per member, and per pending card request.
const CONFLICTS = {
  memberEmail: () => new AppError("MEMBER_EMAIL_EXISTS", "A member with this email already exists"),
  memberPhone: () => new AppError("MEMBER_PHONE_EXISTS", "A member with this mobile number already exists"),
  pendingEmail: () => new AppError("CARD_REQUEST_ALREADY_PENDING", "This email already has a pending card request"),
  pendingPhone: () => new AppError("CARD_REQUEST_PHONE_PENDING", "This mobile number already has a pending card request"),
};

// Unique index (migrations 002/005/012) -> error, for requests that race past the checks
const CONFLICT_BY_INDEX: Record<string, () => AppError> = {
  members_email_unique: CONFLICTS.memberEmail,
  members_phone_unique: CONFLICTS.memberPhone,
  card_requests_pending_email_unique: CONFLICTS.pendingEmail,
  card_requests_pending_phone_unique: CONFLICTS.pendingPhone,
};

function conflictError(error: unknown) {
  const index = isUniqueViolation(error) ? (error as { constraint?: string }).constraint : undefined;
  return (index && CONFLICT_BY_INDEX[index]?.()) || error;
}

const present = (row: CardRequestRow, locale: Locale): CardRequest => ({
  id: row.id,
  memberId: row.member_id,
  name: row.name,
  email: row.email,
  phone: row.phone,
  cardType: row.card_type,
  membershipPeriod: row.membership_period,
  cardTypeName: row.card_type_name_en
    ? localized(row as unknown as Record<string, unknown>, "card_type_name", locale)
    : row.card_type,
  status: row.status,
  note: row.note,
  requestedBy: row.requested_by ? { id: row.requested_by, name: row.requested_by_name ?? "" } : null,
  reviewedBy: row.reviewed_by ? { id: row.reviewed_by, name: row.reviewed_by_name ?? "" } : null,
  reviewedAt: toIso(row.reviewed_at),
  requestedAt: toIso(row.requested_at),
  deletedBy: row.deleted_by ? { id: row.deleted_by, name: row.deleted_by_name ?? "" } : null,
  deletedAt: toIso(row.deleted_at),
  canResendPassword:
    row.status === "approved" &&
    row.member_must_change_password === true &&
    row.member_status !== null &&
    row.member_status !== "deactivated" && row.member_status !== "deleted",
});

const deletedError = () => new AppError("CARD_REQUEST_DELETED", "This card request has been deleted");

export async function getCardRequests(query: ListCardRequestsQuery, locale: Locale) {
  const { rows, total } = await listCardRequests(query);
  return { items: rows.map((row) => present(row, locale)), total, limit: query.limit, offset: query.offset };
}

export async function getCardRequest(id: string, locale: Locale) {
  const row = isUuid(id) ? await findCardRequestById(id) : null;
  if (!row) throw notFound();
  return present(row, locale);
}

/**
 * A free card type has no period ("none") and never expires, so no period is chosen. Paid card
 * types need one of the periods they're offered for.
 */
async function periodFor(cardType: { key: string; is_free: boolean }, chosen: MembershipPeriod | undefined): Promise<MembershipPeriod> {
  if (cardType.is_free) return "none";
  if (!chosen) throw new AppError("MEMBERSHIP_PERIOD_REQUIRED", "Choose a membership period for a paid card type");
  if (!(await isPeriodOffered(cardType.key, chosen))) {
    throw new AppError("MEMBERSHIP_PERIOD_NOT_OFFERED", "This card type isn't offered for that period");
  }
  return chosen;
}

export async function addCardRequest(input: CreateCardRequestBody, requestedBy: string, locale: Locale) {
  const cardType = await requireActiveCardType(input.cardType);
  const membershipPeriod = await periodFor(cardType, input.membershipPeriod);
  if (input.memberId && !(await memberExists(input.memberId))) {
    throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  }
  // A new registration can't reuse a member's email or phone (a request for an existing member,
  // via memberId, only has to avoid everyone else's)
  const member = await findMemberConflict(input.email, input.phone, input.memberId ?? null);
  if (member.email) throw CONFLICTS.memberEmail();
  if (member.phone) throw CONFLICTS.memberPhone();
  const pending = await findPendingConflict(input.email, input.phone);
  if (pending.email) throw CONFLICTS.pendingEmail();
  if (pending.phone) throw CONFLICTS.pendingPhone();

  let id: string;
  try {
    id = await insertCardRequest({ ...input, membershipPeriod, requestedBy });
  } catch (error) {
    throw conflictError(error);
  }
  return getCardRequest(id, locale);
}

/** Super admin: change a pending request's details. Same uniqueness rules as adding one. */
export async function editCardRequest(id: string, input: UpdateCardRequestBody, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const request = await lockCardRequest(id, tx);
    if (!request) throw notFound();
    if (request.status === "deleted") throw deletedError();
    if (request.status !== "pending") {
      throw new AppError("CARD_REQUEST_NOT_EDITABLE", "Only pending card requests can be edited");
    }
    // A type the request already has stays allowed even if it has since been deactivated
    const cardType = input.cardType !== request.card_type ? await requireActiveCardType(input.cardType) : await findCardTypeByKey(input.cardType, tx);
    if (!cardType) throw new AppError("CARD_TYPE_NOT_FOUND", "Card type not found");
    const membershipPeriod = await periodFor(cardType!, input.membershipPeriod);

    const member = await findMemberConflict(input.email, input.phone, request.member_id, tx);
    if (member.email) throw CONFLICTS.memberEmail();
    if (member.phone) throw CONFLICTS.memberPhone();
    const pending = await findPendingConflict(input.email, input.phone, id, tx);
    if (pending.email) throw CONFLICTS.pendingEmail();
    if (pending.phone) throw CONFLICTS.pendingPhone();

    await updateCardRequest(id, { ...input, membershipPeriod }, tx).catch((error) => {
      throw conflictError(error);
    });
  });
  return getCardRequest(id, locale);
}

/**
 * Super admin: mark a pending or rejected request deleted. Nothing is removed from the database.
 * Approved ones can't be deleted: they're the record of how a member joined.
 */
export async function removeCardRequest(id: string, deletedBy: string, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const request = await lockCardRequest(id, tx);
    if (!request) throw notFound();
    if (request.status === "deleted") throw deletedError();
    if (request.status === "approved") {
      throw new AppError("CARD_REQUEST_NOT_DELETABLE", "Approved card requests can't be deleted");
    }
    await markCardRequestDeleted(id, deletedBy, tx);
  });
  return getCardRequest(id, locale);
}

/**
 * Approve or reject a pending request. Approving activates the linked member's card, or registers
 * a new member with a temporary password (returned once, never stored in plain text). If someone
 * registered with the same email or phone while the request waited, approval is refused.
 */
export async function reviewCardRequest(
  id: string,
  input: ReviewCardRequestBody,
  reviewerId: string,
  locale: Locale,
): Promise<ReviewResult> {
  if (!isUuid(id)) throw notFound();

  const outcome = await withTransaction(async (tx) => {
    const request = await lockCardRequest(id, tx);
    if (!request) throw notFound();
    if (request.status === "deleted") throw deletedError();
    if (request.status !== "pending") {
      throw new AppError("CARD_REQUEST_ALREADY_REVIEWED", "This card request has already been reviewed");
    }

    if (input.status === "rejected") {
      await markReviewed(id, { ...input, reviewedBy: reviewerId }, tx);
      return { member: null, membership: null, temporaryPassword: null };
    }
    // Requests added before membership periods existed have none: edit the request first
    const period = request.membership_period;
    if (!period) throw new AppError("CARD_REQUEST_PERIOD_MISSING", "Choose a membership period for this request before approving it");
    const startPeriod = (memberId: string) =>
      startMembershipPeriod({ memberId, period, source: "approval", createdBy: reviewerId, cardRequestId: id }, tx);

    const existing = request.member_id ? await lockMemberById(request.member_id, tx) : null;
    if (request.member_id && (!existing || existing.status === "deactivated" || existing.status === "deleted")) {
      throw new AppError("MEMBER_NOT_FOUND", "Member not found");
    }

    if (existing) {
      if (existing.status === "suspended") {
        throw new AppError("MEMBER_SUSPENDED", "This member is suspended. Reactivate them before approving a card.");
      }
      await activateMemberCard(existing.id, request.card_type, tx);
      const membership = await startPeriod(existing.id);
      await markReviewed(id, { ...input, reviewedBy: reviewerId, memberId: existing.id }, tx);
      return {
        member: { id: existing.id, name: existing.name, email: existing.email, isNew: false, cardNumber: await cardNumberOf(existing.id, tx) },
        membership,
        temporaryPassword: null,
      };
    }

    const taken = await findMemberConflict(request.email, request.phone, null, tx);
    if (taken.email) throw CONFLICTS.memberEmail();
    if (taken.phone) throw CONFLICTS.memberPhone();

    const temporaryPassword = generateTemporaryPassword();
    const memberId = await insertMemberFromRequest(
      {
        name: request.name,
        email: request.email,
        phone: request.phone,
        cardType: request.card_type,
        passwordHash: await hashPassword(temporaryPassword),
      },
      tx,
    ).catch((error) => {
      throw conflictError(error);
    });
    const membership = await startPeriod(memberId);
    await markReviewed(id, { ...input, reviewedBy: reviewerId, memberId }, tx);
    return {
      member: { id: memberId, name: request.name, email: request.email.toLowerCase(), isNew: true, cardNumber: await cardNumberOf(memberId, tx) },
      membership,
      temporaryPassword,
    };
  });

  const row = (await findCardRequestById(id))!;

  // Emailed after the approval is saved: a mail problem never undoes the registration, and the
  // dialog still shows the password once so the admin can pass it on by hand.
  let emailDelivery: ReviewResult["emailDelivery"] = null;
  if (outcome.member?.isNew && outcome.temporaryPassword) {
    const result = await sendMail(
      welcomeMemberEmail({
        name: outcome.member.name,
        email: outcome.member.email,
        temporaryPassword: outcome.temporaryPassword,
        cardTypeNameEn: row.card_type_name_en ?? row.card_type,
        cardTypeNameAr: row.card_type_name_ar ?? row.card_type,
        cardNumber: outcome.member.cardNumber,
        // Free cards have no period: the email doesn't mention an end date
        validUntil: outcome.membership?.endDate ?? (outcome.membership ? undefined : null),
      }),
    );
    emailDelivery = result.sent ? { sent: true, error: null } : { sent: false, error: result.reason };
  }

  // In-app inbox + push ("Your card is ready"); for a brand-new member it waits in the inbox
  if (outcome.member) {
    await notifyMember(
      outcome.member.id,
      "card_approved",
      cardApproved({
        cardEn: row.card_type_name_en ?? row.card_type,
        cardAr: row.card_type_name_ar ?? row.card_type,
        cardNumber: outcome.member.cardNumber,
        endDate: outcome.membership?.endDate ?? null,
      }),
      `card_approved:${id}`,
      // A new member already got the welcome email (card and temporary password): no second email
      { email: !(outcome.member.isNew && outcome.temporaryPassword) },
    );
  }

  return { ...present(row, locale), ...outcome, emailDelivery };
}

/**
 * Super admin: issue a new temporary password to the member an approved request registered, and
 * email it. Only while they still haven't chosen their own password. The old temporary password
 * stops working; the new one is returned once so it can be passed on if email fails.
 */
export async function resendTemporaryPassword(id: string): Promise<ResendPasswordResult> {
  if (!isUuid(id)) throw notFound();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const member = await withTransaction(async (tx) => {
    const request = await lockCardRequest(id, tx);
    if (!request) throw notFound();
    if (request.status !== "approved" || !request.member_id) {
      throw new AppError("CARD_REQUEST_NOT_APPROVED", "Only approved card requests have a member to email");
    }
    const found = await lockMember(request.member_id, tx);
    if (!found) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
    if (found.status === "deactivated" || found.status === "deleted") throw new AppError("MEMBER_DEACTIVATED", "This member has been deactivated");
    if (!found.must_change_password) {
      throw new AppError("PASSWORD_ALREADY_CHANGED", "The member has already replaced their temporary password");
    }
    await setTemporaryPassword(found.id, passwordHash, tx);
    return found;
  });

  const row = (await findCardRequestById(id))!;
  // An admin may have removed the email since (mobile number only): nothing to send, the admin shares it
  const result: MailResult = !member.email
    ? { sent: false, reason: "no_email" }
    : await sendMail(
        welcomeMemberEmail({
          name: member.name,
          email: member.email,
          temporaryPassword,
          cardTypeNameEn: row.card_type_name_en ?? row.card_type,
          cardTypeNameAr: row.card_type_name_ar ?? row.card_type,
          cardNumber: await cardNumberOf(member.id, db),
          resend: true,
        }),
      );
  return {
    member: { id: member.id, name: member.name, email: member.email },
    temporaryPassword,
    emailDelivery: result.sent ? { sent: true, error: null } : { sent: false, error: result.reason },
  };
}
