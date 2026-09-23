import { findSettings, upsertSettings } from "./settings.repository";
import type { Settings, SettingsRow } from "./settings.types";
import type { UpdateSettingsBody } from "./settings.validation";

// Used until the settings row is seeded or saved for the first time
const DEFAULTS: SettingsRow = {
  organization_name: "Temelite",
  support_email: "support@temelite.com",
  default_locale: "en",
  session_timeout_minutes: 480,
};

const present = (row: SettingsRow): Settings => ({
  organizationName: row.organization_name,
  supportEmail: row.support_email,
  defaultLocale: row.default_locale,
  sessionTimeoutMinutes: row.session_timeout_minutes,
});

export async function getSettings() {
  return present((await findSettings()) ?? DEFAULTS);
}

export async function updateSettings(input: UpdateSettingsBody, userId: string) {
  const row = await upsertSettings(
    {
      organization_name: input.organizationName,
      support_email: input.supportEmail,
      default_locale: input.defaultLocale,
      session_timeout_minutes: input.sessionTimeoutMinutes,
    },
    userId,
  );
  return present(row!);
}
