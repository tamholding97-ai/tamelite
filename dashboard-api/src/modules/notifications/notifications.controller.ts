import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { audienceSize, getBroadcast, getBroadcasts, sendBroadcast } from "./notifications.service";
import { audienceQuery, listBroadcastsQuery, sendBroadcastBody } from "./notifications.validation";

// GET /api/v1/notifications?page&pageSize - messages sent from the dashboard, newest first
export const list = route(async ({ req, locale }) => ok(await getBroadcasts(parseQuery(req, listBroadcastsQuery), locale)), {
  permission: "notifications.send",
});

// POST /api/v1/notifications  { titleEn, titleAr, bodyEn, bodyAr, audience: all | card_type | member, cardType?, memberId? }
export const send = route(async ({ req, user, locale }) => created(await sendBroadcast(await parseBody(req, sendBroadcastBody), user.id, locale)), {
  permission: "notifications.send",
});

// GET /api/v1/notifications/audience?audience&cardType&memberId - how many members would receive it
export const audience = route(async ({ req }) => ok(await audienceSize(parseQuery(req, audienceQuery))), {
  permission: "notifications.send",
});

// GET /api/v1/notifications/:id - one message sent from the dashboard, with its delivery results
export const get = route<{ id: string }>(async ({ params, locale }) => ok(await getBroadcast(params.id, locale)), {
  permission: "notifications.send",
});
