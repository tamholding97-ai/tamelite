import { db } from "@/lib/db";
import { isMailConfigured, sendMail } from "@/lib/mailer";
import { membershipExpired, renewalReminder } from "@/modules/notifications/notifications.templates";
import { notifyMember } from "@/modules/notifications/notifications.service";
import { renewalReminderEmail } from "./membership.emails";
import {
  claimReminder,
  expireEndedMemberships,
  findMembershipsEndingSoon,
  finishReminder,
  type ReminderKind,
} from "./membership.repository";

export interface MembershipJobSummary {
  expired: number;
  reminders: { sent: number; failed: number; alreadyHandled: number };
  /** Reminders weren't attempted because email isn't set up; they go out once it is */
  emailNotConfigured: boolean;
  /** In-app / push notifications created this run (expiry + reminders) */
  notifications: number;
}

/**
 * The daily membership work. Safe to run as often as you like, and from several servers:
 * 1. Active memberships whose end date has passed become "expired".
 * 2. Members whose membership ends within 15 days get a renewal reminder, and another on the last
 *    day. Each reminder is recorded (membership_notifications) so it goes out once per period.
 */
export async function runMembershipJobs(): Promise<MembershipJobSummary> {
  const expiredMembers = await expireEndedMemberships(db);
  const expired = expiredMembers.length;
  const reminders = { sent: 0, failed: 0, alreadyHandled: 0 };
  let notifications = 0;

  // Push / inbox: once per member and period (dedupe key), whether or not email is set up
  for (const m of expiredMembers) {
    if (await notifyMember(m.id, "membership_expired", membershipExpired({ endDate: m.membership_end }), `expired:${m.membership_end}`)) notifications++;
  }
  const endingSoon = await findMembershipsEndingSoon(db);
  for (const m of endingSoon) {
    const lastDay = m.days_left === 0;
    const content = renewalReminder({ endDate: m.membership_end, daysLeft: m.days_left, lastDay });
    const key = `${lastDay ? "renewal_last_day" : "renewal_15_days"}:${m.membership_end}`;
    if (await notifyMember(m.member_id, "renewal_reminder", content, key)) notifications++;
  }

  // Email: without SMTP nothing is recorded, so due reminders still go out on the first run after
  // SMTP is set up (while the member is still within the 15 days)
  if (!isMailConfigured()) return { expired, reminders, emailNotConfigured: true, notifications };

  for (const m of endingSoon) {
    if (!m.email) continue; // signed up with a mobile number only: the push and inbox reach them
    const lastDay = m.days_left === 0;
    const kind: ReminderKind = lastDay ? "renewal_last_day" : "renewal_15_days";
    const claim = await claimReminder(m.member_id, kind, m.membership_end, db);
    if (!claim) {
      reminders.alreadyHandled++;
      continue;
    }
    const result = await sendMail(
      renewalReminderEmail({
        name: m.name,
        email: m.email,
        endDate: m.membership_end,
        daysLeft: m.days_left,
        lastDay,
        cardNumber: m.card_number,
        cardTypeNameEn: m.card_type_name_en,
        cardTypeNameAr: m.card_type_name_ar,
      }),
    );
    await finishReminder(claim, result.sent ? { sent: true } : { sent: false, error: result.reason }, db);
    if (result.sent) reminders.sent++;
    else reminders.failed++;
  }

  return { expired, reminders, emailNotConfigured: false, notifications };
}
