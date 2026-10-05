import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { optionalQuery, queryWithDefault } from "@/utils/validation";

export const LOCATION_SORTS = ["name", "branches", "createdAt", "updatedAt"] as const;

export const listLocationsQuery = z.object({
  status: queryWithDefault(z.enum(["active", "inactive"]), "active"),
  /** English or Arabic name */
  search: optionalQuery(z.string().trim().max(120)),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
  sortBy: queryWithDefault(z.enum(LOCATION_SORTS), "name"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "asc"),
});

const name = z.string().trim().min(1, "Name is required").max(120);

export const createLocationBody = z.object({
  nameEn: name,
  nameAr: name,
  isActive: z.boolean().default(true),
});

export const updateLocationBody = createLocationBody
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type ListLocationsQuery = z.infer<typeof listLocationsQuery>;
export type CreateLocationBody = z.infer<typeof createLocationBody>;
export type UpdateLocationBody = z.infer<typeof updateLocationBody>;
