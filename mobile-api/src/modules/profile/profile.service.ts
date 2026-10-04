import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { label } from "@/i18n/messages";
import { localized } from "@/lib/locale";
import type { Queryable } from "@/lib/db";
import { toIso } from "@/utils/validation";
import { isUniqueViolation } from "@/lib/db";
import { findProfileRow, markClosedByMember, phoneTakenByOther, updateProfile } from "./profile.repository";
import type { ChooseMembershipBody, CloseAccountBody, UpdateProfileBody } from "./profile.validation";
import { withTransaction } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { verifyPassword } from "@/lib/password";
import { hitRateLimit } from "@/lib/rate-limit";
import { lockMemberCredentials, lockMemberPlan, revokeMemberSessions, setMemberPlan, startAppMembership } from "@/modules/auth/auth.repository";
import { chooseCard } from "@/modules/auth/auth.service";
import type { AuthMember } from "@/modules/auth/auth.types";
import { deactivateMemberDevices } from "@/modules/devices/devices.repository";
import { memberPhoto } from "./member-photo";
import type { Profile, ProfileRow } from "./profile.types";
import { formatCardNumber } from "@/lib/card-number";

export function presentProfile(row: ProfileRow, locale: Locale): Profile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    emailVerified: row.email_verified,
    phoneVerified: row.phone_verified,
    status: row.status,
    statusLabel: label("status", row.status, locale),
    source: row.source,
    sourceLabel: label("source", row.source, locale),
    card: {
      /** 12 digits, e.g. "901000000017" */
      number: row.card_number,
      /** As printed on the card: "9010 0000 0017" */
      numberDisplay: formatCardNumber(row.card_number),
      type: row.plan
        ? { key: row.plan, name: row.card_type_name_en ? localized(row as unknown as Record<string, unknown>, "card_type_name", locale) : row.plan }
        : null,
    },
    membership:
      row.membership_period && row.membership_start
        ? {
            period: row.membership_period,
            periodLabel: row.period_name_en
              ? localized(row as unknown as Record<string, unknown>, "period_name", locale)
              : label("period", row.membership_period, locale),
            startDate: row.membership_start,
            endDate: row.membership_end,
            daysLeft: row.days_left,
          }
        : null,
    mustChangePassword: row.must_change_password,
    hasPassword: row.has_password,
    googleLinked: row.google_linked,
    twoFactorEnabled: row.two_factor_enabled,
    lastLoginAt: toIso(row.last_login_at),
    createdAt: toIso(row.created_at),
  };
}

export async function getProfile(memberId: string, locale: Locale, q?: Queryable) {
  const row = await findProfileRow(memberId, q);
  if (!row) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  /** The member's photo ({ small, medium, large } URLs), printed on their card; null when not added */
  return { ...presentProfile(row, locale), photo: await memberPhoto(memberId) };
}

const phoneTaken = () => new AppError("PHONE_ALREADY_EXISTS", "An account with this mobile number already exists");

/**
 * After sign-up the member is on the Free card; the app offers the memberships and they choose one
 * (or skip: nothing to call). A paid choice starts today, active right away (payment comes later),
 * like choosing it at sign-up. Once they have a paid membership, changing it goes through us
 * (MEMBERSHIP_ALREADY_CHOSEN).
 */
export async function chooseMembership(memberId: string, input: ChooseMembershipBody, locale: Locale) {
  const card = await chooseCard(input.cardType, input.membershipPeriod);
  await withTransaction(async (tx) => {
    const current = await lockMemberPlan(memberId, tx);
    if (!current) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
    if (current.membership_period && current.membership_period !== "none") {
      throw new AppError("MEMBERSHIP_ALREADY_CHOSEN", "You already have a membership. To change it, please contact us.");
    }
    if (current.plan === card.cardType && current.membership_period === card.period) return; // already on it
    await setMemberPlan(memberId, card.cardType, tx);
    await startAppMembership(memberId, card.period, tx);
  });
  return getProfile(memberId, locale);
}

/** The member changes their name and / or mobile number. */
export async function editProfile(memberId: string, changes: UpdateProfileBody, locale: Locale) {
  // A new number must be confirmed with a code (the same number again is fine)
  if (changes.phone) {
    const current = await findProfileRow(memberId);
    const key = (v: string | null | undefined) => (v ?? "").replace(/[^0-9+]/g, "");
    if (key(current?.phone) !== key(changes.phone)) {
      throw new AppError("PHONE_CHANGE_NEEDS_CODE", "Confirm the new mobile number with the code sent to it");
    }
    changes = { ...changes, phone: undefined };
  }
  if (changes.phone && (await phoneTakenByOther(memberId, changes.phone))) throw phoneTaken();
  try {
    await updateProfile(memberId, changes);
  } catch (error) {
    if (isUniqueViolation(error) && (error as { constraint?: string }).constraint === "members_phone_unique") throw phoneTaken();
    throw error;
  }
  return getProfile(memberId, locale);
}

/**
 * The member deletes their account in the app. Nothing is removed from the database: the member
 * becomes "deleted" (their email and number can be used for a new account), every sign-in ends
 * and their devices stop getting notifications. The password is asked again when the account has
 * one, so a stolen or forgotten-open phone can't delete it.
 */
export async function closeAccount(auth: AuthMember, input: CloseAccountBody) {
  if (hitRateLimit(`close-account:${auth.id}`, 5, 15 * 60_000)) throw Errors.tooManyAttempts();
  await withTransaction(async (tx) => {
    const member = await lockMemberCredentials(auth.id, tx);
    if (!member) throw Errors.tokenInvalid();
    if (member.password_hash) {
      if (!input.password) throw new AppError("PASSWORD_REQUIRED", "Enter your password to delete your account");
      if (!(await verifyPassword(input.password, member.password_hash))) {
        throw new AppError("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
      }
    }
    await markClosedByMember(member.id, input.reason || null, tx);
    await revokeMemberSessions(member.id, "account_closed", tx);
    await deactivateMemberDevices(member.id, "account_closed", tx);
  });
  return { deleted: true };
}
