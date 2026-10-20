# Dashboard API

Backend for the **Dashboard** app. Built with Next.js (API routes only — no UI). This is the **only** thing allowed to talk to PostgreSQL on behalf of the dashboard.

## Getting started

You need PostgreSQL 14+ (`npm run db:up` from the repo root starts one in Docker, or install it locally and create a `tamelite` database).

```bash
cd dashboard-api
cp .env.example .env.local        # set DATABASE_URL, a random JWT_SECRET and SEED_ADMIN_PASSWORD
npm install                       # from the repo root also works (npm workspaces)
npm run db:migrate                # create the tables (database/migrations)
npm run db:seed                   # roles, permissions, settings and the two starting accounts (SEED_*)
npm run db:seed:demo              # optional: sample members, payments and card requests
npm run dev                       # http://localhost:4000/api/v1/health
```

Then point the dashboard at it: in `dashboard/.env.local` set `NEXT_PUBLIC_USE_MOCKS=false` and `NEXT_PUBLIC_API_URL=http://localhost:4000`, restart the dashboard, and sign in with `SEED_SUPER_ADMIN_EMAIL` (Super Admin) or `SEED_ADMIN_EMAIL` (Admin) and `SEED_ADMIN_PASSWORD`.

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js on port 4000 |
| `npm run typecheck` | TypeScript check |
| `npm run db:migrate` / `db:rollback` / `db:status` | Apply pending migrations / undo the latest one / list them |
| `npm run db:seed` / `db:seed:demo` | Baseline seeds (safe to re-run) / plus demo data (refused when `NODE_ENV=production`) |
| `npm run db:reset` | Roll back everything, migrate, seed — **deletes all data**, dev only |
| `npm test` | End-to-end tests against a running API (`API_URL`, `TEST_PASSWORD`); needs the seeded accounts and creates rows, so use a throwaway database |

## Endpoints (`/api/v1`)

Every protected endpoint needs `Authorization: Bearer <accessToken>` from login. Language follows `Accept-Language` (`en` / `ar`).

| Method & path | Permission | Notes |
| --- | --- | --- |
| `GET /health` | public | Checks the database connection |
| `POST /auth/login` | public | `{ email, password }` → `{ accessToken, tokenType, expiresIn, user }`. Rate limited per IP + email |
| `GET /auth/me` | signed in | Admin, role and `permissions` keys |
| `POST /auth/change-password` | signed in | `{ currentPassword, newPassword }` → `{ passwordChanged, accessToken, … }`. Other sessions end; the dashboard keeps going with the new token. `CURRENT_PASSWORD_INCORRECT`, `PASSWORD_UNCHANGED`, `WEAK_PASSWORD` |
| `POST /auth/forgot-password` | public | `{ email }` → always `{ sent: true }`. Active admins get a link to `DASHBOARD_URL/<locale>/reset-password?token=…`, valid once for 30 minutes (needs SMTP) |
| `POST /auth/accept-invite` | public | `{ token, newPassword }` → `{ accepted: true }`: the invited admin's password is set and they become active. `INVITE_LINK_INVALID`, `WEAK_PASSWORD`. ("Forgot password" for an invited admin sends a fresh invite.) |
| `POST /auth/reset-password` | public | `{ token, newPassword }` → `{ passwordReset: true }`. Every session of that admin ends. `RESET_LINK_INVALID`, `WEAK_PASSWORD` |
| `GET /dashboard/overview` | signed in | KPIs, 9-month growth, subscriptions, pending card requests |
| `GET /users` | `users.view` | Admins. `page`, `pageSize` (≤100), `search`, `roleId`, `status` |
| `POST /users` | `users.create` | `{ name, email, roleId }` → invited admin (201), emailed a link to set their password (valid 48 h, to `DASHBOARD_URL/<locale>/accept-invite?token=…`). `inviteDelivery: { sent, error }` says whether the email went out |
| `POST /users/add` | `users.addDirect` (super admin) | `{ name, email, roleId, password }` → **active** admin (201) with that password; nothing is emailed. `EMAIL_ALREADY_EXISTS`, `WEAK_PASSWORD` |
| `POST /users/:id/password` | `users.addDirect` (super admin) | `{ password }`: sets another admin's password; they're signed out everywhere, unused links stop working, an invited admin becomes active. Not for yourself (`ACTION_NOT_ALLOWED`: use change-password) |
| `POST /users/:id/invite` | `users.create` | New invite link for an admin who hasn't accepted yet (the old link stops working). `ACTION_NOT_ALLOWED` once active |
| `GET /periods` | signed in | Every period (active, inactive, and the system `none` for free cards): name, length in months (null = never ends), how many plans offer it and members have it |
| `POST /periods` · `PATCH /periods/:key` · `DELETE /periods/:key` | `cardTypes.manage` | Add `{ nameEn, nameAr, months }`, edit, or deactivate (never removed). An inactive period isn't offered for new cards or renewals; members who have it keep it |
| `GET /subscription-plans` | `members.view` | Active paid card types (Free isn't a plan) with tagline, icon, colour, Popular, prices per period (actual price, discount %, price to pay), live active / expired card counts, and benefits (inactive ones too for `cardTypes.manage`) |
| `POST /card-types/:id/benefits` | `cardTypes.manage` | `{ icon?, titleEn, titleAr, detailEn?, detailAr? }` → a new benefit on that plan |
| `PATCH /card-type-benefits/:id` | `cardTypes.manage` | Edit a benefit, or `isActive: false` to turn it off (benefits are never deleted) |
| `PATCH /users/:id` | `users.suspend` for `status`, `users.edit` for `roleId`, `name`, `email` | `{ status?, roleId?, name?, email? }`. Can't change your own status or role (name and email are fine) or remove the last active super admin. A new email cancels unused links; an invited admin gets the invite at the new address. `EMAIL_ALREADY_EXISTS` |
| `GET /roles` | `roles.view` | With `userCount` / `permissionCount` |
| `GET /permissions` | `roles.view` | `{ permissions, roles, matrix }` |
| `PUT /permissions` | `roles.manage` | `{ matrix: { [roleId]: keys[] } }`; super admin always keeps everything |
| `POST /members/:id/two-factor/disable` | `members.manage` | Turn off a member's two-factor authentication (lost phone and backup codes); records which admin did it |
| `GET /error-logs` · `GET /error-logs/summary` · `GET /error-logs/:id` | `errorLogs.view` | Error Logs: every API error and app crash (filters: source, category, severity, code, search, path, who, platform, app version, dates); last-24-hours summary; one entry with detail, stack and context. Read only |
| `GET /roles?status=` · `POST /roles` · `PATCH /roles/:id` · `DELETE /roles/:id` | `roles.view` · `roles.manage` | Roles: list (active / inactive), add (optionally copying another role's permissions), edit names and descriptions, make active / inactive, delete (hidden, kept in the database). A role admins have can't be made inactive or deleted; the Super Admin role can't be changed; only active roles can be given to admins |
| `GET /categories` · `POST /categories` · `PATCH /categories/:id` · `DELETE /categories/:id` · `POST /categories/reorder` | `members.view` · `categories.manage` | Categories: a tree of any depth. Each is open to its parent's plans, or to fewer (`restricted` + `cardTypes`, always inside the parent's). "Delete" = inactive (children hidden with it). The list has each category's effective plans, path and 30-day usage |
| `GET /categories/screens` | `members.view` | The app screens members opened most (30 days) |
| `GET /reports/category-usage/members` · `…/members/:id` · `…/categories` · `…/categories/:id/members` | `reports.view` | Category Usage report (period `dateFrom`/`dateTo`, default last 30 days): members with their opens, categories used and top 3; one member's breakdown; the category tree with own and total (incl. sub-categories) opens, members and share; a category's top members |
| `GET /partners` · `POST /partners` · `PATCH`/`DELETE /partners/:id` · `GET /partners/options` | `partners.manage` (options: `offers.manage`) | Partners (shop / restaurant: name, **category**, phone, email, logo, cover) with their branches. List filters: `name`, `categoryId` (with everything under it; the partner or a branch in it), `branch` (name / address), `phone`, `email`; `sortBy` name / category / branches / offers / createdAt. `DELETE` = inactive, which hides their offers in the app. Options include each partner's open branches |
| `GET`/`POST /partners/:id/branches` · `PATCH`/`DELETE /partners/:id/branches/:branchId` · `POST /maps/resolve` | `partners.manage` | Branches: name, address, phone, email, **category** (the partner's by default, or a sub-category of it) and the exact pin (`latitude` / `longitude`, 6 decimals; `outsideQatar` flags a likely mistake). `DELETE` = closed (kept). **A branch is active only while it has an offer** (active, in its dates, for it or all branches) and a partner only while it has an active branch: both switch on and off by themselves (`inactiveReason`: `no_offers` / `no_branches`; `manual` = an admin, never switched back automatically). `/maps/resolve` reads the pin from a Google Maps link, following short maps.app.goo.gl links (Google addresses only) |
| `GET /offers` · `POST /offers` · `PATCH`/`DELETE /offers/:id` | `offers.manage` | Offers: partner (no category of its own: an offer is in the categories of the branches it's valid at, or the partner's; view `offer_places`), title, description, terms, original / offer price (savings calculated), valid from / to (server date; after the end date the offer turns inactive by itself, via the hourly membership job, and can only be made active again with a new end date), cover and gallery; list filters by status, category (with everything under it), partner, search; likes (members with it in My List); `allBranches` (default) or `branchIds` (only those branches of its partner) |
| `POST /attachments` (multipart) · `DELETE /attachments/:id` | the owner's `*.manage` | Pictures: `file`, `ownerType` (category / offer / partner), `ownerId`, `purpose` (cover / gallery / logo). Checked by reading the file, resized to WebP 400 / 900 / 1600 px, stored under `UPLOADS_DIR`, served at `MEDIA_BASE_URL`. A new cover / logo replaces the old one; removed pictures are marked, never deleted |
| `GET /categories/icons` | `members.view` | The icons a main category can have. Main categories get one automatically from their name (English or Arabic); `iconKey` on add / edit picks one, `null` goes back to automatic |
| `GET /media/<key>` | public | An uploaded file (nginx serves `/media/` from `UPLOADS_DIR` in production; this is the fallback) |
| `GET /settings` · `PUT /settings` | `settings.view` · `settings.manage` | `{ organizationName, supportEmail, defaultLocale, sessionTimeoutMinutes }` |
| `GET /card-requests` | `cardRequests.view` | `status`, `cardType`, `name`, `email`, `phone`, `dateFrom`, `dateTo`, `sortBy`, `sortDir`, `limit` (≤100), `offset`. Deleted ones only with `status=deleted` (`cardRequests.manage`) |
| `POST /card-requests` | `cardRequests.create` | `{ name, email, phone?, cardType, membershipPeriod, memberId?, note? }` (201); the phone is optional. Email / phone unique per member and pending request |
| `GET /card-requests/:id` | `cardRequests.view` | |
| `PUT /card-requests/:id` | `cardRequests.manage` | Edit a pending request |
| `DELETE /card-requests/:id` | `cardRequests.manage` | Marks it deleted (the row is kept) |
| `PATCH /card-requests/:id` | `cardRequests.review` | `{ status: "approved" \| "rejected", note? }`, once. Approving registers the member (temporary password, emailed), starts the membership period and notifies them |
| `POST /card-requests/:id/resend-password` | `cardRequests.manage` | New temporary password, emailed, while the member hasn't set their own |
| `GET /card-types` · `POST` · `PATCH /:id` · `DELETE /:id` | signed in · `cardTypes.manage` | Card types; one in use can't be deleted. `priority` (1 = the lowest): which card is higher; members can only upgrade to a higher one. New ones are the highest unless one is given; moving one shifts the ones in between |
| `GET /members` · `GET /members/:id` | `members.view` | Filters, sorting, pagination. Deactivated only with `status=deactivated` (`members.manage`) |
| `PUT /members/:id` · `PATCH /members/:id` | `members.manage` | Edit details · `{ status: suspended \| active \| deactivated }` |
| `POST /members/:id/renew` | `members.manage` | `{ period }`: next period after the current end date (or today); notifies the member |
| `GET /notifications` · `POST /notifications` | `notifications.send` | Messages sent from the dashboard · send `{ titleEn, titleAr, bodyEn, bodyAr, audience: all \| card_type \| member, cardType?, memberId? }` |
| `GET /notifications/:id` | `notifications.send` | One sent message with its delivery results |
| `GET /notifications/audience` | `notifications.send` | How many members a message would reach, and whether push is set up |
| `POST /notifications/test` | `notifications.send` | A test push to one member's phones (not saved in the inbox), with Firebase's answer per phone |
| `GET /notifications/types` · `PATCH /notifications/types/{key}` | `notifications.send` / `notifications.settings` | The notification types: on / off, members' default, the names the app shows |
| `GET /partner-applications` · `/{id}` · `POST /{id}/approve` · `/{id}/reject` | `partnerApplications.manage` | Partner applications from the app; approving makes an inactive partner (`fromApplication: true`) and emails the contact a bilingual "Welcome to TAM Elite" (details, next steps) |
| `GET` / `POST /support/articles` · `PATCH` / `DELETE /support/articles/{id}` · `PUT /support/articles/order` · `GET` / `PUT /support/contact` | `support.manage` | Help & Support in the app: the questions (delete = marked deleted, kept) and the Contact Support screen |
| `GET /redemptions?status=redeemed|void|attempts&search=&partnerId=&dateFrom=&dateTo=` · `GET /redemptions/{id}` · `POST /redemptions/{id}/void` `{ reason }` | `redemptions.manage` | Offer redemptions from the app (who, what, where, when, device); voiding keeps the row and lets the member redeem the offer again |
| `GET /redemptions/scans` · `GET /redemptions/partners` | `redemptions.manage` | Every partner app scan (any result); per partner: scans, redemptions, members' savings |
| `GET` / `POST /partners/{id}/staff` · `PATCH` / `DELETE /partners/{id}/staff/{staffId}` | `partnerUsers.manage` | A partner's partner app accounts (email + password, optional branch); switched off, never deleted |
| `GET /locations` · `GET /locations/options` · `POST /locations` · `GET`/`PATCH`/`DELETE /locations/{id}` | `locations.manage` (options: `partners.manage`) | Popular Locations (malls, areas, hotels): `{ nameEn, nameAr, isActive }` plus an optional picture (`ownerType=location`); list `status`, `search`, `sortBy` name / branches / createdAt / updatedAt. `DELETE` = removed (kept). A branch's optional `locationId` (branch form) |
| `GET /promotions` · `GET /promotions/partners` · `POST /promotions` · `GET`/`PATCH`/`DELETE /promotions/{id}` | `promotions.manage` | Partner Promotions: `{ partnerId (active), startsOn, endsOn, isActive }` plus a picture (`POST /attachments`, `ownerType=promotion`, `purpose=cover`). `state`: live / scheduled / ended / inactive; the day after `endsOn` it becomes inactive by itself (hourly job). `DELETE` = removed (kept). List `sortBy` partner / picture / startsOn / endsOn / state / createdAt / updatedAt, `sortDir`. The app gets only live ones with a picture |
| `GET /redemption-rules` · `PUT /redemption-rules/{cardTypeKey}` `{ amount, unit }` | `redemptionRules.manage` | How long an offer is blocked after redeeming, per card type (new card types: 1 month, added automatically) |
| `GET /members/{id}/qr` · `POST /members/{id}/qr/replace` `{ reason }` | `members.view` / `members.manage` | The member's card QR; replacing it (lost card) keeps the old one, marked replaced |
| `GET /trending-categories` · `PUT /trending-categories/{categoryId}` `{ mode: pinned / hidden / auto }` · `PUT /trending-categories/order` | `categories.manage` | Trending Categories: the last 30 days' opens, likes and score; pin (in order) or hide |
| `POST /jobs/membership` | `members.manage` | Run the hourly membership job now (expiry, reminders) |

Errors follow docs/api-standard.md: `400` with a `code` for every normal error (`VALIDATION_ERROR`, `PERMISSION_DENIED`, `INVALID_CREDENTIALS`, `EMAIL_ALREADY_EXISTS`, `CARD_REQUEST_ALREADY_REVIEWED`, …), `401` only for `AUTH_REQUIRED`, `TOKEN_INVALID`, `TOKEN_EXPIRED` and `ACCOUNT_SUSPENDED` (session of a suspended admin), `500 INTERNAL_SERVER_ERROR` with details only in the server log. Every error response is also written to `api_error_logs` (`source = 'dashboard_api'`, with category, admin, path and, for database errors and bugs, the internal detail and stack); see the Mobile API README §2a for the categories and example queries.

### Push notifications

Every notification is saved in the member's in-app inbox (`notifications` table; the Mobile API serves it at `/api/v1/notifications`) and pushed through Firebase Cloud Messaging to the member's active devices (`member_devices`), each in its own language (`X-Locale` from the app).

- **Automatic:** card approved, membership renewed, renewal reminders (15 days before and on the last day, from the hourly job, once per period), membership ended (the member is moved back to the Free card and stays active; "expired" only if there's no active Free card type).
- **From the dashboard:** the Notifications page sends a message to all members, one card type, or one member.
- **Email copies:** every automatic notification to one member is also emailed to them (bilingual, `notifications.email_status`: sent / failed / no_email / not_configured / skipped), unless that moment already sends its own email: the welcome email with the temporary password, the renewal reminder emails, and the partner application approval ("Welcome to TAM Elite" to the application's contact). The member's notification type switch covers the email too. Messages sent from the Notifications page are push + inbox only.
- Suspended and deactivated members get nothing. A token Firebase reports as dead switches its device off (`inactive_reason = token_invalid`).
- Delivery runs after the request answers, and the result is stored per notification (`push_status`, `push_sent`, `push_failed`) and per message (`notification_broadcasts`).
- **Set up:** Firebase console → Project settings → Service accounts → *Generate new private key*, then `FIREBASE_SERVICE_ACCOUNT_FILE=/path/to/key.json` (or its content in `FIREBASE_SERVICE_ACCOUNT_JSON`). Without it everything still works, inbox only.
- Code: `src/lib/fcm.ts` (Firebase HTTP v1 sender), `src/modules/notifications/` (templates, delivery, admin messages). Migration `020_notifications`.

Permissions are loaded from the database on every request, so changing a role takes effect immediately. Invited admins (`status: invited`) can't sign in yet — accepting an invite (email + set password) is not built.

---

## 1. How it works

```
Dashboard (browser)
      │  HTTPS + JSON
      ▼
Dashboard API   (this app)
      │  SQL
      ▼
PostgreSQL
```

Every HTTP route lives under `src/app/api/v1/...` (Next.js route handlers). A route handler does **no logic itself** — it just re-exports a controller from a **module**. Controllers are wrapped in `route()` / `publicRoute()` from `src/middleware/route.ts`, which handles authentication, the permission check, validation errors and the error envelope. All business logic, validation, and database access lives inside `src/modules/<name>/`.

Request lifecycle for any endpoint:

```
route.ts (app/api/v1/...)
   → middleware   (auth check, etc.)
   → controller   (parse request, call service, shape response)
   → service      (business logic)
   → repository   (SQL queries against PostgreSQL)
```

Every response — success or error — follows the format defined in the root [README.md](../README.md#25-api-response-standard):

```json
{ "success": true, "data": {} }
```
```json
{ "success": false, "message": "Error message", "code": "ERROR_CODE" }
```

## 2. Folder structure

```
dashboard-api/
├── src/
│   ├── app/
│   │   └── api/
│   │       └── v1/
│   │           └── <module>/<endpoint>/route.ts   ← thin HTTP entry points
│   ├── modules/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── roles/
│   │   ├── permissions/
│   │   └── settings/
│   ├── lib/            ← db client, jwt helpers, response helpers
│   ├── middleware/      ← auth guard, error handler, rate limiter
│   ├── config/          ← env parsing, constants
│   └── utils/
├── tests/
└── package.json
```

Each module is self-contained:

```
modules/<name>/
├── <name>.controller.ts   # handles req → calls service → returns response
├── <name>.service.ts      # business logic
├── <name>.repository.ts   # SQL queries (only place that touches the DB for this module)
├── <name>.validation.ts   # input validation schema (use packages/validation)
└── <name>.types.ts        # module-local types (shared types go in packages/types)
```

## 3. How to add a new module (example: `auth`)

1. **Create the module folder:**

   ```bash
   mkdir -p src/modules/auth
   touch src/modules/auth/{auth.controller.ts,auth.service.ts,auth.repository.ts,auth.validation.ts,auth.types.ts}
   ```

2. **Define validation** — `auth.validation.ts`:

   ```ts
   import { z } from "zod";

   export const loginSchema = z.object({
     email: z.string().email(),
     password: z.string().min(8),
   });
   ```

3. **Write the repository** — `auth.repository.ts` (only file that runs SQL):

   ```ts
   import { db } from "@/lib/db";

   export async function findUserByEmail(email: string) {
     const { rows } = await db.query("SELECT * FROM users WHERE email = $1", [email]);
     return rows[0] ?? null;
   }
   ```

4. **Write the service** — `auth.service.ts` (business logic, no HTTP, no SQL directly):

   ```ts
   import { findUserByEmail } from "./auth.repository";
   import { verifyPassword, signAccessToken } from "@/lib/jwt";

   export async function loginUser(email: string, password: string) {
     const user = await findUserByEmail(email);
     if (!user || !(await verifyPassword(password, user.password_hash))) {
       throw { code: "INVALID_CREDENTIALS", message: "Invalid email or password" };
     }
     return { token: signAccessToken(user.id), user };
   }
   ```

5. **Write the controller** — `auth.controller.ts` (HTTP in/out only):

   ```ts
   import { NextRequest, NextResponse } from "next/server";
   import { loginSchema } from "./auth.validation";
   import { loginUser } from "./auth.service";

   export async function login(req: NextRequest) {
     const parsed = loginSchema.safeParse(await req.json());
     if (!parsed.success) {
       return NextResponse.json(
         { success: false, message: "Invalid input", code: "VALIDATION_ERROR" },
         { status: 400 }
       );
     }
     try {
       const data = await loginUser(parsed.data.email, parsed.data.password);
       return NextResponse.json({ success: true, data }, { status: 200 });
     } catch (err: any) {
       return NextResponse.json(
         { success: false, message: err.message, code: err.code ?? "INTERNAL_SERVER_ERROR" },
         { status: err.code ? 400 : 500 }
       );
     }
   }
   ```

6. **Wire the route** — `src/app/api/v1/auth/login/route.ts`:

   ```ts
   import { login } from "@/modules/auth/auth.controller";
   export const POST = login;
   ```

   This makes the endpoint live at `POST /api/v1/auth/login`.

7. **Add tests** — `tests/auth/login.test.ts` covering success, invalid input, and wrong password.

8. **If the new module needs a table**, add a migration in [`../database`](../database/README.md) first.

Follow the exact same pattern for any other module (`users`, `roles`, `permissions`, `settings`, or a brand-new one) — only the contents of the 5 files change.

## 4. How communication works

- **In:** Only the **Dashboard** app calls this API, over HTTPS, sending JSON and (when authenticated) a bearer access token.
- **Out:** This API is the only app allowed to open a connection to **PostgreSQL** (via `src/lib/db.ts`, using `DATABASE_URL`). Neither the Dashboard UI nor the Mobile API ever queries the database directly.
- **Auth:** Protected routes go through `src/middleware/auth.middleware.ts`, which verifies the JWT and returns `401 TOKEN_EXPIRED` / `401 TOKEN_INVALID` per the [401 vs 400 rule](../README.md#256-401-vs-400).
- **Versioning:** All routes live under `/api/v1/...`. A breaking change gets its own `/api/v2/...` route rather than modifying `v1` in place.

## 5. Environment variables

```
DATABASE_URL=
JWT_SECRET=
```

See `.env.example` at the repo root for the full list.
