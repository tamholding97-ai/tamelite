import { createHash, randomBytes } from "node:crypto";
import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { signAccessToken } from "@/lib/jwt";
import { sendMail } from "@/lib/mailer";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hitRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { presentUser } from "@/modules/users/users.service";
import { resetLinkEmail } from "./auth.emails";
import {
  findLoginCandidate,
  findPasswordHash,
  findUsableReset,
  insertPasswordReset,
  markResetUsed,
  recordLogin,
  setPassword,
} from "./auth.repository";
import type { AuthUser, LoginResult } from "./auth.types";
import type { ChangePasswordBody, ForgotPasswordBody, LoginBody, ResetPasswordBody } from "./auth.validation";

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

const invalidCredentials = () => new AppError("INVALID_CREDENTIALS", "Invalid email or password");

export async function login({ email, password }: LoginBody, clientIp: string): Promise<LoginResult> {
  // Limit per email+IP and per IP, so one address can't hammer many accounts
  const keys = [`login:${clientIp}:${email}`, `login-ip:${clientIp}`];
  const limited = [hitRateLimit(keys[0], MAX_ATTEMPTS, WINDOW_MS), hitRateLimit(keys[1], MAX_ATTEMPTS * 5, WINDOW_MS)];
  if (limited.some(Boolean)) {
    throw new AppError("TOO_MANY_ATTEMPTS", "Too many sign-in attempts. Try again later.");
  }

  const user = await findLoginCandidate(email);
  // Always runs bcrypt, even for unknown emails, so timing doesn't reveal which accounts exist
  const valid = await verifyPassword(password, user?.password_hash);
  if (!user || !valid) throw invalidCredentials();
  if (user.status === "suspended") throw new AppError("ACCOUNT_SUSPENDED", "Account is suspended");
  if (user.status !== "active") throw invalidCredentials();

  resetRateLimit(keys[0]);
  await recordLogin(user.id);
  const { token, expiresIn } = await signAccessToken(user.id);
  return {
    accessToken: token,
    tokenType: "Bearer",
    expiresIn,
    user: { id: user.id, name: user.name, email: user.email },
  };
}

export function me(user: AuthUser, locale: Locale) {
  return { ...presentUser(user, locale), permissions: user.permissions };
}

// ---------------------------------------------------------------- passwords

const RESET_MINUTES = 30;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** The signed-in admin changes their password. Other sessions end; this one gets a new token. */
export async function changePassword(user: AuthUser, input: ChangePasswordBody) {
  const key = `change-password:${user.id}`;
  if (hitRateLimit(key, 10, WINDOW_MS)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");
  const current = await findPasswordHash(user.id);
  if (!(await verifyPassword(input.currentPassword, current?.password_hash))) {
    throw new AppError("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
  }
  if (input.currentPassword === input.newPassword) {
    throw new AppError("PASSWORD_UNCHANGED", "The new password must be different from the current one");
  }
  await setPassword(user.id, await hashPassword(input.newPassword));
  resetRateLimit(key);
  // Issued after password_changed_at's second, so it outlives the sign-out of older tokens
  await new Promise((resolve) => setTimeout(resolve, 1000 - (Date.now() % 1000) + 5));
  const { token, expiresIn } = await signAccessToken(user.id);
  return { passwordChanged: true, accessToken: token, tokenType: "Bearer" as const, expiresIn };
}

/**
 * Emails a reset link to an active admin. Always the same answer, so it can't be used to find
 * out which emails have accounts.
 */
export async function forgotPassword(input: ForgotPasswordBody, clientIp: string, locale: Locale) {
  const limited = [hitRateLimit(`forgot:${clientIp}`, 10, WINDOW_MS), hitRateLimit(`forgot:${input.email}`, 3, WINDOW_MS)];
  if (limited.some(Boolean)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");

  const user = await findLoginCandidate(input.email);
  if (user && user.status === "active") {
    const token = randomBytes(32).toString("base64url");
    await insertPasswordReset({ userId: user.id, tokenHash: sha256(token), ip: clientIp, minutes: RESET_MINUTES });
    const base = (env().DASHBOARD_URL ?? env().CORS_ORIGINS[0] ?? "").replace(/\/$/, "");
    const link = `${base}/${locale}/reset-password?token=${encodeURIComponent(token)}`;
    const result = await sendMail(resetLinkEmail({ name: user.name, email: user.email, link, minutes: RESET_MINUTES }));
    if (!result.sent) console.warn(`[auth] reset link for ${user.email} not sent (${result.reason})`);
  }
  return { sent: true };
}

/** Sets a new password from the emailed link. Every session of that admin ends. */
export async function resetPassword(input: ResetPasswordBody, clientIp: string) {
  if (hitRateLimit(`reset:${clientIp}`, 20, WINDOW_MS)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");
  const newHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    const reset = await findUsableReset(sha256(input.token), tx);
    if (!reset || reset.status !== "active") {
      throw new AppError("RESET_LINK_INVALID", "This link has expired or was already used. Ask for a new one.");
    }
    await markResetUsed(reset.id, tx);
    await setPassword(reset.user_id, newHash, tx);
  });
  return { passwordReset: true };
}
