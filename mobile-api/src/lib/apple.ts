import { readFileSync } from "node:fs";
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from "jose";
import { env } from "@/config/env";
import { AppError } from "./errors";

// Sign in with Apple: the identity token from the iPhone, and Apple's token / revoke endpoints.
// Apple signs identity tokens with rotating keys published at <APPLE_API_URL>/auth/keys; jose caches them.

const APPLE_ISSUER = "https://appleid.apple.com";

let jwks: { url: string; set: ReturnType<typeof createRemoteJWKSet> } | null = null;
function keySet() {
  const url = `${env().APPLE_API_URL.replace(/\/$/, "")}/auth/keys`;
  if (jwks?.url !== url) jwks = { url, set: createRemoteJWKSet(new URL(url)) };
  return jwks.set;
}

export interface AppleIdentity {
  sub: string; // Apple's permanent id for the member (per developer team)
  /** Missing on some later sign-ins: always match by `sub` first */
  email: string | null;
  /** "Hide My Email": an @privaterelay.appleid.com address that forwards to the member */
  privateEmail: boolean;
}

const tokenInvalid = () => new AppError("APPLE_TOKEN_INVALID", "Apple sign-in failed: the identity token is invalid or expired");

/** Verifies the identity token: Apple's signature, issuer, audience (our bundle ID) and expiry. */
export async function verifyAppleIdentityToken(identityToken: string): Promise<AppleIdentity> {
  const bundleId = env().APPLE_BUNDLE_ID;
  if (!bundleId) throw new AppError("APPLE_SIGN_IN_DISABLED", "Sign in with Apple isn't set up on the server");
  try {
    const { payload } = await jwtVerify(identityToken, keySet(), { issuer: APPLE_ISSUER, audience: bundleId, algorithms: ["RS256"] });
    if (!payload.sub) throw new Error("missing sub");
    // Apple only puts verified emails in the token (private relay ones included)
    const email = typeof payload.email === "string" && payload.email.includes("@") ? payload.email.toLowerCase() : null;
    const privateEmail = payload.is_private_email === true || payload.is_private_email === "true";
    return { sub: payload.sub, email, privateEmail };
  } catch {
    throw tokenInvalid();
  }
}

// ---------------------------------------------------------------- token exchange and revoke

/** Whether the Sign in with Apple key is set up (needed for the code exchange and revoke). */
export function appleKeyConfigured() {
  const { APPLE_BUNDLE_ID, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, APPLE_PRIVATE_KEY_FILE } = env();
  return Boolean(APPLE_BUNDLE_ID && APPLE_TEAM_ID && APPLE_KEY_ID && (APPLE_PRIVATE_KEY || APPLE_PRIVATE_KEY_FILE));
}

let secret: { value: string; until: number } | null = null;

/**
 * The client_secret Apple asks for: a JWT signed (ES256) with our Sign in with Apple key. Valid for a
 * day and made again an hour before it ends (Apple allows up to 6 months).
 */
async function clientSecret() {
  if (secret && secret.until > Date.now()) return secret.value;
  const { APPLE_BUNDLE_ID, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, APPLE_PRIVATE_KEY_FILE } = env();
  const pem = (APPLE_PRIVATE_KEY ?? readFileSync(APPLE_PRIVATE_KEY_FILE!, "utf8")).replace(/\\n/g, "\n").trim();
  const key = await importPKCS8(pem, "ES256");
  const value = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: APPLE_KEY_ID! })
    .setIssuer(APPLE_TEAM_ID!)
    .setSubject(APPLE_BUNDLE_ID!)
    .setAudience(APPLE_ISSUER)
    .setIssuedAt()
    .setExpirationTime("1d")
    .sign(key);
  secret = { value, until: Date.now() + 23 * 3600_000 };
  return value;
}

async function postForm(path: string, fields: Record<string, string>) {
  const body = new URLSearchParams({ client_id: env().APPLE_BUNDLE_ID!, client_secret: await clientSecret(), ...fields });
  return fetch(`${env().APPLE_API_URL.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(10_000),
  });
}

/** Swaps the one-time authorization code (valid 5 minutes, used once) for Apple's refresh token. */
export async function exchangeAppleCode(authorizationCode: string): Promise<string> {
  const res = await postForm("/auth/token", { code: authorizationCode, grant_type: "authorization_code" });
  const data = (await res.json().catch(() => ({}))) as { refresh_token?: string; error?: string };
  if (!res.ok || !data.refresh_token) throw new Error(`Apple token exchange answered ${res.status} ${data.error ?? ""}`.trim());
  return data.refresh_token;
}

/**
 * Revokes the member's Apple access (when they delete their account). A token Apple no longer knows
 * (`invalid_grant`: the member already stopped using Apple ID for the app) counts as revoked.
 */
export async function revokeAppleToken(refreshToken: string): Promise<void> {
  const res = await postForm("/auth/revoke", { token: refreshToken, token_type_hint: "refresh_token" });
  if (res.ok) return;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (data.error === "invalid_grant") return;
  throw new Error(`Apple revoke answered ${res.status} ${data.error ?? ""}`.trim());
}
