export type NotificationKind =
  | "card_approved"
  | "membership_renewed"
  | "renewal_reminder"
  | "membership_expired"
  | "admin_message"
  | "new_offers"
  | "expiring_offer"
  | "partner_news"
  | "partner_application"
  | "support_reply";

/** The notification types the super admin switches on / off (and members, for the ones they may) */
export type NotificationTypeKey = "new_offers" | "expiring_savings" | "partner_news" | "account" | "announcements";

/** Which type each kind of notification belongs to (admin messages: the type chosen when sending) */
export const KIND_TYPE: Record<Exclude<NotificationKind, "admin_message">, NotificationTypeKey> = {
  card_approved: "account",
  membership_renewed: "account",
  renewal_reminder: "account",
  membership_expired: "account",
  partner_application: "account",
  // A reply from the support team (Feedback & Support)
  support_reply: "account",
  new_offers: "new_offers",
  expiring_offer: "expiring_savings",
  partner_news: "partner_news",
};

export interface NotificationTypeRow {
  key: NotificationTypeKey;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  is_active: boolean;
  member_can_turn_off: boolean;
  default_on: boolean;
  sort_order: number;
  updated_at: Date;
  updated_by_name: string | null;
  /** Members who turned it off themselves */
  turned_off: number;
}

/** The text of a notification in both languages, plus data for the app (e.g. which screen to open). */
export interface NotificationContent {
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  data?: Record<string, string>;
}

export interface BroadcastRow {
  id: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  audience: "all" | "card_type" | "member" | "segment";
  audience_card_type: string | null;
  audience_segment: string | null;
  card_type_name_en: string | null;
  card_type_name_ar: string | null;
  audience_member_id: string | null;
  type_key: NotificationTypeKey;
  type_name_en: string;
  type_name_ar: string;
  skipped: number;
  member_name: string | null;
  member_email: string | null;
  recipients: number;
  status: "sending" | "done";
  pushed: number;
  push_failed: number;
  no_device: number;
  sent_by: string | null;
  sent_by_name: string | null;
  created_at: Date;
  finished_at: Date | null;
}

export interface Broadcast {
  id: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  audience: {
    type: "all" | "card_type" | "member" | "segment";
    cardType: { key: string; name: string } | null;
    /** The group of members it went to (inactive, expiring, neverRedeemed, topSavers) */
    segment: string | null;
    member: { id: string; name: string; email: string } | null;
  };
  /** The type it was sent as (members who switched it off don't get it) */
  type: { key: NotificationTypeKey; name: string };
  recipients: number;
  /** Members in the audience who had this type switched off */
  skipped: number;
  status: "sending" | "done";
  /** Members reached on at least one device / whose devices all failed / inbox only (no device, or push not set up) */
  delivery: { pushed: number; failed: number; noDevice: number };
  sentBy: { id: string; name: string } | null;
  createdAt: string | null;
  finishedAt: string | null;
}

export interface DeliverySummary {
  pushed: number;
  failed: number;
  noDevice: number;
}
