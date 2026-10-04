import { createHash } from "node:crypto";
import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import { env } from "@/config/env";
import { Errors } from "./errors";

// Partner app tokens (a partner's staff): their own key, issuer and audience, so a member's token
// never works on /partnerUser and a partnerUser token never works on the member API.
const ISSUER = "temelite-partner-app-api";
const AUDIENCE = "temelite-partner-app";

const secret = () => createHash("sha256").update(`partner-app:${env().JWT_SECRET}`).digest();

export async function signPartnerAppToken(partnerUserId: string, sessionFamily: string) {
  const expiresIn = env().ACCESS_TOKEN_MINUTES * 60;
  const token = await new SignJWT({ sid: sessionFamily, typ: "partner_app" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(partnerUserId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(secret());
  return { token, expiresIn };
}

/** { partnerUserId, sessionFamily, issuedAt }, or 401 TOKEN_EXPIRED / TOKEN_INVALID. */
export async function verifyPartnerAppToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.sid !== "string" || payload.typ !== "partner_app") throw Errors.tokenInvalid();
    return { partnerUserId: payload.sub, sessionFamily: payload.sid, issuedAt: payload.iat ?? 0 };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) throw Errors.tokenExpired();
    throw Errors.tokenInvalid();
  }
}
