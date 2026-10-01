import { queryRows } from "@/lib/db";
import { formatDay } from "@/modules/membership/membership.emails";
import { notifyMember } from "./notifications.service";
import { expiringOffer, newOffers } from "./notifications.templates";

// The automatic offer notifications, run with the hourly jobs (safe to run as often as you like):
//   Expiring Savings     an offer in a member's My List ends within 2 days: one reminder per offer
//   New Deals & Offers   offers that went live in the last day, to members interested in them: at most
//                        one notification a day, never the same offer twice
// Each respects its type's switch (super admin) and the member's own choice (notifyMember).

const LIVE = `o.status = 'active' AND p.status = 'active'
  AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)`;

/** Offers in My List that end today, tomorrow or the day after (the database's date is Qatar's). */
function findExpiringSaved() {
  return queryRows<{ member_id: string; offer_id: string; title_en: string; title_ar: string; partner_en: string; partner_ar: string; valid_to: string; days_left: number }>(
    `SELECT f.member_id, o.id AS offer_id, o.title_en, o.title_ar, p.name_en AS partner_en, p.name_ar AS partner_ar,
            o.valid_to::text, (o.valid_to - CURRENT_DATE)::int AS days_left
     FROM member_favorite_offers f
     JOIN members m ON m.id = f.member_id
     JOIN offers o ON o.id = f.offer_id
     JOIN partners p ON p.id = o.partner_id
     WHERE f.removed_at IS NULL AND m.status = 'active' AND ${LIVE}
       AND o.valid_to BETWEEN CURRENT_DATE AND CURRENT_DATE + 2`,
  );
}

/**
 * Offers that went live in the last day, with the active members interested in each: they opened its
 * category (or the main category above it) in the last 3 months, or that partner, its branches or
 * offers. Offers already announced to a member are left out.
 */
function findNewOffersForMembers() {
  return queryRows<{ member_id: string; offer_id: string; title_en: string; title_ar: string; partner_en: string; partner_ar: string }>(
    `WITH fresh AS (
       SELECT o.id, o.partner_id, o.title_en, o.title_ar, p.name_en AS partner_en, p.name_ar AS partner_ar, o.created_at
       FROM offers o JOIN partners p ON p.id = o.partner_id
       WHERE ${LIVE} AND (o.created_at > now() - interval '1 day' OR o.valid_from = CURRENT_DATE)
     ), places AS (
       SELECT DISTINCT pl.offer_id, pl.category_id FROM offer_places pl
       WHERE pl.is_open AND pl.category_id IS NOT NULL AND pl.offer_id IN (SELECT id FROM fresh)
     ), cats AS (
       SELECT offer_id, category_id FROM places
       UNION SELECT pl.offer_id, c.parent_id FROM places pl JOIN categories c ON c.id = pl.category_id WHERE c.parent_id IS NOT NULL
     ), interested AS (
       SELECT DISTINCT e.member_id, cats.offer_id FROM member_usage_events e JOIN cats ON cats.category_id = e.category_id
       WHERE e.kind = 'category' AND e.occurred_at > now() - interval '3 months'
       UNION
       SELECT DISTINCT e.member_id, f.id FROM member_usage_events e JOIN fresh f ON f.partner_id = e.partner_id
       WHERE e.kind IN ('partner', 'branch', 'offer') AND e.occurred_at > now() - interval '3 months'
     )
     SELECT i.member_id, f.id AS offer_id, f.title_en, f.title_ar, f.partner_en, f.partner_ar
     FROM interested i JOIN fresh f ON f.id = i.offer_id JOIN members m ON m.id = i.member_id
     WHERE m.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.member_id = i.member_id AND n.kind = 'new_offers'
                       AND n.data->>'offerIds' LIKE '%' || f.id::text || '%')
     ORDER BY i.member_id, f.created_at DESC`,
  );
}

/** The date in Qatar, for "one a day" */
const qatarToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar" }).format(new Date());

export async function runOfferNotifications() {
  let expiring = 0;
  for (const o of await findExpiringSaved()) {
    const content = expiringOffer({
      offerId: o.offer_id,
      titleEn: o.title_en,
      titleAr: o.title_ar,
      partnerEn: o.partner_en,
      partnerAr: o.partner_ar,
      endsEn: o.days_left === 0 ? "today" : `on ${formatDay(o.valid_to, "en")}`,
      endsAr: o.days_left === 0 ? "اليوم" : `في ${formatDay(o.valid_to, "ar")}`,
    });
    if (await notifyMember(o.member_id, "expiring_offer", content, `expiring:${o.offer_id}:${o.valid_to}`)) expiring++;
  }

  let newOffersSent = 0;
  const byMember = new Map<string, Awaited<ReturnType<typeof findNewOffersForMembers>>>();
  for (const row of await findNewOffersForMembers()) byMember.set(row.member_id, [...(byMember.get(row.member_id) ?? []), row]);
  const today = qatarToday();
  for (const [memberId, offers] of byMember) {
    const content = newOffers(
      offers.map((o) => ({ offerId: o.offer_id, titleEn: o.title_en, titleAr: o.title_ar, partnerEn: o.partner_en, partnerAr: o.partner_ar })),
    );
    if (await notifyMember(memberId, "new_offers", content, `new_offers:${today}`)) newOffersSent++;
  }
  return { expiring, newOffers: newOffersSent };
}
