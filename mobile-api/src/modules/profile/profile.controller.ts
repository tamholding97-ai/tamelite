import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { chooseMembership, closeAccount, editProfile, getProfile } from "./profile.service";
import { chooseMembershipBody, closeAccountBody, updateProfileBody } from "./profile.validation";

// GET /api/v1/profile  (signed in)
export const get = route(async ({ member, locale }) => ok(await getProfile(member.id, locale)), { empty: null });

// PATCH /api/v1/profile  (signed in)  { name?, phone? }
export const update = route(async ({ req, member, locale }) => ok(await editProfile(member.id, await parseBody(req, updateProfileBody), locale)));

// POST /api/v1/profile/membership  (signed in)  { cardType, membershipPeriod? }  -> the profile
// The membership chosen after sign-up (members start on the Free card; skipping = not calling this).
export const membership = route(async ({ req, member, locale }) =>
  ok(await chooseMembership(member.id, await parseBody(req, chooseMembershipBody), locale)),
);

// DELETE /api/v1/profile  (signed in)  { confirm: true, password?, reason? }  -> { deleted: true }
// Closes the account (never erased): signed out everywhere; the app should clear its tokens.
export const remove = route(async ({ req, member }) =>
  ok(await closeAccount(member, await parseBody(req, closeAccountBody, { password: "CURRENT_PASSWORD_INCORRECT" }))),
);
