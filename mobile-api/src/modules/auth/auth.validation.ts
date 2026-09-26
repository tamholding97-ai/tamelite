import { z } from "zod";
import { deviceModel, deviceName, email, osVersion, password, personName, phone } from "@/utils/validation";

// The device details every sign-in records (member_sign_ins)
const device = { deviceName, deviceModel, osVersion };

export const registerBody = z.object({
  name: personName,
  email,
  phone,
  password,
  ...device,
});

export const loginBody = z.object({
  email,
  password: z.string().min(1, "Password is required").max(200),
  ...device,
});

export const googleBody = z.object({
  /** The ID token from Google Sign-In on the phone */
  idToken: z.string().min(20, "idToken is required").max(5000),
  ...device,
});

export const refreshBody = z.object({ refreshToken: z.string().min(20, "refreshToken is required").max(200) });

export const forgotPasswordBody = z.object({ email });

export const resetPasswordBody = z.object({
  email,
  code: z.string().trim().regex(/^\d{6}$/, "The code has 6 digits"),
  newPassword: password,
});

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(200),
  newPassword: password,
});

export type RegisterBody = z.infer<typeof registerBody>;
export type LoginBody = z.infer<typeof loginBody>;
export type GoogleBody = z.infer<typeof googleBody>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBody>;
export type ChangePasswordBody = z.infer<typeof changePasswordBody>;
