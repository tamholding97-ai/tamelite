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
const text = optionalQuery(z.string().trim().max(120));

export const PARTNER_SORTS = ["name", "category", "branches", "offers", "createdAt"] as const;

export const listPartnersQuery = z.object({
  status: queryWithDefault(z.enum(["active", "inactive"]), "active"),
  // Filters (each optional): name (English or Arabic), category (with everything under it),
  // a branch's name or address, phone, email
  name: text,
  categoryId: optionalQuery(z.string().uuid()),
  branch: text,
  phone: optionalQuery(z.string().trim().max(30)),
  email: text,
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
  sortBy: queryWithDefault(z.enum(PARTNER_SORTS), "name"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "asc"),
});

// The "Description" on its place page in the app
const description = z.string().trim().max(2000);

export const createPartnerBody = z.object({
  nameEn: name,
  nameAr: name,
  // Its main category (e.g. Food & Beverages); its branches start in it
  categoryId: z.string().uuid("Choose a category"),
  phone: phone.default(null),
  email: contactEmail.default(null),
  descriptionEn: description.default(""),
  descriptionAr: description.default(""),
  // New partners start inactive: they need a branch before they can be made active
  isActive: z.boolean().default(false),
});

export const updatePartnerBody = z
  .object({
    nameEn: name,
    nameAr: name,
    categoryId: z.string().uuid("Choose a category"),
    phone,
    email: contactEmail,
    descriptionEn: description,
    descriptionAr: description,
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type ListPartnersQuery = z.infer<typeof listPartnersQuery>;
export type CreatePartnerBody = z.infer<typeof createPartnerBody>;
export type UpdatePartnerBody = z.infer<typeof updatePartnerBody>;
