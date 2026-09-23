import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { signAccessToken } from "@/lib/jwt";
import { verifyPassword } from "@/lib/password";
import { hitRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { presentUser } from "@/modules/users/users.service";
import { findLoginCandidate, recordLogin } from "./auth.repository";
import type { AuthUser, LoginResult } from "./auth.types";
import type { LoginBody } from "./auth.validation";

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
