import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { approveApplication, getApplication, getApplications, rejectApplication } from "./partner-applications.service";
import { approveBody, listApplicationsQuery, rejectBody } from "./partner-applications.validation";

const manage = { permission: "partnerApplications.manage" };

// GET /api/v1/partner-applications?status=pending|approved|rejected&search=&page=&pageSize=
//   -> { items, total, page, pageSize, counts: { pending, approved, rejected } }
export const list = route(async ({ req, locale }) => ok(await getApplications(parseQuery(req, listApplicationsQuery), locale)), manage);

// GET /api/v1/partner-applications/:id
export const detail = route<{ id: string }>(async ({ params, locale }) => ok(await getApplication(params.id, locale)), manage);

// POST /api/v1/partner-applications/:id/approve  { partnerId?, note? }  -> a new inactive partner (or the chosen one)
export const approve = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await approveApplication(params.id, await parseBody(req, approveBody), user.id, locale)),
  manage,
);

// POST /api/v1/partner-applications/:id/reject  { note? }
export const reject = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await rejectApplication(params.id, await parseBody(req, rejectBody), user.id, locale)),
  manage,
);
