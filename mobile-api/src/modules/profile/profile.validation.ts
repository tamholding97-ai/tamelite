import { z } from "zod";
import { personName, phone } from "@/utils/validation";

// The member edits their name and / or mobile number (Google sign-ups add their number here).
// Email changes aren't allowed here: the email is the sign-in and would need verifying.
export const updateProfileBody = z
  .object({ name: personName.optional(), phone: phone.optional() })
  .refine((v) => v.name !== undefined || v.phone !== undefined, "Send name and/or phone");

export type UpdateProfileBody = z.infer<typeof updateProfileBody>;

// Delete (close) the account: an explicit confirmation, the password when the account has one,
// and an optional reason
export const closeAccountBody = z.object({
  confirm: z.literal(true, { errorMap: () => ({ message: "Send confirm: true to delete the account" }) }),
  password: z.string().min(1).max(200).optional(),
  reason: z.string().trim().max(500).optional(),
});

export type CloseAccountBody = z.infer<typeof closeAccountBody>;
