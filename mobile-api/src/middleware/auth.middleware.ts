import type { NextRequest } from "next/server";
import { AppError, Errors } from "@/lib/errors";
import { verifyAccessToken } from "@/lib/jwt";
import { findAuthMemberById } from "@/modules/auth/auth.repository";
import type { AuthMember } from "@/modules/auth/auth.types";

/**
 * Verifies the bearer access token and loads the member. The status is read on every request, so
 * suspending or deactivating a member in the dashboard takes effect immediately.
 */
export async function authenticate(req: NextRequest): Promise<AuthMember> {
  const header = req.headers.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw Errors.authRequired();

  const { memberId, sessionFamily } = await verifyAccessToken(token);
  const member = await findAuthMemberById(memberId);
  if (!member) throw Errors.tokenInvalid();
  if (member.status === "suspended") throw new AppError("ACCOUNT_SUSPENDED", "This account is suspended", 401);
  if (member.status === "deactivated") throw new AppError("ACCOUNT_DEACTIVATED", "This account has been closed", 401);
  return { ...member, sessionFamily };
}
