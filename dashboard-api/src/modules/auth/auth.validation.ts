import { z } from "zod";
import { email, strongPassword } from "@/utils/validation";

export const loginBody = z.object({
  email,
  password: z.string().min(1, "Password is required").max(200),
});

export type LoginBody = z.infer<typeof loginBody>;

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(200),
  newPassword: strongPassword,
});

export const forgotPasswordBody = z.object({ email });

export const resetPasswordBody = z.object({
  /** From the link in the email */
  token: z.string().trim().min(20, "Invalid link").max(200),
  newPassword: strongPassword,
});

export type ChangePasswordBody = z.infer<typeof changePasswordBody>;
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBody>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBody>;
