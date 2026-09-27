export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

export const MEMBER_STATUSES = ["waiting", "active", "suspended", "expired", "deactivated", "deleted"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

// The periods a member can choose for paid cards. Free cards get "none": no period, never expire.
// A period's key from the periods table (managed in the dashboard), e.g. "1_year"; "none" for free cards
export type MembershipPeriod = string;
