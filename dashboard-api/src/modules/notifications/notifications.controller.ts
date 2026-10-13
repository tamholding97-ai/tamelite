import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { audienceSize, editNotificationType, getBroadcast, getBroadcasts, getNotificationTypes, sendBroadcast, sendTestPush } from "./notifications.service";
import { audienceQuery, listBroadcastsQuery, sendBroadcastBody, testPushBody, updateTypeBody } from "./notifications.validation";

// GET /api/v1/notifications?page&pageSize - messages sent from the dashboard, newest first
export const list = route(async ({ req, locale }) => ok(await getBroadcasts(parseQuery(req, listBroadcastsQuery), locale)), {
  permission: "notifications.send",
});

// POST /api/v1/notifications  { titleEn, titleAr, bodyEn, bodyAr, type?: announcements | partner_news | new_offers, audience: all | card_type | member | segment, cardType?, memberId?, segment? }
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

// GET /api/v1/notifications/types - the notification types: on / off, members' default, how many turned it off
export const types = route(async ({ locale }) => ok(await getNotificationTypes(locale)), { permission: "notifications.send" });

// PATCH /api/v1/notifications/types/:key  { isActive?, defaultOn?, nameEn?, nameAr?, descriptionEn?, descriptionAr? }
export const updateType = route<{ key: string }>(
  async ({ req, params, user, locale }) => ok(await editNotificationType(params.key, await parseBody(req, updateTypeBody), user.id, locale)),
  { permission: "notifications.settings" },
);

// POST /api/v1/notifications/test  { memberId } -> { pushConfigured, devices: [{ platform, appVersion, outcome, error }] }
// A test push to one member's phones (not saved in their inbox), to check push works.
export const testPush = route(async ({ req, user }) => ok(await sendTestPush((await parseBody(req, testPushBody)).memberId, user.id)), {
  permission: "notifications.send",
});
