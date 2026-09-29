import { z } from "zod";

const name = z.string().trim().min(1, "Name is required").max(120);
const address = z.string().trim().max(300);
const phone = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().trim().max(20).regex(/^\+?[\d\s()-]{5,}$/, "Invalid phone number").nullable(),
);
const contactEmail = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().trim().toLowerCase().max(254).email("Invalid email address").nullable(),
);
// The pin, rounded to 6 decimals (about 10 cm)
const coordinate = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().min(min).max(max).transform((n) => Math.round(n * 1e6) / 1e6).nullable());

const fields = {
  nameEn: name,
  nameAr: name,
  addressEn: address,
  addressAr: address,
  latitude: coordinate(-90, 90),
  longitude: coordinate(-180, 180),
  phone,
  email: contactEmail,
  isActive: z.boolean(),
};

const bothOrNeither = (v: { latitude?: number | null; longitude?: number | null }) => (v.latitude == null) === (v.longitude == null);
const PIN_MESSAGE = { message: "Set the pin (latitude and longitude together)", path: ["latitude"] };

export const createBranchBody = z
  .object({
    ...fields,
    addressEn: address.default(""),
    addressAr: address.default(""),
    phone: phone.default(null),
    email: contactEmail.default(null),
    isActive: z.boolean().default(true),
  })
  .refine(bothOrNeither, PIN_MESSAGE);

export const updateBranchBody = z
  .object(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")
  .refine((v) => (v.latitude === undefined) === (v.longitude === undefined), PIN_MESSAGE);

// A Google Maps link to read the pin from (e.g. a shortened maps.app.goo.gl link sent on WhatsApp)
export const resolveMapLinkBody = z.object({ url: z.string().trim().url().max(2000) });

export type CreateBranchBody = z.infer<typeof createBranchBody>;
export type UpdateBranchBody = z.infer<typeof updateBranchBody>;
