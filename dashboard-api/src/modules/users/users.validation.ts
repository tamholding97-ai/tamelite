import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { email, optionalQuery, queryWithDefault } from "@/utils/validation";

export const listUsersQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 10),
  search: optionalQuery(z.string().trim().max(100)),
  roleId: optionalQuery(z.string()),
  status: optionalQuery(z.enum(["active", "invited", "suspended"])),
});

export const createUserBody = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  email,
  roleId: z.string().min(1, "Role is required"),
});

// Admins can be suspended or reactivated; "invited" is only set by the system.
export const updateUserBody = z
  .object({
    status: z.enum(["active", "suspended"]).optional(),
    roleId: z.string().min(1).optional(),
  })
  .refine((v) => v.status !== undefined || v.roleId !== undefined, "Nothing to update");

export type ListUsersQuery = z.infer<typeof listUsersQuery>;
export type CreateUserBody = z.infer<typeof createUserBody>;
export type UpdateUserBody = z.infer<typeof updateUserBody>;
