import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { getInbox, readAll, readNotification } from "./notifications.service";
import { listInboxQuery } from "./notifications.validation";

// GET /api/v1/notifications?page&pageSize&unreadOnly  (signed in) - newest first, with unreadCount
export const list = route(async ({ req, member, locale }) => ok(await getInbox(member.id, parseQuery(req, listInboxQuery), locale)), {
  empty: { items: [], total: 0, unreadCount: 0, page: 1, pageSize: 20 },
});

// POST /api/v1/notifications/:id/read  (signed in)
export const read = route<{ id: string }>(async ({ params, member, locale }) => ok(await readNotification(member.id, params.id, locale)));

// POST /api/v1/notifications/read-all  (signed in)
export const readAllRoute = route(async ({ member }) => ok(await readAll(member.id)));
