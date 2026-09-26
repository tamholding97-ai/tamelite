import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { label } from "@/i18n/messages";
import { localized } from "@/lib/locale";
import type { Queryable } from "@/lib/db";
import { toIso } from "@/utils/validation";
import { isUniqueViolation } from "@/lib/db";
import { findProfileRow, phoneTakenByOther, updateProfile } from "./profile.repository";
import type { UpdateProfileBody } from "./profile.validation";
import type { Profile, ProfileRow } from "./profile.types";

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
      number: row.card_number,
      type: row.plan
        ? { key: row.plan, name: row.card_type_name_en ? localized(row as unknown as Record<string, unknown>, "card_type_name", locale) : row.plan }
        : null,
    },
    membership:
      row.membership_period && row.membership_start
        ? {
            period: row.membership_period,
            periodLabel: label("period", row.membership_period, locale),
            startDate: row.membership_start,
            endDate: row.membership_end,
            daysLeft: row.days_left,
          }
        : null,
    mustChangePassword: row.must_change_password,
    hasPassword: row.has_password,
    googleLinked: row.google_linked,
    lastLoginAt: toIso(row.last_login_at),
    createdAt: toIso(row.created_at),
  };
}

export async function getProfile(memberId: string, locale: Locale, q?: Queryable) {
  const row = await findProfileRow(memberId, q);
  if (!row) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  return presentProfile(row, locale);
}

const phoneTaken = () => new AppError("PHONE_ALREADY_EXISTS", "An account with this mobile number already exists");

/** The member changes their name and / or mobile number. */
export async function editProfile(memberId: string, changes: UpdateProfileBody, locale: Locale) {
  if (changes.phone && (await phoneTakenByOther(memberId, changes.phone))) throw phoneTaken();
  try {
    await updateProfile(memberId, changes);
  } catch (error) {
    if (isUniqueViolation(error) && (error as { constraint?: string }).constraint === "members_phone_unique") throw phoneTaken();
    throw error;
  }
  return getProfile(memberId, locale);
}
