export type NotificationKind = "card_approved" | "membership_renewed" | "renewal_reminder" | "membership_expired" | "admin_message";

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
  audience: "all" | "card_type" | "member";
  audience_card_type: string | null;
  card_type_name_en: string | null;
  card_type_name_ar: string | null;
  audience_member_id: string | null;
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
    type: "all" | "card_type" | "member";
    cardType: { key: string; name: string } | null;
    member: { id: string; name: string; email: string } | null;
  };
  recipients: number;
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
