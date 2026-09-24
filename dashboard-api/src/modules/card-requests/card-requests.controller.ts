import { Errors } from "@/lib/errors";
import { hasPermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import {
  addCardRequest,
  editCardRequest,
  getCardRequest,
  getCardRequests,
  removeCardRequest,
  resendTemporaryPassword,
  reviewCardRequest,
} from "./card-requests.service";
import { createCardRequestBody, listCardRequestsQuery, reviewCardRequestBody, updateCardRequestBody } from "./card-requests.validation";

// GET /api/v1/card-requests?status&cardType&limit&offset
// Deleted requests are left out unless status=deleted, which needs cardRequests.manage.
export const list = route(
  async ({ req, user, locale }) => {
    const query = parseQuery(req, listCardRequestsQuery);
    if (query.status === "deleted" && !hasPermission(user, "cardRequests.manage")) throw Errors.permissionDenied();
    return ok(await getCardRequests(query, locale));
  },
  { permission: "cardRequests.view" },
);

// POST /api/v1/card-requests  { name, email, phone, cardType, memberId?, note? }  -> pending, no payment
export const create = route(
  async ({ req, user, locale }) =>
    created(await addCardRequest(await parseBody(req, createCardRequestBody, { email: "INVALID_EMAIL" }), user.id, locale)),
  { permission: "cardRequests.create" },
);

// GET /api/v1/card-requests/:id
export const get = route<{ id: string }>(async ({ params, locale }) => ok(await getCardRequest(params.id, locale)), {
  permission: "cardRequests.view",
});

// PATCH /api/v1/card-requests/:id  { status: "approved" | "rejected", note? }
// Approving may register a new member; the response then carries their temporary password (shown once).
export const review = route<{ id: string }>(
  async ({ req, params, user, locale }) =>
    ok(await reviewCardRequest(params.id, await parseBody(req, reviewCardRequestBody), user.id, locale)),
  { permission: "cardRequests.review" },
);

// PUT /api/v1/card-requests/:id  { name, email, phone, cardType, note? }  (pending only)
export const update = route<{ id: string }>(
  async ({ req, params, locale }) =>
    ok(await editCardRequest(params.id, await parseBody(req, updateCardRequestBody, { email: "INVALID_EMAIL" }), locale)),
  { permission: "cardRequests.manage" },
);

// DELETE /api/v1/card-requests/:id  (pending or rejected; marks it deleted, the row is kept)
export const remove = route<{ id: string }>(
  async ({ params, user, locale }) => ok(await removeCardRequest(params.id, user.id, locale)),
  { permission: "cardRequests.manage" },
);

// POST /api/v1/card-requests/:id/resend-password  (super admin; approved requests whose member
// still has a temporary password). Issues a new one, emails it, and returns it once.
export const resendPassword = route<{ id: string }>(async ({ params }) => ok(await resendTemporaryPassword(params.id)), {
  permission: "cardRequests.manage",
});
