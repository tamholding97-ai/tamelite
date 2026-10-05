import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { confirmContactChange, sendContactChangeCode } from "@/modules/auth/auth.service";
import { contactChangeBody, contactChangeVerifyBody } from "@/modules/auth/auth.validation";
import { parseBody, route } from "@/middleware/route";
import { closeAccount, editProfile, getProfile } from "./profile.service";
import { chooseMembershipBody, closeAccountBody, updateProfileBody } from "./profile.validation";
import { cancelMembership, cancelOpenRequest, chooseMembership, getOpenRequest, renewMembership, upgradeMembership } from "./membership-change";
import { z } from "zod";
import type { MembershipPeriod } from "@/config/constants";

// GET /api/v1/profile  (signed in)
export const get = route(async ({ member, locale }) => ok(await getProfile(member.id, locale)), { empty: null });

// PATCH /api/v1/profile  (signed in)  { name? }  (a new phone / email: POST /profile/phone or /profile/email with a code)
export const update = route(async ({ req, member, locale }) => ok(await editProfile(member.id, await parseBody(req, updateProfileBody), locale)));

// POST /api/v1/profile/membership  (signed in)  { cardType, membershipPeriod? }  -> the profile
// The membership chosen after sign-up (members start on the Free card; skipping = not calling this).
export const membership = route(async ({ req, member, locale }) =>
  ok(await chooseMembership(member.id, await parseBody(req, chooseMembershipBody), locale)),
);

// DELETE /api/v1/profile  (signed in)  { confirm: true, password?, reason? }  -> { deleted: true }
// Closes the account (never erased): signed out everywhere; the app should clear its tokens.
export const remove = route(async ({ req, member }) =>
  ok(await closeAccount(member, await parseBody(req, closeAccountBody, { password: "CURRENT_PASSWORD_INCORRECT" }))),
);

// POST /api/v1/profile/phone  (signed in)  { phone, appSignature? }  -> { otpSent, channel, destination, expiresInSeconds, resendAfterSeconds }
// Add or change the mobile number: a code is sent to the NEW number (valid 1 minute). Nothing changes yet.
export const phoneCode = route(async ({ req, member, locale, ip }) => {
  const body = await parseBody(req, contactChangeBody);
  if (!body.phone || body.email) throw new AppError("VALIDATION_ERROR", "Send the new phone");
  return ok(await sendContactChangeCode(member, { phone: body.phone, appSignature: body.appSignature }, ip, locale));
});

// POST /api/v1/profile/phone/verify  (signed in)  { phone, code }  -> the profile (with the new number, verified)
export const phoneVerify = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, contactChangeVerifyBody);
  if (!body.phone || body.email) throw new AppError("VALIDATION_ERROR", "Send the new phone and the code");
  await confirmContactChange(member, { phone: body.phone, code: body.code });
  return ok(await getProfile(member.id, locale));
});

// POST /api/v1/profile/email  (signed in)  { email }  -> { otpSent, ... }
// Change the email (also the sign-in): a code is sent to the NEW email (valid 1 minute). Nothing changes yet.
export const emailCode = route(async ({ req, member, locale, ip }) => {
  const body = await parseBody(req, contactChangeBody);
  if (!body.email || body.phone) throw new AppError("VALIDATION_ERROR", "Send the new email");
  return ok(await sendContactChangeCode(member, { email: body.email }, ip, locale));
});

// POST /api/v1/profile/email/verify  (signed in)  { email, code }  -> the profile (with the new email, verified)
export const emailVerify = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, contactChangeVerifyBody);
  if (!body.email || body.phone) throw new AppError("VALIDATION_ERROR", "Send the new email and the code");
  await confirmContactChange(member, { email: body.email, code: body.code });
  return ok(await getProfile(member.id, locale));
});

const cancelBody = z.object({
  confirm: z.literal(true, { errorMap: () => ({ message: "Send confirm: true to cancel the membership" }) }),
  reason: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(300).optional()),
});
const upgradeBody = z.object({
  cardType: z.string().trim().toLowerCase().min(1, "Choose a card type").max(40),
  membershipPeriod: z.string().trim().min(1).max(40).optional(),
});

// POST /api/v1/profile/membership/cancel  (signed in)  { confirm: true, reason? }  -> the profile
// Cancels the paid membership: back to the Free card at once; the history keeps it with a note.
export const cancel = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, cancelBody);
  return ok(await cancelMembership(member.id, body.reason ?? null, locale));
});

// POST /api/v1/profile/membership/upgrade  (signed in)  { cardType, membershipPeriod? }  -> the profile
// A higher card type (e.g. Premium -> VIP), starting today.
export const upgrade = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, upgradeBody);
  return ok(await upgradeMembership(member.id, body.cardType, body.membershipPeriod as MembershipPeriod | undefined, locale));
});

const renewBody = z.object({ membershipPeriod: z.string().trim().min(1).max(40).optional() });

// POST /api/v1/profile/membership/renew  (signed in)  { membershipPeriod? }  -> the profile
// The member's paid card again: after it expired, from today; while it still runs, from the day after it ends.
// Without a period: the same as last time (when still offered).
export const renew = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, renewBody);
  return ok(await renewMembership(member.id, body.membershipPeriod as MembershipPeriod | undefined, locale));
});

// GET /api/v1/profile/membership/request  (signed in) -> { request }   the membership request waiting for payment, or null
export const openRequest = route(async ({ member }) => ok(await getOpenRequest(member.id)), { empty: { request: null } });

// DELETE /api/v1/profile/membership/request  (signed in) -> { request }   cancels the request waiting for payment
export const cancelRequest = route(async ({ member }) => ok(await cancelOpenRequest(member.id)));
