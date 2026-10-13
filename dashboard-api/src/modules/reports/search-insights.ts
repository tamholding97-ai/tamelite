import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { toIso } from "@/utils/validation";
import { periodOf } from "./reports.service";
import { periodQuery } from "./reports.validation";

// Search Insights report: what members search for in the app, and above all what they search for
// and don't find (the partners and categories to sign next). From each member's search history
// (member_recent_searches: one row per member and search, with how often and the result count the
// last time); a search counts in the period when that member last searched it in the period.

const LIMIT = 50;

interface TermRow {
  query: string;
  searches: number;
  members: number;
  last_at: Date;
  results: number | null;
}

const terms = (where: string, values: unknown[]) =>
  queryRows<TermRow>(
    `SELECT (array_agg(s.query ORDER BY s.searched_at DESC))[1] AS query, sum(s.search_count)::int AS searches,
            count(DISTINCT s.member_id)::int AS members, max(s.searched_at) AS last_at, max(s.result_count)::int AS results
     FROM member_recent_searches s
     WHERE s.searched_at >= $1::date AND s.searched_at < $2::date + 1 AND ${where}
     GROUP BY s.query_key
     ORDER BY searches DESC, members DESC, last_at DESC
     LIMIT ${LIMIT}`,
    values,
  );

const present = (r: TermRow) => ({ query: r.query, searches: r.searches, members: r.members, lastAt: toIso(r.last_at), results: r.results });

// GET /api/v1/reports/searches?dateFrom&dateTo  (default: the last 30 days)
//   -> { period, totals: { searches, members, terms, noResultSearches, noResultTerms },
//        noResults: [{ query, searches, members, lastAt }], top: [{ query, searches, members, lastAt, results }] }
export const searches = route(
  async ({ req }) => {
    const period = periodOf(parseQuery(req, periodQuery));
    const values = [period.from, period.to];
    const [totals, noResults, top] = await Promise.all([
      queryOne<{ searches: number; members: number; terms: number; no_result_searches: number; no_result_terms: number }>(
        `SELECT COALESCE(sum(search_count), 0)::int AS searches, count(DISTINCT member_id)::int AS members, count(DISTINCT query_key)::int AS terms,
                COALESCE(sum(search_count) FILTER (WHERE result_count = 0), 0)::int AS no_result_searches,
                count(DISTINCT query_key) FILTER (WHERE result_count = 0)::int AS no_result_terms
         FROM member_recent_searches WHERE searched_at >= $1::date AND searched_at < $2::date + 1`,
        values,
      ),
      terms("s.result_count = 0", values),
      terms("true", values),
    ]);
    return ok({
      period,
      totals: {
        searches: totals?.searches ?? 0,
        members: totals?.members ?? 0,
        terms: totals?.terms ?? 0,
        noResultSearches: totals?.no_result_searches ?? 0,
        noResultTerms: totals?.no_result_terms ?? 0,
      },
      noResults: noResults.map(present),
      top: top.map(present),
    });
  },
  { permission: "reports.view" },
);
