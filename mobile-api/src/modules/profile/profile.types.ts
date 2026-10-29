import type { MemberStatus } from "@/config/constants";

export interface ProfileRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: MemberStatus;
  source: "mobile_app" | "admin_request";
  card_number: string | null;
  plan: string | null;
  card_type_name_en: string | null;
  card_type_name_ar: string | null;
  membership_period: string | null;
  period_name_en: string | null;
  period_name_ar: string | null;
  membership_start: string | null;
  membership_end: string | null;
  days_left: number | null;
  must_change_password: boolean;
  has_password: boolean;
  google_linked: boolean;
  apple_linked: boolean;
  two_factor_enabled: boolean;
  email_verified: boolean;
  phone_verified: boolean;
  last_login_at: Date | null;
  created_at: Date;
}

/** What the app shows for the signed-in member. */
export interface Profile {
  id: string;
  name: string;
  /** Null for members who signed up with a mobile number only */
  email: string | null;
  phone: string | null;
  /** A code sent to it was entered (or Google confirmed the email) */
  emailVerified: boolean;
  phoneVerified: boolean;
  /** active (only active members can sign in) | suspended | expired | deactivated | deleted | waiting (older sign-ups) */
  status: MemberStatus;
  /** The status in the member's language, for display */
  statusLabel: string;
  source: "mobile_app" | "admin_request";
  sourceLabel: string;
  card: {
    number: string | null;
    /** As printed on the card: "9010 0000 0017" */
    numberDisplay: string | null;
    type: { key: string; name: string } | null;
  };
  membership: {
    period: string;
    /** "1 year" / "سنة واحدة" */
    periodLabel: string;
    startDate: string;
    endDate: string | null; // null = lifetime, or a free card (period "none")
    daysLeft: number | null;
  } | null;
  mustChangePassword: boolean;
  hasPassword: boolean;
  googleLinked: boolean;
  appleLinked: boolean;
  /** Two-factor authentication (authenticator app) is on: sign-in asks for a code */
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
}
