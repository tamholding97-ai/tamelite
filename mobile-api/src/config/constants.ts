export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

export const MEMBER_STATUSES = ["waiting", "active", "suspended", "expired", "deactivated"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
