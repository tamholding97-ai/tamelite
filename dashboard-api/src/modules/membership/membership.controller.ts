import { ok } from "@/lib/response";
import { route } from "@/middleware/route";
import { runMembershipJobs } from "./membership.jobs";

// POST /api/v1/jobs/membership  (super admin) - run the membership job now (also ends offers past their end date): expire ended
// memberships and send due renewal reminders. It also runs by itself every hour.
export const run = route(async () => ok(await runMembershipJobs()), { permission: "members.manage" });
