import { parseBody, route } from "@/middleware/route";
import { ok } from "@/lib/response";
import { getSettings, updateSettings } from "./settings.service";
import { updateSettingsBody } from "./settings.validation";

// GET /api/v1/settings
export const get = route(async () => ok(await getSettings()), { permission: "settings.view" });

// PUT /api/v1/settings  { organizationName, supportEmail, defaultLocale, sessionTimeoutMinutes }
export const update = route(
  async ({ req, user }) => ok(await updateSettings(await parseBody(req, updateSettingsBody), user.id)),
  { permission: "settings.manage" },
);
