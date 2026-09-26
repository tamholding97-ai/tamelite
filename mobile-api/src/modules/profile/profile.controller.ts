import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { editProfile, getProfile } from "./profile.service";
import { updateProfileBody } from "./profile.validation";

// GET /api/v1/profile  (signed in)
export const get = route(async ({ member, locale }) => ok(await getProfile(member.id, locale)), { empty: null });

// PATCH /api/v1/profile  (signed in)  { name?, phone? }
export const update = route(async ({ req, member, locale }) => ok(await editProfile(member.id, await parseBody(req, updateProfileBody), locale)));
