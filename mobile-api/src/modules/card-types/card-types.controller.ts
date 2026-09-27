import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";
import { listCardTypes } from "./card-types.service";

// GET /api/v1/card-types  (public) - the cards a member can choose when signing up
export const list = publicRoute(async ({ locale }) => ok(await listCardTypes(locale)), { empty: [] });
