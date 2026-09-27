export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

// The role that always has every permission and can't be locked out.
export const SUPER_ADMIN_ROLE = "super_admin";

export const USER_STATUSES = ["active", "invited", "suspended"] as const;
export const CARD_REQUEST_STATUSES = ["pending", "approved", "rejected", "deleted"] as const;
export const MEMBER_STATUSES = ["waiting", "active", "suspended", "expired", "deactivated", "deleted"] as const;
// Membership periods are data (the periods table, Administration -> Periods): a period's key, e.g.
// "1_month". Free cards get "none": no period, never expire.
export const NO_PERIOD = "none";
export type MembershipPeriod = string;
export const MEMBER_SOURCES = ["mobile_app", "admin_request"] as const;

export const PAGE_SIZE_MAX = 100;
export const LIST_LIMIT_MAX = 100;
