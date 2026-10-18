import type { Locale } from "@/config/constants";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/modules/attachments/attachments.service";
import { isUuid } from "@/utils/validation";
import type { CreatePromotionBody, ListPromotionsQuery, UpdatePromotionBody } from "./promotions.validation";

// Partner Promotions (super admin): a picture for an active partner, shown in the app from its start
// date to its end date (both included, server date). Before the start it waits ("scheduled"); the day
// after the end it becomes inactive by itself ("ended", the hourly job). The super admin can make it
// inactive at any time. Never deleted: "delete" marks it removed and it leaves the list.
// The app gets only live ones: active, in its dates, its partner active, with a picture.
// "Other" promotions (partner_id NULL) aren't for a partner: a title (both languages) instead of its
// name, and an optional link opened on tap.

interface PromotionRow {
  id: string;
  partner_id: string | null;
  partner_name_en: string | null;
  partner_name_ar: string | null;
  /** true for "Other" ones (no partner to be inactive) */
  partner_active: boolean;
  title_en: string | null;
  title_ar: string | null;
  link_url: string | null;
  starts_on: string;
  ends_on: string;
  status: "active" | "inactive";
  inactive_reason: "manual" | "ended" | null;
  state: "live" | "scheduled" | "ended" | "inactive";
  created_at: Date;
  updated_at: Date;
  updated_by_name: string | null;
}

// The state, from its status and dates (server date): an active one past its end counts as ended
// even before the job marks it
const STATE = `CASE
    WHEN pr.status = 'inactive' AND pr.inactive_reason = 'ended' THEN 'ended'
    WHEN pr.status = 'inactive' THEN 'inactive'
    WHEN pr.ends_on < CURRENT_DATE THEN 'ended'
    WHEN pr.starts_on > CURRENT_DATE THEN 'scheduled'
    ELSE 'live' END`;

const SELECT = `
  SELECT pr.id, pr.partner_id, p.name_en AS partner_name_en, p.name_ar AS partner_name_ar, COALESCE(p.status = 'active', true) AS partner_active,
         pr.title_en, pr.title_ar, pr.link_url, pr.starts_on::text, pr.ends_on::text, pr.status, pr.inactive_reason, ${STATE} AS state, pr.created_at, pr.updated_at,
         u.name AS updated_by_name
  FROM partner_promotions pr
  LEFT JOIN partners p ON p.id = pr.partner_id
  LEFT JOIN users u ON u.id = COALESCE(pr.updated_by, pr.created_by)`;

const SORT_SQL: Record<ListPromotionsQuery["sortBy"], string> = {
  partner: "lower(COALESCE(p.name_en, pr.title_en))",
  picture: `EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = 'promotion' AND a.owner_id = pr.id AND a.status = 'active')`,
  startsOn: "pr.starts_on",
  endsOn: "pr.ends_on",
  state: `CASE ${STATE} WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'inactive' THEN 2 ELSE 3 END`,
  createdAt: "pr.created_at",
  updatedAt: "pr.updated_at",
};

const notFound = () => new AppError("PROMOTION_NOT_FOUND", "Promotion not found");
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

async function present(rows: PromotionRow[], locale: Locale) {
  const [pictures, logos] = await Promise.all([
    picturesFor(
      "promotion",
      rows.map((r) => r.id),
    ),
    picturesFor("partner", [...new Set(rows.flatMap((r) => (r.partner_id ? [r.partner_id] : [])))]),
  ]);
  return rows.map((r) => {
    const picture = pictures.get(r.id)?.cover ?? null;
    const partner = r.partner_id
      ? { id: r.partner_id, name: pick(r.partner_name_en ?? "", r.partner_name_ar ?? "", locale), isActive: r.partner_active, logo: logos.get(r.partner_id)?.logo ?? null }
      : null;
    return {
      id: r.id,
      /** partner: for a partner · other: not for a partner (a title and an optional link) */
      type: partner ? ("partner" as const) : ("other" as const),
      /** What to call it: the partner's name, or the title */
      name: partner ? partner.name : pick(r.title_en ?? "", r.title_ar ?? "", locale),
      /** null for "Other" */
      partner,
      titleEn: r.title_en,
      titleAr: r.title_ar,
      linkUrl: r.link_url,
      /** The promotion's picture (null until uploaded: then it isn't shown in the app) */
      picture,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      /** On (not made inactive by the super admin, not ended) */
      isActive: r.status === "active" && r.state !== "ended",
      /** live (in the app now) · scheduled (waits for its start date) · ended · inactive (made inactive) */
      state: r.state,
      /** Really in the app right now: live, its partner active, and it has a picture */
      isShownInApp: r.state === "live" && r.partner_active && picture !== null,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      updatedBy: r.updated_by_name,
    };
  });
}

export async function getPromotions(filters: ListPromotionsQuery, locale: Locale) {
  const values: unknown[] = [];
  const where = ["pr.status <> 'removed'"];
  if (filters.state) {
    values.push(filters.state);
    where.push(`${STATE} = $${values.length}`);
  }
  if (filters.partnerId === "other") where.push("pr.partner_id IS NULL");
  else if (filters.partnerId) {
    values.push(filters.partnerId);
    where.push(`pr.partner_id = $${values.length}`);
  }
  const filter = `WHERE ${where.join(" AND ")}`;
  const page = [...values, filters.pageSize, (filters.page - 1) * filters.pageSize];
  const [rows, total, counts] = await Promise.all([
    queryRows<PromotionRow>(
      `${SELECT} ${filter}
       ORDER BY ${SORT_SQL[filters.sortBy]} ${filters.sortBy === "picture" ? (filters.sortDir === "asc" ? "DESC" : "ASC") : filters.sortDir === "desc" ? "DESC" : "ASC"},
                pr.starts_on DESC, pr.created_at DESC, pr.id
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      page,
    ),
    queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM partner_promotions pr ${filter}`, values),
    queryOne<{ live: number; scheduled: number; ended: number; inactive: number }>(
      `SELECT count(*) FILTER (WHERE s = 'live')::int AS live, count(*) FILTER (WHERE s = 'scheduled')::int AS scheduled,
              count(*) FILTER (WHERE s = 'ended')::int AS ended, count(*) FILTER (WHERE s = 'inactive')::int AS inactive
       FROM (SELECT ${STATE} AS s FROM partner_promotions pr WHERE pr.status <> 'removed') x`,
    ),
  ]);
  return {
    items: await present(rows, locale),
    total: total?.n ?? 0,
    page: filters.page,
    pageSize: filters.pageSize,
    /** How many in each state (tabs) */
    counts: counts ?? { live: 0, scheduled: 0, ended: 0, inactive: 0 },
  };
}

async function findRow(id: string) {
  return isUuid(id) ? queryOne<PromotionRow>(`${SELECT} WHERE pr.id = $1 AND pr.status <> 'removed'`, [id]) : null;
}

export async function getPromotion(id: string, locale: Locale) {
  const row = await findRow(id);
  if (!row) throw notFound();
  return (await present([row], locale))[0];
}

/** The partners a promotion can be for: the active ones (the add form's dropdown). */
export async function getPromotionPartners(locale: Locale) {
  const rows = await queryRows<{ id: string; name_en: string; name_ar: string }>(
    `SELECT id, name_en, name_ar FROM partners WHERE status = 'active' ORDER BY lower(name_en)`,
  );
  return { items: rows.map((r) => ({ id: r.id, name: pick(r.name_en, r.name_ar, locale) })) };
}

interface Values {
  partnerId: string | null;
  titleEn: string | null;
  titleAr: string | null;
  linkUrl: string | null;
  startsOn: string;
  endsOn: string;
  isActive: boolean;
}

async function check(values: Values, current: PromotionRow | null) {
  // "Other": both titles (a partner one has none: they're dropped below)
  if (values.partnerId === null && (!values.titleEn || !values.titleAr)) {
    throw new AppError("VALIDATION_ERROR", "Add the title in English and Arabic");
  }
  if (values.endsOn < values.startsOn) throw new AppError("PROMOTION_DATES_INVALID", "The end date can't be before the start date");
  const today = (await queryOne<{ d: string }>(`SELECT CURRENT_DATE::text AS d`))!.d;
  // An ended promotion can't be on: it would go off again straight away
  if (values.isActive && values.endsOn < today) {
    throw new AppError("PROMOTION_ENDED", "The end date has passed. Choose a later end date to make it active.");
  }
  // A new partner (or the partner changed) must be active; the current one may stay even if made inactive since
  if (values.partnerId && (!current || current.partner_id !== values.partnerId)) {
    const partner = await queryOne<{ active: boolean }>(`SELECT status = 'active' AS active FROM partners WHERE id = $1`, [values.partnerId]);
    if (!partner) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
    if (!partner.active) throw new AppError("PARTNER_INACTIVE", "This partner is inactive. Choose an active partner.");
  }
}

/** A partner promotion keeps no title or link; an "Other" one keeps its own */
const otherFields = (v: Values) => (v.partnerId ? [null, null, null] : [v.titleEn, v.titleAr, v.linkUrl]);

export async function addPromotion(input: CreatePromotionBody, userId: string, locale: Locale) {
  const { confirmOtherActive, ...fields } = input;
  const values: Values = { ...fields, titleEn: fields.titleEn ?? null, titleAr: fields.titleAr ?? null, linkUrl: fields.linkUrl ?? null };
  await check(values, null);
  // The partner already has a live or scheduled promotion: the dashboard warns, and adds only once confirmed
  if (values.partnerId && !confirmOtherActive) {
    const other = await queryOne<{ count: number; starts_on: string; ends_on: string }>(
      `SELECT count(*) OVER ()::int AS count, starts_on::text, ends_on::text FROM partner_promotions
       WHERE partner_id = $1 AND status = 'active' AND ends_on >= CURRENT_DATE ORDER BY starts_on LIMIT 1`,
      [values.partnerId],
    );
    if (other) {
      throw new AppError(
        "PROMOTION_PARTNER_HAS_ACTIVE",
        `This partner already has ${other.count === 1 ? "an active promotion" : `${other.count} active promotions`} (${other.starts_on} to ${other.ends_on}). Confirm to add another.`,
      );
    }
  }
  const row = await queryOne<{ id: string }>(
    `INSERT INTO partner_promotions (partner_id, title_en, title_ar, link_url, starts_on, ends_on, status, inactive_reason, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`,
    [values.partnerId, ...otherFields(values), values.startsOn, values.endsOn, values.isActive ? "active" : "inactive", values.isActive ? null : "manual", userId],
  );
  return getPromotion(row!.id, locale);
}

export async function editPromotion(id: string, changes: UpdatePromotionBody, userId: string, locale: Locale) {
  const current = await findRow(id);
  if (!current) throw notFound();
  const values: Values = {
    partnerId: changes.partnerId !== undefined ? changes.partnerId : current.partner_id,
    titleEn: changes.titleEn !== undefined ? changes.titleEn : current.title_en,
    titleAr: changes.titleAr !== undefined ? changes.titleAr : current.title_ar,
    linkUrl: changes.linkUrl !== undefined ? changes.linkUrl : current.link_url,
    startsOn: changes.startsOn ?? current.starts_on,
    endsOn: changes.endsOn ?? current.ends_on,
    isActive: changes.isActive ?? (current.status === "active" && current.state !== "ended"),
  };
  await check(values, current);
  // Off: by the super admin ("manual"), or it stays "ended" when only its other fields changed
  const reason = values.isActive ? null : changes.isActive === false || current.inactive_reason !== "ended" ? "manual" : "ended";
  await db.query(
    `UPDATE partner_promotions SET partner_id = $2, title_en = $3, title_ar = $4, link_url = $5, starts_on = $6, ends_on = $7, status = $8,
       inactive_reason = $9, updated_by = $10 WHERE id = $1`,
    [id, values.partnerId, ...otherFields(values), values.startsOn, values.endsOn, values.isActive ? "active" : "inactive", reason, userId],
  );
  return getPromotion(id, locale);
}

/** "Delete": marked removed (kept in the database) and no longer listed. */
export async function removePromotion(id: string, userId: string) {
  if (!(await findRow(id))) throw notFound();
  await db.query(`UPDATE partner_promotions SET status = 'removed', removed_at = now(), removed_by = $2, updated_by = $2 WHERE id = $1`, [id, userId]);
  return { id, removed: true };
}

/** Hourly job: promotions whose end date has passed become inactive ("ended"). Returns how many. */
export async function endPromotions() {
  const rows = await queryRows<{ id: string }>(
    `UPDATE partner_promotions SET status = 'inactive', inactive_reason = 'ended' WHERE status = 'active' AND ends_on < CURRENT_DATE RETURNING id`,
  );
  return rows.length;
}
