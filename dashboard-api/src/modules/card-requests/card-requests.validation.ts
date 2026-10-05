import { z } from "zod";
import { CARD_REQUEST_STATUSES, LIST_LIMIT_MAX } from "@/config/constants";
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
  // Optional: empty or left out = no phone number
  phone: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), phone.nullable().default(null)),
  cardType: cardTypeKey,
  // Not needed for free card types (no period); required for paid ones (checked in the service)
  membershipPeriod: z.string().trim().min(1, "Choose a membership period").max(40).optional(),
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
