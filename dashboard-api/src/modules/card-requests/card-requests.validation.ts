import { z } from "zod";
import { CARD_REQUEST_STATUSES, CARD_TYPES, LIST_LIMIT_MAX } from "@/config/constants";
import { email, optionalQuery, queryWithDefault } from "@/utils/validation";

export const listCardRequestsQuery = z.object({
  status: optionalQuery(z.enum(CARD_REQUEST_STATUSES)),
  cardType: optionalQuery(z.enum(CARD_TYPES)),
  limit: queryWithDefault(z.coerce.number().int().min(1).max(LIST_LIMIT_MAX), 20),
  offset: queryWithDefault(z.coerce.number().int().min(0), 0),
});

export const createCardRequestBody = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  email,
  phone: z.string().trim().max(30).regex(/^[+\d\s()-]*$/, "Invalid phone number").optional(),
  cardType: z.enum(CARD_TYPES),
  memberId: z.string().uuid().optional(),
  note: z.string().trim().max(1000).optional(),
});

// Reviewing: a pending request becomes approved or rejected (once).
export const reviewCardRequestBody = z.object({
  status: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(1000).optional(),
});

export type ListCardRequestsQuery = z.infer<typeof listCardRequestsQuery>;
export type CreateCardRequestBody = z.infer<typeof createCardRequestBody>;
export type ReviewCardRequestBody = z.infer<typeof reviewCardRequestBody>;
