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
  deviceModel: z.string().trim().max(100).optional(),
  osVersion: z.string().trim().max(50).optional(),
  /** Extra facts (small): { orderId: "…", retry: 2 } */
  context: z
    .record(z.union([z.string().max(500), z.number(), z.boolean()]))
    .optional()
    .refine((v) => !v || Object.keys(v).length <= 30, "Too many context fields"),
});

export type ReportErrorBody = z.infer<typeof reportErrorBody>;

// Time spent in the app: one session = app in the foreground until it goes to the background.
// Report while open (e.g. every minute) and when it goes to the background; the same sessionId
// is updated, never counted twice.
export const reportUsageBody = z.object({
  /** Created by the app when it comes to the foreground (a UUID is fine) */
  sessionId: z.string().trim().min(8).max(100),
  startedAt: z.string().datetime({ offset: true }),
  /** Seconds in the foreground so far in this session */
  durationSeconds: z.number().int().min(0).max(86_400),
});

export type ReportUsageBody = z.infer<typeof reportUsageBody>;
