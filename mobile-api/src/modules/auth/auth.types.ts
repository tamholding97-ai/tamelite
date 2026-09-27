import type { MemberStatus } from "@/config/constants";
import type { Profile } from "@/modules/profile/profile.types";

/** The signed-in member on an authenticated request. */
export interface AuthMember {
  id: string;
  name: string;
  email: string | null;
  status: MemberStatus;
  mustChangePassword: boolean;
  /** The sign-in (session family) the access token belongs to */
  sessionFamily: string;
}

export interface MemberCredentials {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: MemberStatus;
  password_hash: string | null;
  must_change_password: boolean;
  google_sub: string | null;
  two_factor_enabled: boolean;
}

/** Sign-in when 2FA is on: no tokens yet; the app sends a code with this to /auth/2fa/verify. */
export interface TwoFactorChallenge {
  twoFactorRequired: true;
  challengeToken: string;
  expiresInSeconds: number;
}

/** Returned by register, login, Google sign-in and refresh. */
export interface AuthTokens {
  tokenType: "Bearer";
  accessToken: string;
  /** Seconds until the access token expires */
  expiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface AuthResult extends AuthTokens {
  /** Signed in with a temporary password from an admin: send them to "change password" first */
  mustChangePassword: boolean;
  member: Profile;
}
