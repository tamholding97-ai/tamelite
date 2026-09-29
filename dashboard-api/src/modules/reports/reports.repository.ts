import { queryOne, queryRows } from "@/lib/db";
import { likePattern } from "@/utils/validation";
import type { MemberUsageQuery } from "./reports.validation";

export interface Period {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

// Category opens in the period (server time): kind = 'category', both days included
const IN_PERIOD = `e.kind = 'category' AND e.occurred_at >= $1::date AND e.occurred_at < $2::date + 1`;

const SORT: Record<MemberUsageQuery["sortBy"], string> = {
  opens: "opens",
  categories: "categories",
  lastOpened: "last_opened",
  name: "lower(m.name)",
};

export interface MemberUsageRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: string;
  card_type_name_en: string | null;
  card_type_name_ar: string | null;
  opens: number;
  categories: number;
  last_opened: Date;
}

/** Members who opened categories in the period, with totals (paginated, sortable, searchable). */
export async function listMemberUsage(period: Period, query: MemberUsageQuery) {
  const values: unknown[] = [period.from, period.to];
  let search = "";
  if (query.search) {
    values.push(likePattern(query.search));
    search = `AND (m.name ILIKE $3 OR m.email ILIKE $3 OR m.phone ILIKE $3)`;
  }
  const base = `
    FROM member_usage_events e
    JOIN members m ON m.id = e.member_id
    LEFT JOIN card_types ct ON ct.key = m.plan
    WHERE ${IN_PERIOD} ${search}`;
  const total = await queryOne<{ count: number }>(`SELECT count(DISTINCT m.id)::int AS count ${base}`, values);
  const dir = query.sortDir === "asc" ? "ASC" : "DESC";
  values.push(query.pageSize, (query.page - 1) * query.pageSize);
  const rows = await queryRows<MemberUsageRow>(
    `SELECT m.id, m.name, m.email, m.phone, m.status, ct.name_en AS card_type_name_en, ct.name_ar AS card_type_name_ar,
            count(*)::int AS opens, count(DISTINCT e.category_id)::int AS categories, max(e.occurred_at) AS last_opened
     ${base}
     GROUP BY m.id, ct.name_en, ct.name_ar
     ORDER BY ${SORT[query.sortBy]} ${dir}, opens DESC, m.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

/** Opens per category for these members in the period. */
export function memberCategoryCounts(period: Period, memberIds: string[]) {
  return queryRows<{ member_id: string; category_id: string; opens: number; last_opened: Date }>(
    `SELECT e.member_id, e.category_id, count(*)::int AS opens, max(e.occurred_at) AS last_opened
     FROM member_usage_events e
     WHERE ${IN_PERIOD} AND e.member_id = ANY($3)
     GROUP BY e.member_id, e.category_id`,
    [period.from, period.to, memberIds],
  );
}

export function findMember(id: string) {
  return queryOne<{ id: string; name: string; email: string | null; phone: string | null }>(
    `SELECT id, name, email, phone FROM members WHERE id = $1`,
    [id],
  );
}

/** Every (category, member) pair with its opens in the period: the category report is built from it. */
export function categoryMemberCounts(period: Period) {
  return queryRows<{ category_id: string; member_id: string; opens: number; last_opened: Date }>(
    `SELECT e.category_id, e.member_id, count(*)::int AS opens, max(e.occurred_at) AS last_opened
     FROM member_usage_events e
     WHERE ${IN_PERIOD}
     GROUP BY e.category_id, e.member_id`,
    [period.from, period.to],
  );
}

/** The members who opened any of these categories in the period, most opens first. */
export async function listCategoryMembers(period: Period, categoryIds: string[], page: number, pageSize: number) {
  const total = await queryOne<{ count: number }>(
    `SELECT count(DISTINCT e.member_id)::int AS count FROM member_usage_events e WHERE ${IN_PERIOD} AND e.category_id = ANY($3)`,
    [period.from, period.to, categoryIds],
  );
  const rows = await queryRows<{
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    card_type_name_en: string | null;
    card_type_name_ar: string | null;
    opens: number;
    last_opened: Date;
  }>(
    `SELECT m.id, m.name, m.email, m.phone, ct.name_en AS card_type_name_en, ct.name_ar AS card_type_name_ar,
            count(*)::int AS opens, max(e.occurred_at) AS last_opened
     FROM member_usage_events e
     JOIN members m ON m.id = e.member_id
     LEFT JOIN card_types ct ON ct.key = m.plan
     WHERE ${IN_PERIOD} AND e.category_id = ANY($3)
     GROUP BY m.id, ct.name_en, ct.name_ar
     ORDER BY opens DESC, last_opened DESC, m.id
     LIMIT $4 OFFSET $5`,
    [period.from, period.to, categoryIds, pageSize, (page - 1) * pageSize],
  );
  return { rows, total: total?.count ?? 0 };
}
