import { z } from "zod";
import { email } from "@/utils/validation";

export const updateSettingsBody = z.object({
  organizationName: z.string().trim().min(2, "Organization name is required").max(120),
  supportEmail: email,
  defaultLocale: z.enum(["en", "ar"]),
  sessionTimeoutMinutes: z.coerce.number().int().min(15).max(1440),
});

export type UpdateSettingsBody = z.infer<typeof updateSettingsBody>;
