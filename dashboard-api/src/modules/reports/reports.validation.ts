import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { isoDate, optionalQuery, queryWithDefault } from "@/utils/validation";

// The period of every report: dateFrom / dateTo (YYYY-MM-DD, both days included). Without them: the
// last 30 days.
const period = {
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
};

export const memberUsageQuery = z.object({
  ...period,
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
  // Name, email or mobile number
  search: optionalQuery(z.string().trim().max(100)),
  sortBy: queryWithDefault(z.enum(["opens", "categories", "lastOpened", "name"]), "opens"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "desc"),
});

export const periodQuery = z.object(period);

export const categoryMembersQuery = z.object({
  ...period,
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
});

export type MemberUsageQuery = z.infer<typeof memberUsageQuery>;
export type PeriodQuery = z.infer<typeof periodQuery>;
export type CategoryMembersQuery = z.infer<typeof categoryMembersQuery>;
