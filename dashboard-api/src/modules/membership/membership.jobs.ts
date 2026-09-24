import { db } from "@/lib/db";
import { isMailConfigured, sendMail } from "@/lib/mailer";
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
}

/**
 * The daily membership work. Safe to run as often as you like, and from several servers:
 * 1. Active memberships whose end date has passed become "expired".
 * 2. Members whose membership ends within 15 days get a renewal reminder, and another on the last
 *    day. Each reminder is recorded (membership_notifications) so it goes out once per period.
 */
export async function runMembershipJobs(): Promise<MembershipJobSummary> {
  const expired = await expireEndedMemberships(db);
  const reminders = { sent: 0, failed: 0, alreadyHandled: 0 };
  // Without email nothing is recorded, so due reminders still go out on the first run after
  // SMTP is set up (while the member is still within the 15 days)
  if (!isMailConfigured()) return { expired, reminders, emailNotConfigured: true };

  for (const m of await findMembershipsEndingSoon(db)) {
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

  return { expired, reminders, emailNotConfigured: false };
}
