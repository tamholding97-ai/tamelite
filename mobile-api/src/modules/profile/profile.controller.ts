import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { closeAccount, editProfile, getProfile } from "./profile.service";
import { closeAccountBody, updateProfileBody } from "./profile.validation";

// GET /api/v1/profile  (signed in)
export const get = route(async ({ member, locale }) => ok(await getProfile(member.id, locale)), { empty: null });

// PATCH /api/v1/profile  (signed in)  { name?, phone? }
export const update = route(async ({ req, member, locale }) => ok(await editProfile(member.id, await parseBody(req, updateProfileBody), locale)));

// DELETE /api/v1/profile  (signed in)  { confirm: true, password?, reason? }  -> { deleted: true }
// Closes the account (never erased): signed out everywhere; the app should clear its tokens.
export const remove = route(async ({ req, member }) =>
  ok(await closeAccount(member, await parseBody(req, closeAccountBody, { password: "CURRENT_PASSWORD_INCORRECT" }))),
);
