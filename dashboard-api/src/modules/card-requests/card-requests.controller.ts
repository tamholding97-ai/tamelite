import { parseBody, parseQuery, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import { addCardRequest, getCardRequest, getCardRequests, reviewCardRequest } from "./card-requests.service";
import { createCardRequestBody, listCardRequestsQuery, reviewCardRequestBody } from "./card-requests.validation";

// GET /api/v1/card-requests?status&cardType&limit&offset
export const list = route(async ({ req }) => ok(await getCardRequests(parseQuery(req, listCardRequestsQuery))), {
  permission: "cardRequests.view",
});

// POST /api/v1/card-requests  { name, email, cardType, phone?, memberId?, note? }
export const create = route(
  async ({ req }) => created(await addCardRequest(await parseBody(req, createCardRequestBody, { email: "INVALID_EMAIL" }))),
  { permission: "cardRequests.create" },
);

// GET /api/v1/card-requests/:id
export const get = route<{ id: string }>(async ({ params }) => ok(await getCardRequest(params.id)), {
  permission: "cardRequests.view",
});

// PATCH /api/v1/card-requests/:id  { status: "approved" | "rejected", note? }
export const review = route<{ id: string }>(
  async ({ req, params, user }) =>
    ok(await reviewCardRequest(params.id, await parseBody(req, reviewCardRequestBody), user.id)),
  { permission: "cardRequests.review" },
);
