import { z } from "zod";

// An error the app caught or a crash it recovered from, sent so it lands in api_error_logs.
// Device, platform, app version and language come from the X-* headers.
export const reportErrorBody = z.object({
  level: z.enum(["crash", "error"]).default("error"),
  /** The app's own error code, e.g. "PAYMENT_SHEET_FAILED" */
  code: z.string().trim().min(1).max(100).default("APP_ERROR"),
  message: z.string().trim().min(1, "Message is required").max(2000),
  stack: z.string().max(20000).optional(),
  /** Where it happened, e.g. "ProfileScreen" */
  screen: z.string().trim().max(200).optional(),
  /** Extra facts (small): { orderId: "…", retry: 2 } */
  context: z
    .record(z.union([z.string().max(500), z.number(), z.boolean()]))
    .optional()
    .refine((v) => !v || Object.keys(v).length <= 30, "Too many context fields"),
});

export type ReportErrorBody = z.infer<typeof reportErrorBody>;

// Time spent in the app: one session = app in the foreground until it goes to the background.
// Report while open (e.g. every minute) and when it goes to the background; the same sessionId
// is updated, never counted twice. All times are the server's: the phone's clock is never used
// (a member changing the date or time on their phone changes nothing).
export const reportUsageBody = z.object({
  /** Created by the app when it comes to the foreground (a UUID is fine) */
  sessionId: z.string().trim().min(8).max(100),
  /** Accepted from older app versions but ignored: the server records when the session started */
  startedAt: z.string().max(40).optional(),
  /** Seconds in the foreground so far in this session */
  durationSeconds: z.number().int().min(0).max(86_400),
});

export type ReportUsageBody = z.infer<typeof reportUsageBody>;

// What the member opened: a category, or a screen of the app ("offers", "card", "profile"…). Used to
// put their most-used categories first and for the usage figures in the dashboard.
export const reportActivityBody = z.discriminatedUnion("type", [
  z.object({ type: z.literal("category"), categoryId: z.string().uuid() }),
  z.object({
    type: z.literal("screen"),
    screen: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9_.-]{0,49}$/, "Use a short screen name: letters, numbers, _ . -"),
  }),
]);

export type ReportActivityBody = z.infer<typeof reportActivityBody>;
