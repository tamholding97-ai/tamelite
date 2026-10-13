import { env } from "@/config/env";
import { trimOldActivity } from "@/modules/members/activity-retention";
import { runMembershipJobs } from "./membership.jobs";

// Runs the membership job inside the API process: shortly after start-up, then every
// MEMBERSHIP_JOBS_INTERVAL_MINUTES (default 60). The job is idempotent, so several API instances
// or an extra external trigger (POST /api/v1/jobs/membership) do no harm.

const state = globalThis as unknown as { membershipScheduler?: NodeJS.Timeout };

async function runOnce() {
  try {
    const summary = await runMembershipJobs();
    if (summary.movedToFree || summary.expired || summary.reminders.sent || summary.reminders.failed || summary.endedOffers || summary.liveStatus.branches || summary.liveStatus.partners || summary.endedPromotions) {
      console.info("[membership] job done", JSON.stringify(summary));
    }
  } catch (error) {
    console.error("[membership] job failed:", (error as Error).message);
  }
  // Old activity, when ACTIVITY_RETENTION_DAYS is set
  try {
    const trimmed = await trimOldActivity();
    if (trimmed.usageEvents || trimmed.sessions) console.info("[activity] old activity deleted", JSON.stringify(trimmed));
  } catch (error) {
    console.error("[activity] clean-up failed:", (error as Error).message);
  }
}

export function startMembershipScheduler() {
  const { MEMBERSHIP_JOBS, MEMBERSHIP_JOBS_INTERVAL_MINUTES } = env();
  if (!MEMBERSHIP_JOBS || state.membershipScheduler) return; // off, or already running (dev reloads)
  setTimeout(runOnce, 15_000).unref();
  state.membershipScheduler = setInterval(runOnce, MEMBERSHIP_JOBS_INTERVAL_MINUTES * 60_000);
  state.membershipScheduler.unref();
  console.info(`[membership] job scheduled every ${MEMBERSHIP_JOBS_INTERVAL_MINUTES} min`);
}
