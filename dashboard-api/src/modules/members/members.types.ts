import type { MEMBER_SOURCES, MEMBER_STATUSES, MembershipPeriod } from "@/config/constants";

export type MemberStatus = (typeof MEMBER_STATUSES)[number];
export type MemberSource = (typeof MEMBER_SOURCES)[number];

export interface MemberRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: MemberStatus;
  source: MemberSource;
  plan: string | null;
  card_type_name_en: string | null;
  card_type_name_ar: string | null;
  card_activated_at: Date | null;
  must_change_password: boolean;
  created_at: Date;
  status_changed_at: Date | null;
  status_changed_by: string | null;
  status_changed_by_name: string | null;
  closed_by_member_at: Date | null;
  two_factor_enabled: boolean;
  close_reason: string | null;
  card_number: string | null;
  membership_period: MembershipPeriod | null;
  membership_start: string | null; // YYYY-MM-DD
  membership_note: string | null;
  membership_end: string | null;
  days_left: number | null;
  last_active_at: Date | null;
  app_time_seconds: number;
  /** What they saved with offers (redeemed) */
  total_saved: string;
}

/** A registered member: signed up in the mobile app, or added by an admin and approved. */
export interface Member {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: MemberStatus;
  source: MemberSource;
  cardType: string | null;
  cardTypeName: string | null;
  cardActivatedAt: string | null;
  mustChangePassword: boolean;
  createdAt: string | null;
  /** Last suspend / reactivate / deactivate, by a dashboard admin */
  statusChangedAt: string | null;
  statusChangedBy: { id: string; name: string } | null;
  /** The member deleted their account in the app (and why, if they said) */
  closedByMember: boolean;
  /** Sign-in in the app asks for an authenticator code */
  twoFactorEnabled: boolean;
  closeReason: string | null;
  cardNumber: string | null;
  membershipPeriod: MembershipPeriod | null;
  /** First and last valid day (YYYY-MM-DD); no end date for lifetime */
  membershipStart: string | null;
  membershipEnd: string | null;
  /** What happened to the current membership (e.g. cancelled or upgraded by the member) */
  membershipNote: string | null;
  /** Days until membershipEnd (0 = last day, negative = ended); null without an end date */
  daysLeft: number | null;
  /** Last signed-in request from the app; null if never */
  lastActiveAt: string | null;
  /** Total time with the app open, from the usage the app reports */
  timeOnAppSeconds: number;
  totalSaved: number;
}
