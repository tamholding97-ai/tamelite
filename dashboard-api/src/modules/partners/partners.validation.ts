import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { optionalQuery, queryWithDefault } from "@/utils/validation";

const name = z.string().trim().min(1, "Name is required").max(120);
const phone = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().trim().max(20).regex(/^\+?[\d\s()-]{5,}$/, "Invalid phone number").nullable(),
);

const contactEmail = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().trim().toLowerCase().max(254).email("Invalid email address").nullable(),
);

export const listPartnersQuery = z.object({
  status: queryWithDefault(z.enum(["active", "inactive"]), "active"),
  search: optionalQuery(z.string().trim().max(120)),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
});

export const createPartnerBody = z.object({
  nameEn: name,
  nameAr: name,
  phone: phone.default(null),
  email: contactEmail.default(null),
  isActive: z.boolean().default(true),
});

export const updatePartnerBody = z
  .object({ nameEn: name, nameAr: name, phone, email: contactEmail, isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type ListPartnersQuery = z.infer<typeof listPartnersQuery>;
export type CreatePartnerBody = z.infer<typeof createPartnerBody>;
export type UpdatePartnerBody = z.infer<typeof updatePartnerBody>;
