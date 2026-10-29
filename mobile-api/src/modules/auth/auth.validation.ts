import { z } from "zod";
import { deviceName, email, password, personName, phone } from "@/utils/validation";

// Members are identified by an email OR a mobile number: send exactly one of the two
// (EMAIL_OR_PHONE_REQUIRED otherwise; checked in the service so the error has its own code).
const contact = { email: email.optional(), phone: phone.optional() };
const otpCode = z.string().trim().regex(/^\d{6}$/, "The code has 6 digits");

// Optional: the Android app's SMS Retriever hash (11 characters). When sent, it's added at the end of
// the SMS so Android passes the code straight to the app (no typing, no SMS permission). Ignored
// for codes sent by email.
const appSignature = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9+/]{11}$/, "The app signature is 11 letters, numbers, + or /")
  .optional();

// A card type (GET /card-types) and the period for paid ones (free cards have no period). Optional at
// sign-up: without it the member starts on the Free card and can choose a membership afterwards
// (POST /profile/membership).
export const cardChoice = {
  cardType: z.string().trim().toLowerCase().min(1, "Choose a card type").max(40),
  membershipPeriod: z.string().trim().min(1).max(40).optional(),
};

// Sign-up, step 1: sends a code to the email or number. The account exists after step 2.
export const registerBody = z.object({
  name: personName,
  ...contact,
  password,
  ...cardChoice,
  cardType: cardChoice.cardType.optional(),
  appSignature,
});

// Sign-up, step 2 / sign-in with a code
export const verifyCodeBody = z.object({ ...contact, code: otpCode, deviceName });

export const loginBody = z.object({
  ...contact,
  password: z.string().min(1, "Password is required").max(200),
  deviceName,
});

// Sign-in with a code, step 1 (also: forgot password)
export const contactBody = z.object({ ...contact, appSignature });

export const googleBody = z.object({
  /** The ID token from Google Sign-In on the phone */
  idToken: z.string().min(20, "idToken is required").max(5000),
  deviceName,
  // Optional for a new member (Free card without it); ignored for existing ones
  cardType: cardChoice.cardType.optional(),
  membershipPeriod: cardChoice.membershipPeriod,
});

export const appleBody = z.object({
  /** The identity token (JWT) from Sign in with Apple on the iPhone */
  identityToken: z.string().min(20, "identityToken is required").max(5000),
  /** The one-time authorization code: exchanged for Apple's refresh token, revoked if the account is deleted */
  authorizationCode: z.string().min(1, "authorizationCode is required").max(1000),
  /** Only on the member's first Apple sign-in (Apple sends the name once) */
  fullName: z.string().trim().max(100).optional(),
  deviceName,
  // Optional for a new member (Free card without it); ignored for existing ones
  cardType: cardChoice.cardType.optional(),
  membershipPeriod: cardChoice.membershipPeriod,
});

export const refreshBody = z.object({ refreshToken: z.string().min(20, "refreshToken is required").max(200) });

export const resetPasswordBody = z.object({ ...contact, code: otpCode, newPassword: password });

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(200),
  newPassword: password,
});

// Profile: a new mobile number or email (exactly one), then the code sent to it
export const contactChangeBody = z.object({ ...contact, appSignature });
export const contactChangeVerifyBody = z.object({ ...contact, code: otpCode });

export type ContactInput = z.infer<typeof contactBody>;
export type ContactChangeVerifyBody = z.infer<typeof contactChangeVerifyBody>;
export type RegisterBody = z.infer<typeof registerBody>;
export type VerifyCodeBody = z.infer<typeof verifyCodeBody>;
export type LoginBody = z.infer<typeof loginBody>;
export type GoogleBody = z.infer<typeof googleBody>;
export type AppleBody = z.infer<typeof appleBody>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBody>;
export type ChangePasswordBody = z.infer<typeof changePasswordBody>;
