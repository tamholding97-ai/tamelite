import { db } from "@/lib/db";
import { isMailConfigured, sendMail } from "@/lib/mailer";
import { membershipEndedToFree, membershipExpired, renewalReminder } from "@/modules/notifications/notifications.templates";
import { runOfferNotifications } from "@/modules/notifications/notifications.jobs";
import { notifyMember, retryFailedPushes } from "@/modules/notifications/notifications.service";
import { endOffers } from "@/modules/offers/offers.service";
import { syncLiveStatus } from "@/modules/partners/partners.repository";
import { endPromotions } from "@/modules/promotions/promotions.service";
import { renewalReminderEmail } from "./membership.emails";
import {
  claimReminder,
  expireEndedMemberships,
  findMembershipsEndingSoon,
  moveEndedMembershipsToFree,
  finishReminder,
  type ReminderKind,
} from "./membership.repository";

export interface MembershipJobSummary {
  /** Paid memberships that ended: back on the Free card, still active */
  movedToFree: number;
  /** Ended without a Free card type to move to: expired */
  expired: number;
  reminders: { sent: number; failed: number; alreadyHandled: number };
  /** Reminders weren't attempted because email isn't set up; they go out once it is */
  emailNotConfigured: boolean;
  /** In-app / push notifications created this run (expiry + reminders) */
  notifications: number;
  /** Offers whose end date passed: made inactive */
  endedOffers: number;
  /** Branches and partners switched on / off by their offers (offers start and end with the date) */
  liveStatus: { branches: number; partners: number };
  /** Partner promotions whose end date passed: made inactive */
  endedPromotions: number;
  /** Automatic offer notifications: Expiring Savings reminders and New Deals & Offers */
  offerNotifications: { expiring: number; newOffers: number };
  /** Failed / stuck pushes tried again, and how many got through */
  pushRetries: { retried: number; pushed: number };
}

/**
 * The daily membership work. Safe to run as often as you like, and from several servers:
 * 1. Active members whose paid membership has ended go back to the Free card (still active). Only
 *    if there's no active Free card type do they become "expired" instead.
 * 2. Members whose membership ends within 15 days get a renewal reminder, and another on the last
 *    day. Each reminder is recorded (membership_notifications) so it goes out once per period.
 * 3. Offers whose end date has passed become inactive; branches without an offer (and partners
 *    without an active branch) become inactive, and ones whose offer starts today active. Partner
 *    promotions whose end date has passed become inactive.
 * 4. Offer notifications: saved offers about to end, and new offers members are interested in.
 */
export async function runMembershipJobs(): Promise<MembershipJobSummary> {
  const endedOffers = await endOffers();
  const liveStatus = await syncLiveStatus();
  const endedPromotions = await endPromotions();
  const offerNotifications = await runOfferNotifications();
  const pushRetries = await retryFailedPushes();
  const movedMembers = await moveEndedMembershipsToFree(db);
  const movedToFree = movedMembers.length;
  const expiredMembers = await expireEndedMemberships(db);
  const expired = expiredMembers.length;
  const reminders = { sent: 0, failed: 0, alreadyHandled: 0 };
  let notifications = 0;

  // Push / inbox: once per member and period (dedupe key), whether or not email is set up
  for (const m of movedMembers) {
    const content = membershipEndedToFree({ endDate: m.membership_end, cardEn: m.card_en, cardAr: m.card_ar });
    if (await notifyMember(m.id, "membership_expired", content, `expired:${m.membership_end}`)) notifications++;
  }
  for (const m of expiredMembers) {
    if (await notifyMember(m.id, "membership_expired", membershipExpired({ endDate: m.membership_end }), `expired:${m.membership_end}`)) notifications++;
  }
  const endingSoon = await findMembershipsEndingSoon(db);
  for (const m of endingSoon) {
    const lastDay = m.days_left === 0;
    const content = renewalReminder({ endDate: m.membership_end, daysLeft: m.days_left, lastDay });
    const key = `${lastDay ? "renewal_last_day" : "renewal_15_days"}:${m.membership_end}`;
    // The reminder has its own email (below)
    if (await notifyMember(m.member_id, "renewal_reminder", content, key, { email: false })) notifications++;
  }

  // Email: without SMTP nothing is recorded, so due reminders still go out on the first run after
  // SMTP is set up (while the member is still within the 15 days)
  if (!isMailConfigured()) return { movedToFree, expired, reminders, emailNotConfigured: true, notifications, endedOffers, liveStatus, endedPromotions, offerNotifications, pushRetries };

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

  return { movedToFree, expired, reminders, emailNotConfigured: false, notifications, endedOffers, liveStatus, endedPromotions, offerNotifications, pushRetries };
}
