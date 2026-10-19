import { queryOne } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { verifyPassword } from "@/lib/password";
import { hitRateLimit, resetRateLimit } from "@/lib/rate-limit";

// Sensitive changes (App versions, the Contact Support box, deleting a help question) ask the admin's
// password again, so nothing changes by a stray click or from a computer left signed in. 5 wrong ones
// in a row lock it for 15 minutes (per admin and page); a right one starts over.

export async function confirmPassword(userId: string, given: string | undefined, scope: string) {
  if (!given) throw new AppError("VALIDATION_ERROR", "Enter your password");
  const key = `confirm-password:${scope}:${userId}`;
  if (hitRateLimit(key, 5, 15 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many wrong passwords. Try again in 15 minutes");
  const row = await queryOne<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
  if (!(await verifyPassword(given, row?.password_hash))) throw new AppError("CURRENT_PASSWORD_INCORRECT", "Your password is incorrect");
  resetRateLimit(key);
}
