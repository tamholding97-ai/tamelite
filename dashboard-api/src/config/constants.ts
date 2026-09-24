export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

// The role that always has every permission and can't be locked out.
export const SUPER_ADMIN_ROLE = "super_admin";

export const USER_STATUSES = ["active", "invited", "suspended"] as const;
export const CARD_REQUEST_STATUSES = ["pending", "approved", "rejected", "deleted"] as const;
export const MEMBER_STATUSES = ["waiting", "active", "suspended", "expired", "deactivated"] as const;
export const MEMBERSHIP_PERIODS = ["1_month", "3_months", "1_year", "lifetime"] as const;
export type MembershipPeriod = (typeof MEMBERSHIP_PERIODS)[number];
export const MEMBER_SOURCES = ["mobile_app", "admin_request"] as const;

export const PAGE_SIZE_MAX = 100;
export const LIST_LIMIT_MAX = 100;
