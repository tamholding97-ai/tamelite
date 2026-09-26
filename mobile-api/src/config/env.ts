import { z } from "zod";

// `KEY=` in a .env file means "use the default"
const blankToUndefined = (v: unknown) => (v === "" ? undefined : v);
const onOff = (fallback: "on" | "off") =>
  z.preprocess(
    blankToUndefined,
    z
      .enum(["on", "off"])
      .default(fallback)
      .transform((v) => v === "on"),
  );

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_SSL: z.preprocess(
    blankToUndefined,
    z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
  ),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_MINUTES: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(24 * 60).default(15)),
  REFRESH_TOKEN_DAYS: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(365).default(30)),
  // Google sign-in
  GOOGLE_CLIENT_IDS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  GOOGLE_JWKS_URL: z.preprocess(blankToUndefined, z.string().url().default("https://www.googleapis.com/oauth2/v3/certs")),
  // Outgoing email
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(65535).default(587)),
  SMTP_SECURE: z.preprocess(
    blankToUndefined,
    z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
  ),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().trim().default("TAM Elite <no-reply@tamelite.local>"),
  // One-time codes by SMS: "webhook" posts { to, message } to SMS_WEBHOOK_URL; "log" (development
  // only) writes them to the server log. Empty = log in development, SMS unavailable in production.
  SMS_PROVIDER: z.preprocess(blankToUndefined, z.enum(["webhook", "log"]).optional()),
  SMS_WEBHOOK_URL: z.preprocess(blankToUndefined, z.string().url().optional()),
  SMS_WEBHOOK_TOKEN: z.preprocess(blankToUndefined, z.string().optional()),
  // App versions per platform: below MIN the API answers APP_UPDATE_REQUIRED; below LATEST the
  // app is told an update is available (GET /api/v1/app/version). Empty = no check.
  MIN_APP_VERSION_ANDROID: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  MIN_APP_VERSION_IOS: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  LATEST_APP_VERSION_ANDROID: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  LATEST_APP_VERSION_IOS: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)*$/).optional()),
  STORE_URL_ANDROID: z.preprocess(blankToUndefined, z.string().url().optional()),
  STORE_URL_IOS: z.preprocess(blankToUndefined, z.string().url().optional()),
  // Swagger UI / OpenAPI spec
  API_DOCS: onOff(process.env.NODE_ENV === "production" ? "off" : "on"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

// Parsed lazily so `next build` works without secrets; the first request fails loudly if they're missing.
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  cached = parsed.data;
  return cached;
}
