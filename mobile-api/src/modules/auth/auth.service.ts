import { randomUUID } from "node:crypto";
import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { isUniqueViolation, withTransaction, type Queryable } from "@/lib/db";
import type { ClientInfo } from "@/lib/client-info";
import { AppError, Errors } from "@/lib/errors";
import { verifyGoogleIdToken } from "@/lib/google";
import { signAccessToken } from "@/lib/jwt";
import { sendMail } from "@/lib/mailer";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hitRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { hashResetCode, hashToken, newRefreshToken, newResetCode, sameHash } from "@/lib/secrets";
import { deactivateMemberDevices } from "@/modules/devices/devices.repository";
import { getProfile } from "@/modules/profile/profile.service";
import { resetCodeEmail } from "./auth.emails";
import {
  countFailedResetAttempt,
  findFamilyDeviceId,
  findMemberByEmail,
  findMemberByGoogleSub,
  findMemberConflict,
  insertAppMember,
  insertResetCode,
  insertSession,
  insertSignIn,
  linkGoogleAccount,
  lockActiveResetCode,
  lockMemberCredentials,
  lockSessionByHash,
  markResetCodeUsed,
  markSignedIn,
  revokeFamily,
  revokeMemberSessions,
  revokeSession,
  setMemberPassword,
  supersedeResetCodes,
} from "./auth.repository";
import type { AuthMember, AuthResult, AuthTokens, MemberCredentials } from "./auth.types";
import type { ChangePasswordBody, GoogleBody, LoginBody, RegisterBody, ResetPasswordBody } from "./auth.validation";

const RESET_CODE_MINUTES = 15;
const RESET_CODE_MAX_TRIES = 5;
const MINUTE = 60_000;

const emailTaken = () => new AppError("EMAIL_ALREADY_EXISTS", "An account with this email already exists");
const phoneTaken = () => new AppError("PHONE_ALREADY_EXISTS", "An account with this mobile number already exists");
const invalidCredentials = () => new AppError("INVALID_CREDENTIALS", "Email or password is incorrect");
const suspended = () => new AppError("ACCOUNT_SUSPENDED", "This account is suspended. Please contact support.");
const refreshInvalid = () => new AppError("REFRESH_TOKEN_INVALID", "Refresh token is invalid. Please sign in again.", 401);

function limit(key: string, max: number, windowMinutes: number) {
  if (hitRateLimit(key, max, windowMinutes * MINUTE)) throw Errors.tooManyAttempts();
}

/** Unique index -> error, for sign-ups that race past the checks. */
function conflictError(error: unknown) {
  const index = isUniqueViolation(error) ? (error as { constraint?: string }).constraint : undefined;
  if (index === "members_email_unique") return emailTaken();
  if (index === "members_phone_unique") return phoneTaken();
  return error;
}

// ---------------------------------------------------------------- tokens

/** Starts a new sign-in (session family) or continues one (refresh), returning fresh tokens. */
async function issueTokens(
  memberId: string,
  options: { familyId?: string; deviceName?: string | null; deviceId?: string | null },
  q: Queryable,
): Promise<AuthTokens & { sessionId: string; familyId: string }> {
  const familyId = options.familyId ?? randomUUID();
  const refreshToken = newRefreshToken();
  const session = await insertSession(
    {
      memberId,
      familyId,
      tokenHash: hashToken(refreshToken),
      deviceName: options.deviceName,
      deviceId: options.deviceId,
      days: env().REFRESH_TOKEN_DAYS,
    },
    q,
  );
  const access = await signAccessToken(memberId, familyId);
  return {
    sessionId: session.id,
    familyId,
    tokenType: "Bearer",
    accessToken: access.token,
    expiresIn: access.expiresIn,
    refreshToken,
    refreshTokenExpiresAt: new Date(session.expires_at).toISOString(),
  };
}

/** Who is signing in from where: the request plus the device details from the body. */
export interface SignInRequest {
  ip: string;
  userAgent: string | null;
  client: ClientInfo;
  deviceName?: string;
  deviceModel?: string;
  osVersion?: string;
}

type SignInMethod = "password" | "google" | "register";

/** Records a sign-in attempt in member_sign_ins (device, OS and app version). */
function recordSignIn(
  req: SignInRequest,
  row: { method: SignInMethod; memberId: string | null; email: string | null; success: boolean; failureCode?: string; familyId?: string },
  q?: Queryable,
) {
  return insertSignIn(
    {
      memberId: row.memberId,
      email: row.email,
      method: row.method,
      success: row.success,
      failureCode: row.failureCode,
      sessionFamilyId: row.familyId,
      deviceId: req.client.deviceId,
      platform: req.client.platform,
      deviceModel: req.deviceModel,
      osVersion: req.osVersion,
      appVersion: req.client.appVersion,
      locale: req.client.locale,
      ip: req.ip,
      userAgent: req.userAgent,
    },
    q,
  );
}

async function signIn(member: MemberCredentials, method: SignInMethod, req: SignInRequest, locale: Locale): Promise<AuthResult> {
  const tokens = await withTransaction(async (tx) => {
    const issued = await issueTokens(member.id, { deviceName: req.deviceName, deviceId: req.client.deviceId }, tx);
    await markSignedIn(member.id, tx);
    await recordSignIn(req, { method, memberId: member.id, email: member.email, success: true, familyId: issued.familyId }, tx);
    return issued;
  });
  const { sessionId: _sessionId, familyId: _familyId, ...publicTokens } = tokens;
  const profile = await getProfile(member.id, locale);
  return { ...publicTokens, mustChangePassword: profile.mustChangePassword, member: profile };
}

function assertCanSignIn(member: MemberCredentials) {
  if (member.status === "suspended") throw suspended();
  // "deactivated" members are never found by email (their account is closed)
}

// ---------------------------------------------------------------- register / login / Google

/** Sign-up in the app. The member is "waiting" until they get a membership card. */
export async function register(input: RegisterBody, req: SignInRequest, locale: Locale) {
  limit(`register:${req.ip}`, 30, 10);
  const taken = await findMemberConflict(input.email, input.phone);
  if (taken.email) throw emailTaken();
  if (taken.phone) throw phoneTaken();

  const passwordHash = await hashPassword(input.password);
  const memberId = await insertAppMember({ name: input.name, email: input.email, phone: input.phone, passwordHash, googleSub: null }).catch(
    (error) => {
      throw conflictError(error);
    },
  );
  const member = (await findMemberByEmail(input.email))!;
  if (member.id !== memberId) throw new Error("registration lookup mismatch");
  return signIn(member, "register", req, locale);
}

export async function login(input: LoginBody, req: SignInRequest, locale: Locale) {
  const key = `login:${req.ip}:${input.email}`;
  let member: MemberCredentials | null = null;
  try {
    limit(key, 10, 15);
    member = await findMemberByEmail(input.email);
    // Always runs bcrypt, so a missing account takes as long as a wrong password
    const valid = await verifyPassword(input.password, member?.password_hash);
    if (!member || !valid) throw invalidCredentials();
    assertCanSignIn(member);
  } catch (error) {
    // Failed attempts are recorded too (wrong password, suspended, too many tries)
    if (error instanceof AppError) {
      await recordSignIn(req, { method: "password", memberId: member?.id ?? null, email: input.email, success: false, failureCode: error.code });
    }
    throw error;
  }
  resetRateLimit(key);
  return signIn(member, "password", req, locale);
}

/**
 * Google sign-in with the ID token from the phone. Signs in the member linked to that Google
 * account; otherwise links it to the member with the same (Google-verified) email; otherwise
 * creates a new member. `isNewMember` tells the app to show onboarding (e.g. ask for a phone number).
 */
export async function googleSignIn(input: GoogleBody, req: SignInRequest, locale: Locale) {
  limit(`google:${req.ip}`, 30, 10);
  const google = await verifyGoogleIdToken(input.idToken);
  if (!google.emailVerified) throw new AppError("GOOGLE_EMAIL_NOT_VERIFIED", "This Google account's email isn't verified");

  let isNewMember = false;
  let member: MemberCredentials | null = await findMemberByGoogleSub(google.sub);
  if (member?.status === "deactivated") member = null; // closed account: start fresh below
  if (!member) {
    const byEmail = await findMemberByEmail(google.email);
    if (byEmail) {
      if (byEmail.google_sub && byEmail.google_sub !== google.sub) {
        throw new AppError("GOOGLE_ACCOUNT_MISMATCH", "This email is linked to a different Google account");
      }
      await linkGoogleAccount(byEmail.id, google.sub);
      member = { ...byEmail, google_sub: google.sub };
    } else {
      const fallbackName = google.email.split("@")[0];
      const name = (google.name ?? fallbackName).trim().slice(0, 100);
      await insertAppMember({
        name: name.length >= 2 ? name : fallbackName.padEnd(2, "_"),
        email: google.email,
        phone: null,
        passwordHash: null,
        googleSub: google.sub,
      }).catch((error) => {
        throw conflictError(error);
      });
      member = (await findMemberByGoogleSub(google.sub))!;
      isNewMember = true;
    }
  }
  try {
    assertCanSignIn(member);
  } catch (error) {
    await recordSignIn(req, { method: "google", memberId: member.id, email: member.email, success: false, failureCode: (error as AppError).code });
    throw error;
  }
  return { ...(await signIn(member, "google", req, locale)), isNewMember };
}

// ---------------------------------------------------------------- refresh / logout

/**
 * Swaps a refresh token for new tokens (rotation: the old refresh token stops working). Using an
 * old, already-rotated token again means it was probably copied: that whole sign-in is revoked.
 */
export async function refresh(refreshToken: string): Promise<AuthTokens> {
  const outcome = await withTransaction(async (tx) => {
    const session = await lockSessionByHash(hashToken(refreshToken), tx);
    if (!session) throw refreshInvalid();
    if (session.revoked_at) {
      if (session.revoked_reason === "rotated") {
        await revokeFamily(session.family_id, "reuse_detected", tx);
        return { error: new AppError("REFRESH_TOKEN_REUSED", "This refresh token was already used. Please sign in again.", 401) };
      }
      throw refreshInvalid();
    }
    if (session.expired) throw new AppError("REFRESH_TOKEN_EXPIRED", "Your session has expired. Please sign in again.", 401);

    const member = await lockMemberCredentials(session.member_id, tx);
    if (!member || member.status === "deactivated" || member.status === "suspended") {
      await revokeFamily(session.family_id, "account_blocked", tx);
      return {
        error:
          member?.status === "suspended"
            ? new AppError("ACCOUNT_SUSPENDED", "This account is suspended", 401)
            : new AppError("ACCOUNT_DEACTIVATED", "This account has been closed", 401),
      };
    }

    const next = await issueTokens(
      member.id,
      { familyId: session.family_id, deviceName: session.device_name, deviceId: session.device_id },
      tx,
    );
    await revokeSession(session.id, "rotated", tx, next.sessionId);
    return { tokens: next };
  });
  // Revocations above must be saved before failing, so errors are thrown after the commit
  if ("error" in outcome && outcome.error) throw outcome.error;
  const { sessionId: _sessionId, ...tokens } = outcome.tokens!;
  return tokens;
}

/**
 * Signs this device out: its refresh token stops working and the device stops getting push
 * notifications (the device from the sign-in, or X-Device-Id). Always succeeds.
 */
export async function logout(refreshToken: string, client: ClientInfo) {
  await withTransaction(async (tx) => {
    const session = await lockSessionByHash(hashToken(refreshToken), tx);
    if (!session || session.revoked_at) return;
    await revokeFamily(session.family_id, "logout", tx);
    const deviceId = session.device_id ?? client.deviceId;
    if (deviceId) await deactivateMemberDevices(session.member_id, "logout", tx, { deviceId });
  });
  return { loggedOut: true };
}

// ---------------------------------------------------------------- passwords

/**
 * Forgot password, step 1: emails a 6-digit code (valid 15 minutes). The answer is the same
 * whether or not the email is registered, so it can't be used to find out who has an account.
 */
export async function forgotPassword(email: string, ip: string) {
  limit(`forgot:ip:${ip}`, 20, 15);
  limit(`forgot:email:${email}`, 5, 15);
  const member = await findMemberByEmail(email);
  if (member && member.status !== "suspended") {
    const code = newResetCode();
    const resetId = randomUUID();
    await withTransaction(async (tx) => {
      await supersedeResetCodes(member.id, tx);
      await insertResetCode({ id: resetId, memberId: member.id, codeHash: hashResetCode(resetId, code), minutes: RESET_CODE_MINUTES }, tx);
    });
    const sent = await sendMail(resetCodeEmail({ name: member.name, email: member.email, code, minutes: RESET_CODE_MINUTES }));
    if (!sent.sent) console.warn(`[mobile-api] reset code for ${member.email} not emailed (${sent.reason})`);
  }
  return { sent: true, expiresInMinutes: RESET_CODE_MINUTES };
}

/** Forgot password, step 2: the code from the email and a new password. Signs out all devices. */
export async function resetPassword(input: ResetPasswordBody, ip: string) {
  limit(`reset:${ip}`, 30, 15);
  const wrongCode = () => new AppError("RESET_CODE_INVALID", "The code is wrong or has expired. Request a new one.");
  const member = await findMemberByEmail(input.email);
  if (!member) throw wrongCode();

  const outcome = await withTransaction(async (tx) => {
    const reset = await lockActiveResetCode(member.id, tx);
    if (!reset || reset.attempts >= RESET_CODE_MAX_TRIES) return "invalid";
    if (!sameHash(reset.code_hash, hashResetCode(reset.id, input.code))) {
      await countFailedResetAttempt(reset.id, tx); // saved, then the error is thrown after commit
      return "invalid";
    }
    await markResetCodeUsed(reset.id, tx);
    await setMemberPassword(member.id, await hashPassword(input.newPassword), tx);
    await revokeMemberSessions(member.id, "password_changed", tx);
    await deactivateMemberDevices(member.id, "signed_out", tx);
    return "ok";
  });
  if (outcome !== "ok") throw wrongCode();
  return { passwordReset: true };
}

/**
 * Signed-in member changes their password (also how a temporary password from an admin is
 * replaced). Other devices are signed out; this one stays signed in.
 */
export async function changePassword(auth: AuthMember, input: ChangePasswordBody, client: ClientInfo) {
  limit(`change-password:${auth.id}`, 10, 15);
  await withTransaction(async (tx) => {
    const member = await lockMemberCredentials(auth.id, tx);
    if (!member) throw Errors.tokenInvalid();
    if (!member.password_hash) {
      throw new AppError("NO_PASSWORD_SET", "This account signs in with Google. Use forgot password to set a password.");
    }
    if (!(await verifyPassword(input.currentPassword, member.password_hash))) {
      throw new AppError("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
    }
    if (input.currentPassword === input.newPassword) {
      throw new AppError("PASSWORD_UNCHANGED", "The new password must be different from the current one");
    }
    await setMemberPassword(member.id, await hashPassword(input.newPassword), tx);
    await revokeMemberSessions(member.id, "password_changed", tx, auth.sessionFamily);
    // Signed-out devices stop getting notifications; this one keeps them
    const currentDevice = (await findFamilyDeviceId(auth.sessionFamily, tx)) ?? client.deviceId;
    await deactivateMemberDevices(member.id, "signed_out", tx, { exceptDeviceId: currentDevice });
  });
  return { passwordChanged: true, mustChangePassword: false };
}
