import { ok } from "@/lib/response";
import { route } from "@/middleware/route";
import { getMemberCategories } from "./categories.service";

// GET /api/v1/categories  (signed in) -> { forYou, categories }
// The active category tree in the member's language: locked ones (not in their plan) are included
// with `isLocked` and `availableOn`; the member's most-used categories come first at every level.
export const list = route(async ({ member, locale }) => ok(await getMemberCategories(member.id, locale)), {
  empty: { forYou: [], categories: [] },
});
