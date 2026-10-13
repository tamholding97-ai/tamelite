import { z } from "zod";

// `KEY=` in a .env file means "use the default"
const blankToUndefined = (v: unknown) => (v === "" ? undefined : v);

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_SSL: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_MINUTES: z.coerce.number().int().min(5).max(7 * 24 * 60).default(480),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((v) =>
      v
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  // Outgoing email (new members' temporary passwords). Leave SMTP_HOST empty to skip sending.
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
  MAIL_FROM: z.string().trim().default("TAM Elite <noreply@tamelite.com>"),
  // Membership job (expire ended memberships, renewal reminders), run inside the API process
  MEMBERSHIP_JOBS: z.preprocess(
    blankToUndefined,
    z
      .enum(["on", "off"])
      .default("on")
      .transform((v) => v === "on"),
  ),
  MEMBERSHIP_JOBS_INTERVAL_MINUTES: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(1440).default(60)),
  // Delete what members opened in the app and their app sessions after this many days (0 = keep all)
  ACTIVITY_RETENTION_DAYS: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(3650).default(0)),
  // Push notifications (Firebase Cloud Messaging): the service-account key, as a file path or its JSON
  FIREBASE_SERVICE_ACCOUNT_FILE: z.preprocess(blankToUndefined, z.string().optional()),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.preprocess(blankToUndefined, z.string().optional()),
  FCM_API_BASE: z.preprocess(blankToUndefined, z.string().url().default("https://fcm.googleapis.com")),
  // Optional: the Android notification channel the app creates for TAM Elite notifications (its own
  // sound / importance). Empty = Firebase's default channel.
  FCM_ANDROID_CHANNEL_ID: z.preprocess(blankToUndefined, z.string().trim().max(100).optional()),
  // The dashboard's address, for links in emails (password reset). Defaults to the first CORS origin.
  DASHBOARD_URL: z.preprocess(blankToUndefined, z.string().trim().url().optional()),
  // Optional link to the mobile app, included in welcome emails
  MEMBER_APP_URL: z.string().trim().url().optional().or(z.literal("")),
  // Uploaded files (pictures of categories, offers and partners). "local" = the server's disk, in
  // UPLOADS_DIR (outside the code folder; default: uploads/ at the repo root). MEDIA_BASE_URL is the
  // public address of that folder (nginx serves /media/ in production; this API serves it too).
  STORAGE_DRIVER: z.preprocess(blankToUndefined, z.enum(["local"]).default("local")),
  UPLOADS_DIR: z.preprocess(blankToUndefined, z.string().trim().optional()),
  MEDIA_BASE_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("http://localhost:4000/media")),
  // Members' private card photos (saved by the Mobile API): the SAME folder as its PRIVATE_UPLOADS_DIR,
  // NOT served by nginx. Default: uploads-private/ at the repo root (the Mobile API's default too).
  PRIVATE_UPLOADS_DIR: z.preprocess(blankToUndefined, z.string().trim().optional()),
  // The member's card QR = this address + their code (the same value as the Mobile API's MEMBER_QR_BASE_URL)
  MEMBER_QR_BASE_URL: z.preprocess(blankToUndefined, z.string().trim().url().default("https://tamelite.com/m/")),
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
