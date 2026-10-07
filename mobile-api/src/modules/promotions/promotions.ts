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
// inactive ones are never sent.

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

export async function getPromotions(locale: Locale) {
  const rows = await queryRows<{ id: string; partner_id: string; name_en: string; name_ar: string; starts_on: string; ends_on: string }>(
    `SELECT pr.id, pr.partner_id, p.name_en, p.name_ar, pr.starts_on::text, pr.ends_on::text
     FROM partner_promotions pr JOIN partners p ON p.id = pr.partner_id
     WHERE pr.status = 'active' AND ${PARTNER_HAS_BRANCH} AND pr.starts_on <= CURRENT_DATE AND pr.ends_on >= CURRENT_DATE
     ORDER BY pr.sort_order, pr.starts_on DESC, pr.created_at DESC`,
  );
  const [pictures, logos] = await Promise.all([
    picturesFor(
      "promotion",
      rows.map((r) => r.id),
    ),
    picturesFor("partner", [...new Set(rows.map((r) => r.partner_id))]),
  ]);
  const items = rows
    .map((r) => {
      const picture = pictures.get(r.id)?.cover;
      const logo = logos.get(r.partner_id)?.logo;
      return {
        id: r.id,
        /** The promotion picture (WebP, up to about 1600 px wide) */
        image: picture?.large ?? picture?.medium ?? picture?.small ?? null,
        /** A smaller copy (about 900 px) for lists */
        imageMedium: picture?.medium ?? picture?.small ?? null,
        partnerId: r.partner_id,
        partnerName: pick(r.name_en, r.name_ar, locale),
        partnerLogo: logo?.small ?? logo?.medium ?? null,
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
//   -> { items: [{ id, image, imageMedium, partnerId, partnerName, partnerLogo, startsOn, endsOn }], total, page, pageSize, hasMore }
// Tapping one opens the partner: GET /api/v1/partners/{partnerId}
export const listPromotions = route(
  async ({ req, locale }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    return ok(pageOf(await getPromotions(locale), page, pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);
