import { z } from "zod";

const name = z.string().trim().min(1, "Name is required").max(120);
const address = z.string().trim().max(300);
// Up to 5 numbers, in order (the first is the main one); empty ones and repeats are dropped
const phones = z
  .array(z.string().trim().max(20))
  .max(5, "Up to 5 phone numbers")
  .transform((list) => [...new Set(list.filter(Boolean))])
  .refine((list) => list.every((p) => /^\+?[\d\s()-]{5,}$/.test(p)), "Invalid phone number");

// Opening hours (required): 7 days (1 = Monday ... 7 = Sunday), each with its time ranges; none =
// closed that day. "HH:MM" (24:00 allowed as a closing time); a range that closes before it opens
// runs past midnight. Branches from before they were required may still have none (null).
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const slot = z
  .object({ opens: z.string().regex(TIME, "Use HH:MM"), closes: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, "Use HH:MM") })
  .refine((s) => s.opens !== s.closes, "Opening and closing time are the same");
const openingHours = z
  .array(z.object({ day: z.number().int().min(1).max(7), slots: z.array(slot).max(4, "Up to 4 time ranges a day") }))
  .length(7, "Give all 7 days")
  .refine((days) => new Set(days.map((d) => d.day)).size === 7, "Each day once")
  .transform((days) => [...days].sort((a, b) => a.day - b.day).map((d) => ({ day: d.day, slots: [...d.slots].sort((a, b) => a.opens.localeCompare(b.opens)) })));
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
  phones,
  email: contactEmail,
  openingHours,
  // The partner's category (default) or a sub-category of it
  categoryId: z.string().uuid(),
  isActive: z.boolean(),
  // The popular location it's in (a mall, an area...): optional; empty / null = none
  locationId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable()),
};

const bothOrNeither = (v: { latitude?: number | null; longitude?: number | null }) => (v.latitude == null) === (v.longitude == null);
const PIN_MESSAGE = { message: "Set the pin (latitude and longitude together)", path: ["latitude"] };

export const createBranchBody = z
  .object({
    ...fields,
    addressEn: address.default(""),
    addressAr: address.default(""),
    phones: phones.default([]),
    email: contactEmail.default(null),
    openingHours: z.any().refine((v) => v !== undefined && v !== null, "Set the opening hours").pipe(openingHours),
    categoryId: z.string().uuid().optional(),
    isActive: z.boolean().default(true),
    locationId: fields.locationId.default(null),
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
