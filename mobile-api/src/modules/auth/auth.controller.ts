import type { ClientInfo } from "@/lib/client-info";
import { created, ok } from "@/lib/response";
import { parseBody, publicRoute, route } from "@/middleware/route";
import { changePassword, forgotPassword, googleSignIn, login, logout, refresh, register, resetPassword } from "./auth.service";
import {
  changePasswordBody,
  forgotPasswordBody,
  googleBody,
  loginBody,
  refreshBody,
  registerBody,
  resetPasswordBody,
} from "./auth.validation";

// Field -> its own error code, so the app can highlight the field
const EMAIL_CODE = { email: "INVALID_EMAIL" };
const REGISTER_CODES = { email: "INVALID_EMAIL", password: "WEAK_PASSWORD" };
const NEW_PASSWORD_CODES = { email: "INVALID_EMAIL", newPassword: "WEAK_PASSWORD" };

/** The request details a sign-in records, plus the device fields from the body. */
const signInRequest = (
  ctx: { ip: string; userAgent: string | null; client: ClientInfo },
  body: { deviceName?: string; deviceModel?: string; osVersion?: string },
) => ({ ip: ctx.ip, userAgent: ctx.userAgent, client: ctx.client, deviceName: body.deviceName, deviceModel: body.deviceModel, osVersion: body.osVersion });

// POST /api/v1/auth/register  { name, email, phone, password, deviceName?, deviceModel?, osVersion? }  -> 201 tokens + profile
export const registerRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, registerBody, REGISTER_CODES);
  return created(await register(body, signInRequest(ctx, body), ctx.locale));
});

// POST /api/v1/auth/login  { email, password, deviceName?, deviceModel?, osVersion? }  -> tokens + profile
export const loginRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, loginBody, EMAIL_CODE);
  return ok(await login(body, signInRequest(ctx, body), ctx.locale));
});

// POST /api/v1/auth/google  { idToken, deviceName?, deviceModel?, osVersion? }  -> tokens + profile + isNewMember
export const googleRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, googleBody);
  return ok(await googleSignIn(body, signInRequest(ctx, body), ctx.locale));
});

// POST /api/v1/auth/refresh  { refreshToken }  -> new tokens (the old refresh token stops working)
export const refreshRoute = publicRoute(async ({ req }) => ok(await refresh((await parseBody(req, refreshBody)).refreshToken)));

// POST /api/v1/auth/logout  { refreshToken }
export const logoutRoute = publicRoute(async ({ req, client }) => ok(await logout((await parseBody(req, refreshBody)).refreshToken, client)));

// POST /api/v1/auth/forgot-password  { email }  -> always { sent: true }
export const forgotPasswordRoute = publicRoute(async ({ req, ip }) =>
  ok(await forgotPassword((await parseBody(req, forgotPasswordBody, EMAIL_CODE)).email, ip)),
);

// POST /api/v1/auth/reset-password  { email, code, newPassword }
export const resetPasswordRoute = publicRoute(async ({ req, ip }) =>
  ok(await resetPassword(await parseBody(req, resetPasswordBody, NEW_PASSWORD_CODES), ip)),
);

// POST /api/v1/auth/change-password  (signed in)  { currentPassword, newPassword }
export const changePasswordRoute = route(async ({ req, member, client }) =>
  ok(await changePassword(member, await parseBody(req, changePasswordBody, NEW_PASSWORD_CODES), client)),
);
