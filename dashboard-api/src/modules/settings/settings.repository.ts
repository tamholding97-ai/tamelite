import { queryOne } from "@/lib/db";
import type { SettingsRow } from "./settings.types";

const COLUMNS = "organization_name, support_email, default_locale, session_timeout_minutes";

export function findSettings() {
  return queryOne<SettingsRow>(`SELECT ${COLUMNS} FROM settings WHERE id = 1`);
}

export function upsertSettings(values: SettingsRow, updatedBy: string) {
  return queryOne<SettingsRow>(
    `INSERT INTO settings (id, organization_name, support_email, default_locale, session_timeout_minutes, updated_by)
     VALUES (1, $1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
       organization_name = EXCLUDED.organization_name,
       support_email = EXCLUDED.support_email,
       default_locale = EXCLUDED.default_locale,
       session_timeout_minutes = EXCLUDED.session_timeout_minutes,
       updated_by = EXCLUDED.updated_by
     RETURNING ${COLUMNS}`,
    [values.organization_name, values.support_email, values.default_locale, values.session_timeout_minutes, updatedBy],
  );
}
