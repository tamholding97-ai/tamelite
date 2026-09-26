import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { ClientInfo } from "@/lib/client-info";
import type { AuthMember } from "@/modules/auth/auth.types";
import { saveUsageSession } from "./app.repository";
import type { ReportUsageBody } from "./app.validation";

const CLOCK_SLACK_SECONDS = 300; // phones' clocks drift

export async function reportUsage(member: AuthMember, input: ReportUsageBody, client: ClientInfo) {
  const startedAt = new Date(input.startedAt);
  const now = Date.now();
  const sinceStart = (now - startedAt.getTime()) / 1000;
  if (sinceStart < -CLOCK_SLACK_SECONDS || sinceStart > 7 * 86_400) {
    throw new AppError("VALIDATION_ERROR", "startedAt must be within the last 7 days");
  }
  // A session can't have lasted longer than the time since it started
  const durationSeconds = Math.min(input.durationSeconds, Math.max(0, Math.ceil(sinceStart)) + CLOCK_SLACK_SECONDS, 86_400);
  const totalSeconds = await withTransaction((tx) =>
    saveUsageSession(tx, {
      memberId: member.id,
      sessionId: input.sessionId,
      startedAt,
      durationSeconds,
      deviceId: client.deviceId,
      platform: client.platform,
      appVersion: client.appVersion,
    }),
  );
  return { sessionId: input.sessionId, durationSeconds, totalSeconds };
}
