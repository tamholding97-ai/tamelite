import { db, queryOne, type Queryable } from "@/lib/db";

// Names that must not repeat (categories, partners, popular locations) are compared the way people
// read them: upper / lower case and extra spaces don't count, so "Coffee  Shop" and "coffee shop" are
// the same name. The English and the Arabic name are each checked.

// Any run of white space (tabs, line breaks too) becomes one space, then the ends are trimmed
const key = (sql: string) => `btrim(lower(regexp_replace(${sql}, '\\s+', ' ', 'g')))`;

type Table = "categories" | "partners" | "popular_locations";

/**
 * Which of the names (en / ar) another row of `table` already has, or null when both are free.
 * `scope` narrows the rows compared (SQL using $4, $5…), e.g. the same parent category.
 */
export async function sameName(
  table: Table,
  names: { en?: string | null; ar?: string | null },
  opts: { exceptId?: string | null; scope?: string; scopeParams?: unknown[] } = {},
  q: Queryable = db,
): Promise<"en" | "ar" | null> {
  if (!names.en && !names.ar) return null;
  const row = await queryOne<{ lang: "en" | "ar" }>(
    `SELECT CASE WHEN ${key("name_en")} = ${key("$1::text")} THEN 'en' ELSE 'ar' END AS lang
     FROM ${table}
     WHERE (${key("name_en")} = ${key("$1::text")} OR ${key("name_ar")} = ${key("$2::text")})
       AND id IS DISTINCT FROM $3::uuid
       ${opts.scope ? `AND (${opts.scope})` : ""}
     LIMIT 1`,
    [names.en ?? null, names.ar ?? null, opts.exceptId ?? null, ...(opts.scopeParams ?? [])],
    q,
  );
  return row?.lang ?? null;
}
