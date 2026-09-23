import { route } from "@/middleware/route";
import { ok } from "@/lib/response";
import { getRoles } from "./roles.service";

// GET /api/v1/roles
export const list = route(async ({ locale }) => ok(await getRoles(locale)), { permission: "roles.view" });
