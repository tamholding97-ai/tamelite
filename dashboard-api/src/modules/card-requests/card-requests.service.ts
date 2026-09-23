import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid, toIso } from "@/utils/validation";
import {
  activateMemberCard,
  findCardRequestById,
  findPendingByEmail,
  insertCardRequest,
  listCardRequests,
  markReviewed,
  memberExists,
} from "./card-requests.repository";
import type { CardRequest, CardRequestRow } from "./card-requests.types";
import type { CreateCardRequestBody, ListCardRequestsQuery, ReviewCardRequestBody } from "./card-requests.validation";

const notFound = () => new AppError("CARD_REQUEST_NOT_FOUND", "Card request not found");

const present = (row: CardRequestRow): CardRequest => ({
  id: row.id,
  memberId: row.member_id,
  name: row.name,
  email: row.email,
  phone: row.phone,
  cardType: row.card_type,
  status: row.status,
  note: row.note,
  reviewedBy: row.reviewed_by ? { id: row.reviewed_by, name: row.reviewed_by_name ?? "" } : null,
  reviewedAt: toIso(row.reviewed_at),
  requestedAt: toIso(row.requested_at),
});

export async function getCardRequests(query: ListCardRequestsQuery) {
  const { rows, total } = await listCardRequests(query);
  return { items: rows.map(present), total, limit: query.limit, offset: query.offset };
}

export async function getCardRequest(id: string) {
  const row = isUuid(id) ? await findCardRequestById(id) : null;
  if (!row) throw notFound();
  return present(row);
}

export async function addCardRequest(input: CreateCardRequestBody) {
  if (input.memberId && !(await memberExists(input.memberId))) {
    throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  }
  if (await findPendingByEmail(input.email)) {
    throw new AppError("CARD_REQUEST_ALREADY_PENDING", "This email already has a pending card request");
  }
  const id = await insertCardRequest(input);
  return getCardRequest(id);
}

export async function reviewCardRequest(id: string, input: ReviewCardRequestBody, reviewerId: string) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const request = await findCardRequestById(id, tx, { lock: true });
    if (!request) throw notFound();
    if (request.status !== "pending") {
      throw new AppError("CARD_REQUEST_ALREADY_REVIEWED", "This card request has already been reviewed");
    }
    await markReviewed(id, { ...input, reviewedBy: reviewerId }, tx);
    if (input.status === "approved" && request.member_id) {
      await activateMemberCard(request.member_id, request.card_type, tx);
    }
  });
  return getCardRequest(id);
}
