import type { MEMBER_SOURCES, MEMBER_STATUSES, MembershipPeriod } from "@/config/constants";

export type MemberStatus = (typeof MEMBER_STATUSES)[number];
export type MemberSource = (typeof MEMBER_SOURCES)[number];

export interface MemberRow {
  id: string;
  name: string;
  email: string;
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
  card_number: string | null;
  membership_period: MembershipPeriod | null;
  membership_start: string | null; // YYYY-MM-DD
  membership_end: string | null;
  days_left: number | null;
}

/** A registered member: signed up in the mobile app, or added by an admin and approved. */
export interface Member {
  id: string;
  name: string;
  email: string;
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
  cardNumber: string | null;
  membershipPeriod: MembershipPeriod | null;
  /** First and last valid day (YYYY-MM-DD); no end date for lifetime */
  membershipStart: string | null;
  membershipEnd: string | null;
  /** Days until membershipEnd (0 = last day, negative = ended); null without an end date */
  daysLeft: number | null;
}
