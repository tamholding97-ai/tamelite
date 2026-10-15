import type { Locale } from "@/config/constants";
import { queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { picturesFor } from "@/lib/media";
import { pageOf } from "@/lib/list-options";
import { PARTNER_HAS_BRANCH } from "@/modules/offers/offers.repository";
import { parseQuery, route } from "@/middleware/route";
import { pageQuery } from "@/modules/offers/offers.validation";

// Partner Promotions: pictures the super admin adds in the dashboard (Partner Promotions), each for
// one partner, shown from its start date to its end date (both included, server date). Only live
// ones are sent: active, in their dates, the partner active, with a picture. Scheduled, ended and
// inactive ones are never sent. "Other" promotions aren't for a partner (a TAM Elite announcement, an
// event): partnerId null, a title instead of the partner's name, and an optional link to open on tap.

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

export async function getPromotions(locale: Locale) {
  const rows = await queryRows<{
    id: string;
    partner_id: string | null;
    name_en: string | null;
    name_ar: string | null;
    title_en: string | null;
    title_ar: string | null;
    link_url: string | null;
    starts_on: string;
    ends_on: string;
  }>(
    `SELECT pr.id, pr.partner_id, p.name_en, p.name_ar, pr.title_en, pr.title_ar, pr.link_url, pr.starts_on::text, pr.ends_on::text
     FROM partner_promotions pr LEFT JOIN partners p ON p.id = pr.partner_id
     WHERE pr.status = 'active' AND (pr.partner_id IS NULL OR (${PARTNER_HAS_BRANCH})) AND pr.starts_on <= CURRENT_DATE AND pr.ends_on >= CURRENT_DATE
     ORDER BY pr.sort_order, pr.starts_on DESC, pr.created_at DESC`,
  );
  const [pictures, logos] = await Promise.all([
    picturesFor(
      "promotion",
      rows.map((r) => r.id),
    ),
    picturesFor("partner", [...new Set(rows.flatMap((r) => (r.partner_id ? [r.partner_id] : [])))]),
  ]);
  const items = rows
    .map((r) => {
      const picture = pictures.get(r.id)?.cover;
      const logo = r.partner_id ? logos.get(r.partner_id)?.logo : null;
      const title = r.partner_id ? pick(r.name_en ?? "", r.name_ar ?? "", locale) : pick(r.title_en ?? "", r.title_ar ?? "", locale);
      return {
        id: r.id,
        /** partner: tapping opens the partner (partnerId) · other: not for a partner; tapping opens `linkUrl` (none: nothing) */
        type: r.partner_id ? ("partner" as const) : ("other" as const),
        /** The partner's name, or an "Other" promotion's title */
        title,
        /** The promotion picture (WebP, up to about 1600 px wide) */
        image: picture?.large ?? picture?.medium ?? picture?.small ?? null,
        /** A smaller copy (about 900 px) for lists */
        imageMedium: picture?.medium ?? picture?.small ?? null,
        /** null for "Other" */
        partnerId: r.partner_id,
        /** The partner's name (an "Other" promotion's title, for apps that only show this) */
        partnerName: title,
        partnerLogo: logo?.small ?? logo?.medium ?? null,
        /** "Other" only: opened on tap (null: nothing opens) */
        linkUrl: r.link_url,
        /** Shown from this day to `endsOn` (both included) */
        startsOn: r.starts_on,
        endsOn: r.ends_on,
      };
    })
    // Without a picture there's nothing to show
    .filter((p) => p.image !== null);
  return items;
}

// GET /api/v1/promotions?page=&pageSize=  (signed in)
//   -> { items: [{ id, type, title, image, imageMedium, partnerId, partnerName, partnerLogo, linkUrl, startsOn, endsOn }], total, page, pageSize, hasMore }
// Tapping one: type "partner" opens the partner (GET /api/v1/partners/{partnerId}); type "other" opens linkUrl, or nothing
export const listPromotions = route(
  async ({ req, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(pageOf(await getPromotions(locale), page, pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);
