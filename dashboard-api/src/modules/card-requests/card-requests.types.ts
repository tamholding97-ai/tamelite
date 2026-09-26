import type { CARD_REQUEST_STATUSES, MembershipPeriod } from "@/config/constants";

export type CardRequestStatus = (typeof CARD_REQUEST_STATUSES)[number];

export interface CardRequestRow {
  id: string;
  member_id: string | null;
  name: string;
  email: string;
  phone: string | null;
  card_type: string;
  membership_period: MembershipPeriod | null;
  card_type_name_en: string | null;
  card_type_name_ar: string | null;
  status: CardRequestStatus;
  note: string | null;
  requested_by: string | null;
  requested_by_name: string | null;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: Date | null;
  requested_at: Date;
  deleted_by: string | null;
  deleted_by_name: string | null;
  deleted_at: Date | null;
  member_status: string | null;
  member_must_change_password: boolean | null;
}

export interface CardRequest {
  id: string;
  memberId: string | null;
  name: string;
  email: string;
  phone: string | null;
  cardType: string;
  cardTypeName: string;
  membershipPeriod: MembershipPeriod | null;
  status: CardRequestStatus;
  note: string | null;
  requestedBy: { id: string; name: string } | null;
  reviewedBy: { id: string; name: string } | null;
  reviewedAt: string | null;
  requestedAt: string | null;
  deletedBy: { id: string; name: string } | null;
  deletedAt: string | null;
  /** Approved, and the member still hasn't replaced their temporary password */
  canResendPassword: boolean;
}

/** A new temporary password was issued (and emailed if possible). */
export interface ResendPasswordResult {
  member: { id: string; name: string; email: string | null };
  temporaryPassword: string;
  emailDelivery: { sent: true; error: null } | { sent: false; error: "not_configured" | "failed" | "no_email" };
}

/**
 * Result of approving/rejecting. `temporaryPassword` is only set when approval created a new member;
 * `emailDelivery` then says whether it was emailed to them (null when no email was due).
 */
export interface ReviewResult extends CardRequest {
  member: { id: string; name: string; email: string; isNew: boolean; cardNumber: string | null } | null;
  membership: { startDate: string; endDate: string | null } | null;
  temporaryPassword: string | null;
  emailDelivery: { sent: true; error: null } | { sent: false; error: "not_configured" | "failed" | "no_email" } | null;
}
