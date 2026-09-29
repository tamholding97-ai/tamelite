import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { getCategoryMembers, getCategoryUsage, getMemberUsage, getMemberUsageDetail } from "./reports.service";
import { categoryMembersQuery, memberUsageQuery, periodQuery } from "./reports.validation";

const permission = "reports.view";

// GET /api/v1/reports/category-usage/members?dateFrom&dateTo&search&page&pageSize&sortBy&sortDir
export const members = route(async ({ req, locale }) => ok(await getMemberUsage(parseQuery(req, memberUsageQuery), locale)), { permission });

// GET /api/v1/reports/category-usage/members/:id?dateFrom&dateTo  -> every category that member opened
export const member = route<{ id: string }>(
  async ({ req, params, locale }) => ok(await getMemberUsageDetail(params.id, parseQuery(req, periodQuery), locale)),
  { permission },
);

// GET /api/v1/reports/category-usage/categories?dateFrom&dateTo  -> the whole tree with usage
export const categories = route(async ({ req, locale }) => ok(await getCategoryUsage(parseQuery(req, periodQuery), locale)), { permission });

// GET /api/v1/reports/category-usage/categories/:id/members?dateFrom&dateTo&page&pageSize
export const categoryMembers = route<{ id: string }>(
  async ({ req, params, locale }) => ok(await getCategoryMembers(params.id, parseQuery(req, categoryMembersQuery), locale)),
  { permission },
);
