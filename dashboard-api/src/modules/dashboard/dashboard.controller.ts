import { route } from "@/middleware/route";
import { ok } from "@/lib/response";
import { getOverview } from "./dashboard.service";

// GET /api/v1/dashboard/overview  (any signed-in admin)
export const overview = route(async ({ locale }) => ok(await getOverview(locale)));
