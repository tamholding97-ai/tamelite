import { z } from "zod";
import { MEMBER_SOURCES, MEMBER_STATUSES, PAGE_SIZE_MAX } from "@/config/constants";
import { email, isoDate, optionalQuery, personName, phone, queryWithDefault } from "@/utils/validation";
import { MEMBER_SEGMENTS } from "./member-segments";

const text = optionalQuery(z.string().trim().max(100));

export const MEMBER_SORTS = [
  "name",
  "cardNumber",
  "cardType",
  "membershipStart",
  "membershipEnd",
  "status",
  "source",
  "lastActive",
  "timeOnApp",
  "saved",
  "createdAt",
] as const;

export const listMembersQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 10),
  // One filter per field
  name: text,
  email: text,
  phone: text,
  cardNumber: text,
  cardType: optionalQuery(z.string().trim().max(40)),
  status: optionalQuery(z.enum(MEMBER_STATUSES)),
  source: optionalQuery(z.enum(MEMBER_SOURCES)),
  // A group to act on (inactive, membership ending, never redeemed, top savers): member-segments
  segment: optionalQuery(z.enum(MEMBER_SEGMENTS)),
  dateFrom: optionalQuery(isoDate), // joined on or after
  dateTo: optionalQuery(isoDate), // joined on or before
  // Name, email or phone in one box (older clients)
  search: text,
  sortBy: queryWithDefault(z.enum(MEMBER_SORTS), "createdAt"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "asc"),
});

// Super admin edits a member's details. Phone and card type can be cleared (app sign-ups may have
// neither). Status changes go through PATCH (suspend / reactivate / deactivate).
const blankToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

// Members who signed up in the app with a mobile number may have no email: at least one of the
// two (EMAIL_OR_PHONE_REQUIRED, checked in the service)
export const updateMemberBody = z.object({
  name: personName,
  email: z.preprocess(blankToNull, email.nullable()),
  phone: z.preprocess(blankToNull, phone.nullable()),
  cardType: z.preprocess(blankToNull, z.string().trim().toLowerCase().max(40).nullable()),
});

// Super admin renews: a new period starts the day after the current end date (or today if it ended)
export const renewMemberBody = z.object({
  period: z.string().trim().min(1, "Choose a membership period").max(40),
});

// Activating a member who has no membership yet (e.g. signed up in the app before a card type was
// chosen, "waiting") also needs the card type and, for a paid card, one of its periods.
export const changeMemberStatusBody = z.object({
  status: z.enum(["active", "suspended", "deactivated"]),
  cardType: z.preprocess(blankToNull, z.string().trim().toLowerCase().max(40).nullable()).optional(),
  period: z.preprocess(blankToNull, z.string().trim().max(40).nullable()).optional(),
});

export type ListMembersQuery = z.infer<typeof listMembersQuery>;
export type UpdateMemberBody = z.infer<typeof updateMemberBody>;
export type ChangeMemberStatusBody = z.infer<typeof changeMemberStatusBody>;
export type RenewMemberBody = z.infer<typeof renewMemberBody>;
