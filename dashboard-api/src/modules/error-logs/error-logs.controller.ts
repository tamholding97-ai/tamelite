import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { getErrorLog, getErrorLogs, getErrorLogSummary } from "./error-logs.service";
import { listErrorLogsQuery } from "./error-logs.validation";

const permission = "errorLogs.view";

// GET /api/v1/error-logs?page&pageSize&source&category&severity&code&search&path&who&platform&appVersion&dateFrom&dateTo&sortBy&sortDir
export const list = route(async ({ req }) => ok(await getErrorLogs(parseQuery(req, listErrorLogsQuery))), { permission });

// GET /api/v1/error-logs/summary  -> last 24 hours counts and the most frequent codes
export const summary = route(async () => ok(await getErrorLogSummary()), { permission });

// GET /api/v1/error-logs/:id  -> everything, including the internal detail, stack and context
export const get = route<{ id: string }>(async ({ params }) => ok(await getErrorLog(params.id)), { permission });
