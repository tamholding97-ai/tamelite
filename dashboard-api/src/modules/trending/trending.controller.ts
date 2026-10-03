import { z } from "zod";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { getTrending, orderPinned, setTrendingMode } from "./trending.service";

const manage = { permission: "categories.manage" };

// GET /api/v1/trending-categories -> { shown, items: [{ category, opens, likes, score, mode, shownAt }], hidden }
export const list = route(async ({ locale }) => ok(await getTrending(locale)), manage);

// PUT /api/v1/trending-categories/:categoryId  { mode: pinned | hidden | auto }
export const setMode = route<{ categoryId: string }>(
  async ({ req, params, user, locale }) =>
    ok(await setTrendingMode(params.categoryId, (await parseBody(req, z.object({ mode: z.enum(["pinned", "hidden", "auto"]) }))).mode, user.id, locale)),
  manage,
);

// PUT /api/v1/trending-categories/order  { ids: [...] }   the pinned ones, first to last
export const order = route(
  async ({ req, user, locale }) => ok(await orderPinned((await parseBody(req, z.object({ ids: z.array(z.string().uuid()).max(100) }))).ids, user.id, locale)),
  manage,
);
