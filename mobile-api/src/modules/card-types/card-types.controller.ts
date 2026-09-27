import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";
import { listCardTypes, listSubscriptionPlans } from "./card-types.service";

// GET /api/v1/card-types  (public) - the cards a member can choose when signing up
export const list = publicRoute(async ({ locale }) => ok(await listCardTypes(locale)), { empty: [] });

// GET /api/v1/subscription-plans  (public) - the memberships a member can buy (no Free card)
export const plans = publicRoute(async ({ locale }) => ok(await listSubscriptionPlans(locale)), { empty: [] });
