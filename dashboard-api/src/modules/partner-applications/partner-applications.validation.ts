import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { optionalQuery, queryWithDefault } from "@/utils/validation";

export const listApplicationsQuery = z.object({
  status: queryWithDefault(z.enum(["pending", "approved", "rejected"]), "pending"),
  // Business, contact person, email or phone
  search: optionalQuery(z.string().trim().max(120)),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
});

// Approve: a new partner is made from the application (inactive, to finish in Partners), unless it
// already exists: then pick it (`partnerId`) and nothing new is made
export const approveBody = z.object({
  partnerId: z.string().uuid().optional(),
  note: z.string().trim().max(500).default(""),
});

export const rejectBody = z.object({ note: z.string().trim().max(500).default("") });

export type ListApplicationsQuery = z.infer<typeof listApplicationsQuery>;
export type ApproveBody = z.infer<typeof approveBody>;
export type RejectBody = z.infer<typeof rejectBody>;
