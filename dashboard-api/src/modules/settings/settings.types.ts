import type { Locale } from "@/config/constants";

export interface SettingsRow {
  organization_name: string;
  support_email: string;
  default_locale: Locale;
  session_timeout_minutes: number;
}

export interface Settings {
  organizationName: string;
  supportEmail: string;
  defaultLocale: Locale;
  sessionTimeoutMinutes: number;
}
