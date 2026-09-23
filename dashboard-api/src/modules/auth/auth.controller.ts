import type { NextRequest } from "next/server";
import { parseBody, publicRoute, route } from "@/middleware/route";
import { ok } from "@/lib/response";
import { login as loginUser, me as currentUser } from "./auth.service";
import { loginBody } from "./auth.validation";

function clientIp(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

// POST /api/v1/auth/login  { email, password }
export const login = publicRoute(async ({ req }) => {
  const body = await parseBody(req, loginBody);
  return ok(await loginUser(body, clientIp(req)));
});

// GET /api/v1/auth/me  -> the signed-in admin, their role and permission keys
export const me = route(async ({ user, locale }) => ok(currentUser(user, locale)));
