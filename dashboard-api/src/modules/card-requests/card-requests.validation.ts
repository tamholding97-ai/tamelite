import { z } from "zod";
import { CARD_REQUEST_STATUSES, LIST_LIMIT_MAX, MEMBERSHIP_PERIODS } from "@/config/constants";
import { email, isoDate, optionalQuery, personName, phone, queryWithDefault } from "@/utils/validation";

const cardTypeKey = z.string().trim().toLowerCase().min(1, "Card type is required").max(40);

export const CARD_REQUEST_SORTS = ["name", "cardType", "requestedAt", "status"] as const;

export const listCardRequestsQuery = z.object({
  status: optionalQuery(z.enum(CARD_REQUEST_STATUSES)),
  cardType: optionalQuery(cardTypeKey),
  // One filter per field
  name: optionalQuery(z.string().trim().max(100)),
  email: optionalQuery(z.string().trim().max(100)),
  phone: optionalQuery(z.string().trim().max(100)),
  dateFrom: optionalQuery(isoDate), // requested on or after
  dateTo: optionalQuery(isoDate), // requested on or before
  // Name, email or mobile number in one box (older clients)
  search: optionalQuery(z.string().trim().max(100)),
  sortBy: queryWithDefault(z.enum(CARD_REQUEST_SORTS), "requestedAt"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "desc"),
  // Default order: requests still waiting for approval first, then by the sort column
  pendingFirst: queryWithDefault(z.enum(["true", "false"]), "true").transform((v) => v === "true"),
  limit: queryWithDefault(z.coerce.number().int().min(1).max(LIST_LIMIT_MAX), 20),
  offset: queryWithDefault(z.coerce.number().int().min(0), 0),
});

// An admin adds a member/subscriber directly (no payment); a super admin approves it later.
export const createCardRequestBody = z.object({
  name: personName,
  email,
  phone,
  cardType: cardTypeKey,
  // Not needed for free card types (always lifetime); required for paid ones (checked in the service)
  membershipPeriod: z.enum(MEMBERSHIP_PERIODS, { message: "Choose a membership period" }).optional(),
  memberId: z.string().uuid().optional(),
  note: z.string().trim().max(1000).optional(),
});

// Editing a pending request (super admin): the same fields as adding one.
export const updateCardRequestBody = createCardRequestBody.omit({ memberId: true });

// Reviewing: a pending request becomes approved or rejected (once).
export const reviewCardRequestBody = z.object({
  status: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(1000).optional(),
});

export type ListCardRequestsQuery = z.infer<typeof listCardRequestsQuery>;
export type CreateCardRequestBody = z.infer<typeof createCardRequestBody>;
export type ReviewCardRequestBody = z.infer<typeof reviewCardRequestBody>;
export type UpdateCardRequestBody = z.infer<typeof updateCardRequestBody>;
