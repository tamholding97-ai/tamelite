import { z } from "zod";
import { personName, phone } from "@/utils/validation";

// The member edits their name and / or mobile number (Google sign-ups add their number here).
// Email changes aren't allowed here: the email is the sign-in and would need verifying.
export const updateProfileBody = z
  .object({ name: personName.optional(), phone: phone.optional() })
  .refine((v) => v.name !== undefined || v.phone !== undefined, "Send name and/or phone");

export type UpdateProfileBody = z.infer<typeof updateProfileBody>;
