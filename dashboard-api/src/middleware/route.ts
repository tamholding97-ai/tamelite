import type { NextRequest } from "next/server";
import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import type { Locale } from "@/config/constants";
import { AppError, Errors } from "@/lib/errors";
import { getLocale } from "@/lib/locale";
import { fail } from "@/lib/response";
import type { AuthUser } from "@/modules/auth/auth.types";
import { authenticate, requirePermission } from "./auth.middleware";

type Params = Record<string, string>;
type NextContext<P extends Params> = { params: Promise<P> };

export interface PublicContext<P extends Params = Params> {
  req: NextRequest;
  params: P;
  locale: Locale;
}

export interface Context<P extends Params = Params> extends PublicContext<P> {
  user: AuthUser;
}

/** Turns anything thrown by a handler into the standard error envelope. Internals never reach the client. */
function toErrorResponse(error: unknown, req: NextRequest) {
  if (error instanceof AppError) return fail(error.code, error.message, error.status);
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    return fail("VALIDATION_ERROR", `${where}${issue?.message ?? "Invalid input"}`);
  }
  console.error(`[api] ${req.method} ${req.nextUrl.pathname}`, error);
  return fail("INTERNAL_SERVER_ERROR", "Internal server error", 500);
}

/** A route that needs no sign-in (login, health). */
export function publicRoute<P extends Params = Params>(fn: (ctx: PublicContext<P>) => Promise<Response>) {
  return async (req: NextRequest, context: NextContext<P>) => {
    try {
      return await fn({ req, params: (await context?.params) ?? ({} as P), locale: getLocale(req) });
    } catch (error) {
      return toErrorResponse(error, req);
    }
  };
}

/**
 * A signed-in route. `permission` is checked before the handler runs;
 * handlers that need different permissions per field call requirePermission themselves.
 */
export function route<P extends Params = Params>(
  fn: (ctx: Context<P>) => Promise<Response>,
  { permission }: { permission?: string | string[] } = {},
) {
  return async (req: NextRequest, context: NextContext<P>) => {
    try {
      const user = await authenticate(req);
      if (permission) requirePermission(user, permission);
      return await fn({ req, params: (await context?.params) ?? ({} as P), locale: getLocale(req), user });
    } catch (error) {
      return toErrorResponse(error, req);
    }
  };
}

type FieldCodes = Record<string, string>;

function parseWith<T>(schema: ZodType<T, ZodTypeDef, unknown>, input: unknown, fieldCodes?: FieldCodes): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  // Some fields have their own error code (e.g. email -> INVALID_EMAIL) so the client can point at the field
  const field = String(parsed.error.issues[0]?.path[0] ?? "");
  const code = fieldCodes?.[field];
  if (code) throw new AppError(code, parsed.error.issues[0].message);
  throw parsed.error;
}

/** Reads and validates a JSON body. Malformed JSON is INVALID_REQUEST; bad fields are VALIDATION_ERROR. */
export async function parseBody<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>, fieldCodes?: FieldCodes) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw Errors.invalidRequest("Request body must be valid JSON");
  }
  return parseWith(schema, body, fieldCodes);
}

/** Validates the query string (as a plain object of strings). */
export function parseQuery<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>) {
  return parseWith(schema, Object.fromEntries(req.nextUrl.searchParams));
}
