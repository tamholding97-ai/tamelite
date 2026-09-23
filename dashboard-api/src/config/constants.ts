export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

// The role that always has every permission and can't be locked out.
export const SUPER_ADMIN_ROLE = "super_admin";

export const USER_STATUSES = ["active", "invited", "suspended"] as const;
export const CARD_TYPES = ["basic", "premium", "vip"] as const;
export const CARD_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;

export const PAGE_SIZE_MAX = 50;
export const LIST_LIMIT_MAX = 100;
