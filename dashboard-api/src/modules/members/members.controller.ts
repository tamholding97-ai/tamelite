import { Errors } from "@/lib/errors";
import { ok } from "@/lib/response";
import { hasPermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { changeMemberStatus, disableMemberTwoFactor, editMember, getMember, getMembers, renewMember } from "./members.service";
import { changeMemberStatusBody, listMembersQuery, renewMemberBody, updateMemberBody } from "./members.validation";

// GET /api/v1/members?page&pageSize&name&email&phone&cardNumber&cardType&status&source&dateFrom&dateTo&sortBy&sortDir
// Deactivated members are left out unless status=deactivated, which needs members.manage.
export const list = route(
  async ({ req, user, locale }) => {
    const query = parseQuery(req, listMembersQuery);
    if ((query.status === "deactivated" || query.status === "deleted") && !hasPermission(user, "members.manage")) throw Errors.permissionDenied();
    return ok(await getMembers(query, locale));
  },
  { permission: "members.view" },
);

// GET /api/v1/members/:id
export const get = route<{ id: string }>(async ({ params, locale }) => ok(await getMember(params.id, locale)), {
  permission: "members.view",
});

// PUT /api/v1/members/:id  { name, email, phone, cardType }  (super admin)
export const update = route<{ id: string }>(
  async ({ req, params, locale }) =>
    ok(await editMember(params.id, await parseBody(req, updateMemberBody, { email: "INVALID_EMAIL" }), locale)),
  { permission: "members.manage" },
);

// PATCH /api/v1/members/:id  { status: "active" | "suspended" | "deactivated", cardType?, period? }  (super admin)
// Only the status changes; the member's data always stays in the database. Activating a member
// without a membership yet ("waiting") also takes the card type and period, and starts it.
export const changeStatus = route<{ id: string }>(
  async ({ req, params, user, locale }) =>
    ok(await changeMemberStatus(params.id, await parseBody(req, changeMemberStatusBody), user.id, locale)),
  { permission: "members.manage" },
);

// POST /api/v1/members/:id/two-factor/disable  (super admin)  -> the member
// Turns off the member's authenticator-app sign-in code (lost phone and backup codes).
export const disableTwoFactor = route<{ id: string }>(
  async ({ params, user, locale }) => ok(await disableMemberTwoFactor(params.id, user.id, locale)),
  { permission: "members.manage" },
);

// POST /api/v1/members/:id/renew  { period: "1_month" | "3_months" | "1_year" | "lifetime" }  (super admin)
export const renew = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await renewMember(params.id, await parseBody(req, renewMemberBody), user.id, locale)),
  { permission: "members.manage" },
);
