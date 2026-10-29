import { appleKeyConfigured, revokeAppleToken } from "@/lib/apple";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/totp";

// Apple requires apps with Sign in with Apple to revoke the member's Apple access when they delete
// their account. Tried right after the deletion; if Apple doesn't answer, again every hour (up to
// MAX_ATTEMPTS times). The token is cleared once it's revoked.

const MAX_ATTEMPTS = 10;
const HOUR = 60 * 60_000;

/** Revokes one deleted member's Apple token. Never throws: a failure is counted for the retry. */
export async function revokeAppleAccess(memberId: string) {
  const row = (
    await db.query<{ apple_refresh_token: string | null }>(
      `SELECT apple_refresh_token FROM members WHERE id = $1 AND status = 'deleted' AND apple_refresh_token IS NOT NULL`,
      [memberId],
    )
  ).rows[0];
  if (!row?.apple_refresh_token || !appleKeyConfigured()) return;
  try {
    await revokeAppleToken(decryptSecret(row.apple_refresh_token));
    await db.query(`UPDATE members SET apple_refresh_token = NULL, apple_revoke_last_error = NULL WHERE id = $1`, [memberId]);
  } catch (error) {
    const message = (error as Error).message.slice(0, 500);
    console.error(`[apple] revoke failed for member ${memberId}:`, message);
    await db
      .query(`UPDATE members SET apple_revoke_attempts = apple_revoke_attempts + 1, apple_revoke_last_error = $2 WHERE id = $1`, [memberId, message])
      .catch(() => {});
  }
}

/** Deleted accounts whose Apple token wasn't revoked yet (Apple didn't answer): tried again. */
export async function retryAppleRevocations() {
  if (!appleKeyConfigured()) return;
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM members WHERE status = 'deleted' AND apple_refresh_token IS NOT NULL AND apple_revoke_attempts < $1 LIMIT 100`,
    [MAX_ATTEMPTS],
  );
  for (const { id } of rows) await revokeAppleAccess(id);
}

const state = globalThis as unknown as { appleRevokeTimer?: ReturnType<typeof setInterval> };

/** Started once when the server starts (instrumentation.ts). */
export function startAppleRevokeRetries() {
  if (state.appleRevokeTimer) return;
  const run = () => retryAppleRevocations().catch((error) => console.error("[apple] revoke retries:", (error as Error).message));
  setTimeout(run, 60_000).unref();
  state.appleRevokeTimer = setInterval(run, HOUR);
  state.appleRevokeTimer.unref();
}
