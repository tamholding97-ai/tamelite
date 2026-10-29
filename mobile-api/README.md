# Mobile API

Backend for the **Flutter** Android/iOS app. Built with Next.js (API routes only — no UI). Separate from the Dashboard API but uses the same PostgreSQL database. This is the **only** thing allowed to talk to PostgreSQL on behalf of the mobile app.

```
Flutter App ──HTTPS + JSON, Accept-Language: en | ar──▶ Mobile API ──SQL──▶ PostgreSQL ◀── Dashboard API
```

## 1. Run it

```bash
cp .env.example .env.local        # then fill in (see §5)
npm run db:migrate                # from the repo root: migrations are shared with the Dashboard API
npm run dev:mobile                # from the repo root, or `npm run dev` here → http://localhost:4100
```

**API docs (Swagger UI): http://localhost:4100/api/docs** — every endpoint with request/response examples, every error code, and "Try it out". The raw OpenAPI 3 spec is at `/api/openapi.json` (import it into Postman or generate a Dart client from it). Docs are off in production unless `API_DOCS=on`.

## 2. Endpoints

| Method | Path | Auth | What it does | Route file → logic |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/auth/2fa/setup` · `/enable` · `/disable` | Bearer | Two-factor authentication (authenticator app): new secret + QR URI, turn on with the first code (10 backup codes), turn off with a code or backup code | `src/modules/two-factor/` |
| POST | `/api/v1/auth/2fa/verify` | – | Sign-in step 2 when 2FA is on: `challengeToken` (from a `TWO_FACTOR_REQUIRED` sign-in answer) + `code` or `backupCode` → tokens | `src/modules/two-factor/` |
| GET | `/api/v1/categories?page=&pageSize=` | Bearer | The main categories (each with its `subCategories`), a page at a time (10 by default; the home screen asks for a few): icon (SVG), picture, offer count, locks by plan, the member's most-used first | `src/modules/categories/` |
| GET | `/api/v1/categories/{id}` | Bearer | A category (with its `path`) and the sub-categories directly under it, one level at a time | `src/modules/categories/` |
| GET | `/api/v1/categories/{id}/sub-categories` | Bearer | The sub-categories directly under a category (`{ category, items, total, page, pageSize, hasMore }`) | `src/modules/categories/` |
| GET | `/api/v1/categories/{id}/partners?search=&page=&pageSize=&lat=&lng=` | Bearer | The partners in a category or sub-category (flow: category → partners) | `src/modules/partners/` |
| GET | `/api/v1/search?q=&type=&page=&pageSize=&save=&lat=&lng=` | Bearer | Without `q`: `type=categories|subcategories|partners|branches|offers` lists the branches of that kind (nearest first with lat / lng); neither: empty. With `q`: one search over everything (branch names and addresses, popular locations, partners, categories, offers), answered as **the branches it leads to**, 10 a page, each with `matchedBy` / `matchedText`; `save=true` keeps it in recent searches | `src/modules/search/` |
| GET | `/api/v1/popular-locations?page=&pageSize=` · `/api/v1/popular-locations/{id}/branches?page=&pageSize=&lat=&lng=` | Bearer | Popular locations (malls, areas, hotels) that have a branch with a live offer, with `branchCount`, and the branches of one by its id, in pages | `src/modules/locations/` |
| GET | `/api/v1/search/home` | Bearer | The Search screen in one call: recent searches, recently viewed branches, trending searches | `src/modules/search/` |
| GET / DELETE | `/api/v1/search/recent` · `/search/recent/{id}` | Bearer | The member's recent searches; remove one (×) or Clear All (kept, marked removed) | `src/modules/search/` |
| GET | `/api/v1/search/recently-viewed` · `/search/trending` | Bearer | Branches the member opened lately; what members searched most (14 days) | `src/modules/search/` |
| GET | `/api/v1/branches/nearby` · `/offers/nearby?lat=&lng=&radiusKm=` | Bearer | Branches / offers near the member (default 15 km), the nearest first | `src/modules/search/` |
| GET / PATCH | `/api/v1/notifications/settings` | Bearer | The app's notification switches (types the super admin has on that members may turn off); PATCH `{ key, enabled }` | `src/modules/notifications/notification-settings.ts` |
| GET / POST | `/api/v1/partner-applications` · `/partner-applications/categories` | Bearer | Apply to become a partner (reviewed in the dashboard); the member's own applications (in pages); the form's categories | `src/modules/partner-applications/` |
| GET | `/api/v1/categories/trending?limit=8` · `?page=1&pageSize=10` | Bearer | "Trending Categories": pinned by the admin first, then the most used by all members in the last 30 days (opens; a like counts 3); hidden ones and ones without offers left out. Flat items with `isPinned`. `limit` for the home section (`{ items, total }`), `page` / `pageSize` for "View all" (10 a page; `{ items, total, page, pageSize, hasMore }`) | `src/modules/categories/` |
| GET / PUT | `/api/v1/your-interests` · `GET /api/v1/your-interests/options` | Bearer | The categories the member picks ("Your interests": sub-categories, or main categories without them; only active ones with an open branch or live offer): their own list; PUT `{ categoryIds }` replaces it (taken-out ones kept, marked removed); options: what can be picked, by main category, picked ones marked | `src/modules/categories/your-interests.ts` |
| GET | `/api/v1/promotions?page=&pageSize=` | Bearer | Partner promotions (in pages): only live ones (active, today between `startsOn` and `endsOn`, partner active, with a picture): `{ id, image, imageMedium, partnerId, partnerName, partnerLogo, startsOn, endsOn }` | `src/modules/promotions/` |
| GET | `/api/v1/partners/new-brands?page=&pageSize=` | Bearer | "New brands" (in pages; `limit` still accepted as `pageSize`): the partners that joined most recently (first became active), newest first: `{ id, name, logo, image, category, offerCount, branchCount, joinedAt, isNew, isLocked, isLiked }` | `src/modules/partners/` |
| GET | `/api/v1/support` | — | Help & Support: `faqs` `[{ id, question, answer }]` and the Contact Support screen `contact` `{ title, text, email, tips }`, in the app's language | `src/modules/support/` |
| GET | `/api/v1/categories/interests?limit=` | Bearer | "Your Interests" on the home screen: the member's most-used sub-categories (or main categories without any) of the last 3 months, filled with what's popular, then what has the most offers (`reason`: yours / popular / more) | `src/modules/categories/` |
| GET | `/api/v1/categories/for-you` | Bearer | The member's most-used unlocked categories (any level, up to 6) with their `path` | `src/modules/categories/` |
| GET | `/api/v1/categories/{id}/offers?page=&pageSize=&lat=&lng=` | Bearer | The offers available now in a category and everything under it (price, savings, picture, heart, lock, nearest branch) | `src/modules/offers/` |
| GET | `/api/v1/offers?search=&page=&pageSize=&lat=&lng=` | Bearer | Every offer available now (search: title or partner name) | `src/modules/offers/` |
| GET | `/api/v1/offers/{id}?branchId=&lat=&lng=` | Bearer | One offer (the offer page): description, terms (a list of points), gallery, partner (with its menu file: PDF or picture), and every branch (phone numbers / email for Call; pin, directions link, weekly opening hours and open-now for Info) it can be used at with its exact pin (nearest first when `lat` / `lng` are sent; never stored) | `src/modules/offers/` |
| GET / PUT / DELETE | `/api/v1/profile/card-design` | Bearer | The member's card: both sides (their photo + framing, or the card type's default artwork) and everything to draw it; PUT saves both sides; DELETE resets | `src/modules/card-design/` |
| POST | `/api/v1/profile/card-design/photos` (multipart: `side`, `file`) | Bearer | Upload a card photo (private; signed links valid 1 hour) | `src/modules/card-design/` |
| POST | `/api/v1/profile/membership/renew` `{ membershipPeriod? }` | Bearer | Renew the paid card: while it runs only in its last 15 days (once, from the day after it ends); after it ended from today. A membership request (see below) | `src/modules/profile/` |
| GET / DELETE | `/api/v1/profile/membership/request` | Bearer | The membership request waiting for payment (choose / upgrade / renew); only one at a time; DELETE cancels it | `src/modules/profile/` |
| POST | `/api/v1/profile/membership/cancel` `{ confirm: true, reason? }` | Bearer | Cancel the paid membership: back to the Free card at once; kept in the history with a note | `src/modules/profile/` |
| POST | `/api/v1/profile/membership/upgrade` `{ cardType, membershipPeriod? }` | Bearer | A higher card type (e.g. Premium -> VIP), starting today; lower cards refused | `src/modules/profile/` |
| POST | `/api/v1/offers/{id}/claim` | Bearer | Redeem Offer: checks plan and the block after an earlier redemption, returns a one-time `qr` (5 minutes) for the staff to scan | `src/modules/redemptions/` |
| GET | `/api/v1/offers/claims/{idempotencyKey}` | Bearer | What happened to the QR on screen: `pending` / `redeemed` (with the redemption) / `expired` | `src/modules/redemptions/` |
| GET | `/api/v1/profile/card-qr` | Bearer | The member's own QR, as printed on their card | `src/modules/redemptions/` |
| POST | `/api/v1/partner-app/auth/login` · `/refresh` · `/logout` | — | Partner app (partner staff) sign-in: email and password; its own tokens (`partnerAppAuth`) | `src/modules/partner-app/` |
| GET | `/api/v1/partner-app/me` · `/partner-app/branches` | Partner app | The staff member; the branches to choose from | `src/modules/partner-app/` |
| POST | `/api/v1/partner-app/scan` `{ mode: card|app, branchId (card only), qr }` | Partner app | Scan an app QR (one offer) or a card QR (the staff pick from `offers`); every scan is kept | `src/modules/partner-app/` |
| POST | `/api/v1/partner-app/redeem` `{ scanId, offerId? }` | Partner app | Confirm, once per scan; the offer is then blocked for the member (Redemption Rules, 1 month by default) and the member gets a receipt email | `src/modules/partner-app/` |
| POST | `/api/v1/partner-app/scans/{scanId}/cancel` | Partner app | Cancel a scan: frees the QR (one scan at a time per QR; another phone gets `QR_IN_USE` meanwhile) | `src/modules/partner-app/` |
| GET | `/api/v1/partner-app/redemptions?branchId=&page=&pageSize=&dateFrom=&dateTo=` | Partner app | The partner's redemptions with today's totals | `src/modules/partner-app/` |
| GET | `/api/v1/redemptions?page=&pageSize=` | Bearer | The member's redeemed offers, latest first, with `totalSaved` | `src/modules/redemptions/` |
| GET | `/api/v1/offers/{id}/menu?branchId=&page=&pageSize=` | Bearer | The offer page's Menu: the opened offer first, then the same partner's other offers at the same branch | `src/modules/offers/` |
| GET | `/api/v1/partners?categoryId=&search=&page=&pageSize=&lat=&lng=` | Bearer | Active partners (nearest first with lat / lng): category, pictures, nearest branch, offer count | `src/modules/partners/` |
| GET | `/api/v1/partners/{id}?lat=&lng=` | Bearer | One partner (with its menu file) with every open branch (pins, phone numbers, email, opening hours, open now, category) and its offers available now | `src/modules/partners/` |
| GET | `/api/v1/partners/{id}/branches?categoryId=&lat=&lng=&page=&pageSize=` | Bearer | A partner's open branches with their offer counts, in pages (flow: partner → branches); `categoryId` keeps the member's category | `src/modules/partners/` |
| GET | `/api/v1/partners/{id}/offers?branchId=&categoryId=&page=&pageSize=&lat=&lng=` | Bearer | A partner's offers available now, optionally only at one branch or in one category | `src/modules/partners/` |
| GET | `/api/v1/branches?categoryId=&search=&page=&pageSize=&lat=&lng=` | Bearer | Every open branch (e.g. for a map), nearest first with lat / lng | `src/modules/branches/` |
| GET | `/api/v1/branches/{id}?lat=&lng=` | Bearer | The branch's place page in one call: title, pictures, `call` (numbers, email), `menu` (the partner's PDF / picture), `info` (address, pin, directions, numbers, Monday–Sunday hours, open now), `offers` available there and `description` | `src/modules/branches/` |
| GET | `/api/v1/branches/{id}/offers?page=&pageSize=&lat=&lng=` | Bearer | The offers available at a branch now (flow: branch → offers) | `src/modules/branches/` |
| GET / POST | `/api/v1/my-list` | Bearer | My List: the liked offers that are active now (last liked first) / like one `{ offerId }`. Only active categories and offers ever reach the app | `src/modules/offers/` |
| DELETE | `/api/v1/my-list/{offerId}` | Bearer | Remove an offer from My List (kept in the database as removed) | `src/modules/offers/` |
| GET / POST | `/api/v1/my-list/partners` · `/api/v1/my-list/branches` | Bearer | My List for places: the liked partners / branches that are active now (last liked first); like one `{ partnerId }` / `{ branchId }`. Every partner and branch card has `isLiked` | `src/modules/partners/` · `src/modules/branches/` |
| DELETE | `/api/v1/my-list/partners/{partnerId}` · `/my-list/branches/{branchId}` | Bearer | Remove a partner / branch from My List (kept, marked removed) | `src/modules/partners/` · `src/modules/branches/` |
| POST | `/api/v1/app/activity` | Bearer | The member opened a category or a screen (server time; repeats within 10 s dropped) | `src/modules/app/` |
| GET | `/api/v1/subscription-plans` | – | The memberships to buy (paid card types, localized) with prices per period and benefits | `src/app/api/v1/subscription-plans/route.ts` |
| ~~GET~~ | ~~`/api/v1/card-types`~~ | – | Switched off for now (answers `ROUTE_NOT_FOUND`); code kept, see the route file | `src/app/api/v1/card-types/route.ts` |
| POST | `/api/v1/auth/register` | – | Sign up, step 1: name, **email or phone**, password, **cardType** (+ `membershipPeriod` for paid cards) → sends a 6-digit code. No account yet. | `src/app/api/v1/auth/register/route.ts` |
| POST | `/api/v1/auth/register/verify` | – | Sign up, step 2: the code → creates the member **active** with the chosen card (card number, period starting today; no admin approval) and returns tokens + profile. | `src/app/api/v1/auth/register/verify/route.ts` |
| POST | `/api/v1/auth/login` | – | **Email or phone** + password; returns tokens + profile. `mustChangePassword: true` after an admin-issued temporary password. | `src/app/api/v1/auth/login/route.ts` |
| POST | `/api/v1/auth/otp/send` | – | Sign in with a code, step 1: sends a code to the email or phone. Same answer when there's no account. | `src/app/api/v1/auth/otp/send/route.ts` |
| POST | `/api/v1/auth/otp/verify` | – | Sign in with a code, step 2: the code → tokens + profile. | `src/app/api/v1/auth/otp/verify/route.ts` |
| POST | `/api/v1/auth/google` | – | Google Sign-In ID token; signs in, links to the member with the same email, or creates one (`isNewMember`). | `src/app/api/v1/auth/google/route.ts` |
| POST | `/api/v1/auth/apple` | – | Sign in with Apple: `identityToken` + `authorizationCode` (+ `fullName` on the first sign-in). Same matching and answer as Google (Apple ID first, then email, else a new member). | `src/app/api/v1/auth/apple/route.ts` |
| POST | `/api/v1/auth/refresh` | – | Refresh token → new access **and** refresh token (the old one stops working). | `src/app/api/v1/auth/refresh/route.ts` |
| POST | `/api/v1/auth/logout` | – | Signs this device out (revokes its refresh token). | `src/app/api/v1/auth/logout/route.ts` |
| POST | `/api/v1/auth/forgot-password` | – | Sends a 6-digit code to the email or phone. Same answer when there's no account. | `src/app/api/v1/auth/forgot-password/route.ts` |
| POST | `/api/v1/auth/reset-password` | – | Code + new password; signs out every device. | `src/app/api/v1/auth/reset-password/route.ts` |
| POST | `/api/v1/auth/change-password` | Bearer | Current + new password (also replaces a temporary password); signs out other devices. | `src/app/api/v1/auth/change-password/route.ts` |
| GET | `/api/v1/profile` | Bearer | The signed-in member: card number and type, membership period and dates, flags. | `src/app/api/v1/profile/route.ts` |
| POST | `/api/v1/devices/register` | Bearer | Saves this device's FCM token (device from the `X-*` headers). 201 first time, then 200. | `src/app/api/v1/devices/register/route.ts` |
| GET | `/api/v1/devices` | Bearer | The member's devices that can receive notifications (FCM token never returned). | `src/app/api/v1/devices/route.ts` |
| DELETE | `/api/v1/profile` | Bearer | Delete (close) my account: `{ confirm: true, password?, reason? }` (password required when the account has one). Deactivated, never erased; signed out everywhere; email / number free again. | `src/app/api/v1/profile/route.ts` |
| PATCH | `/api/v1/profile` | Bearer | Change name and / or mobile number (Google sign-ups add their number here). | `src/app/api/v1/profile/route.ts` |
| GET | `/api/v1/notifications` | Bearer | The inbox, newest first, in the request's language, with `unreadCount`. | `src/app/api/v1/notifications/route.ts` |
| POST | `/api/v1/notifications/:id/read` | Bearer | Mark one read (e.g. when the push is tapped: its `data.notificationId`). | `src/app/api/v1/notifications/[id]/read/route.ts` |
| POST | `/api/v1/notifications/read-all` | Bearer | Mark all read. | `src/app/api/v1/notifications/read-all/route.ts` |
| GET | `/api/v1/app/version` | – | Call at app start: `updateRequired` / `updateAvailable` / `storeUrl` for this platform + version. | `src/app/api/v1/app/version/route.ts` |
| POST | `/api/v1/app/usage` | Bearer | Time spent in the app: `{ sessionId, startedAt, durationSeconds }`, sent about every minute while open and when the app goes to the background. Shown as "Time on app" in the dashboard. | `src/app/api/v1/app/usage/route.ts` |
| POST | `/api/v1/app/errors` | optional | The app reports a crash or error; stored in `api_error_logs` with the device details. | `src/app/api/v1/app/errors/route.ts` |

**Catalog flow for the app** (only active data is sent; a sub-category's id works on every `/categories/{id}/...` call):

- Category → partners → branches → offers: `GET /categories` → `GET /categories/{id}/partners` → `GET /partners/{id}/branches?categoryId={id}` → `GET /branches/{id}/offers` → `GET /offers/{id}?branchId=`
- Category → sub-category → partners → branches → offers: `GET /categories` (each with `subCategories`, or `GET /categories/{id}/sub-categories`) → `GET /categories/{subId}/partners` → `GET /partners/{id}/branches?categoryId={subId}` → `GET /branches/{id}/offers` → `GET /offers/{id}`
- Each by its own id: `GET /categories/{id}`, `GET /partners/{id}`, `GET /branches/{id}`, `GET /offers/{id}`; everything: `GET /categories`, `/partners`, `/branches`, `/offers`
- Sorting and filters on every list of partners, branches and offers: `sort=default|asc|desc|nearby|popular` (`default` = "Recommended": distance, popularity and the best deals blended; weights in `src/lib/recommend.ts`) (nearby needs `lat` / `lng`), `new=true` (added in the last 30 days), `openNow=true` (open now by the opening hours, Qatar time). Categories: `sort=asc|desc|popular`. Cards carry `isNew` / `isOpenNow`. "Popular" = opens and search hits by all members in the last 90 days, recorded by the server in `member_usage_events` (`src/lib/popularity.ts`); the options are in `src/lib/list-options.ts`.
- `GET /branches/{id}/offers` returns the same place page as `GET /branches/{id}` in `branch` (title, `call`, `menu`, `info`, `description`) with the offers paged in `items`.

Each route file is one line that points at a controller; the work happens in the module:

```
src/modules/auth/
├── auth.controller.ts   ← HTTP in/out for all /auth endpoints
├── auth.service.ts      ← register, login, googleSignIn, refresh, logout, forgot/reset/change password
├── auth.repository.ts   ← SQL: members, member_sessions, member_otps
├── auth.validation.ts   ← request bodies (zod)
├── auth.types.ts
└── auth.emails.ts       ← the one-time-code email (English + Arabic)
src/modules/profile/     ← GET /profile (same 5-file pattern)
src/modules/devices/     ← /devices: FCM registration, device list, sign-out → stop notifications
src/modules/app/         ← /app/version and /app/errors
src/i18n/messages.ts     ← every error message and display label in English and Arabic
src/lib/error-log.ts     ← classifies errors (validation, database, code bug…) and writes api_error_logs
src/lib/app-version.ts   ← minimum / latest app version per platform, APP_UPDATE_REQUIRED
src/app/api/[...path]/   ← unknown paths answer ROUTE_NOT_FOUND in the standard envelope
src/lib/client-info.ts   ← reads the X-App-Version / X-Platform / X-Device-Id headers and the Accept-Language language
src/lib/otp-delivery.ts  ← sends one-time codes by email or SMS (SMS_PROVIDER), masks the address
src/lib/                 ← db, jwt (access tokens), secrets (refresh tokens, reset codes), google, mailer, password, rate-limit
src/middleware/          ← route wrapper (errors → envelope, language), bearer-token auth
src/docs/openapi.ts      ← the OpenAPI spec behind /api/docs — update it with the routes
```

Every response follows the [API standard](../docs/api-standard.md): `{ "success": true, "data": … }`, or `{ "success": false, "message", "code" }`. The app branches on `code`; `message` is already in the app's language.

- **POST / PATCH errors:** HTTP **400**.
- **GET errors:** HTTP **200** with `success: false` and empty `data` (`null` for the profile, `[]` for devices, an empty page for the inbox), so a screen shows its empty state instead of crashing. Check `success`.
- **401** (any method) only for token problems, so the refresh flow keeps working.

## 2a. Language, passwords, app versions, error tracking

- **Statuses:** only `active` members can sign in or stay signed in. The others get their own code at sign-in (HTTP 400) and on every signed-in request (HTTP 401): `ACCOUNT_SUSPENDED`, `ACCOUNT_EXPIRED` (membership ended), `ACCOUNT_DEACTIVATED` (turned off by an admin; keeps their email / number), `ACCOUNT_DELETED` (deleted in the app; email / number free again), `ACCOUNT_NOT_ACTIVE` (older sign-ups without a card). Nothing is ever removed from the database.
- **Card at sign-up:** app sign-ups choose a card type (and a period for paid ones) and are active right away, without admin approval. Google sign-up does the same: a new Google member gets `CARD_TYPE_REQUIRED` until the app sends `cardType`. When in-app payment is added, paid cards activate once the payment succeeds.
- **Email or mobile number:** members sign up and sign in with an email **or** a mobile number. Every auth body takes exactly one of `email` / `phone` (`EMAIL_OR_PHONE_REQUIRED` otherwise). Sign-up sends a 6-digit code to it and creates the account once the code is entered (`register` → `register/verify`). Sign-in works with the password (`login`) **or** a code (`otp/send` → `otp/verify`); forgot password sends a code the same way. Codes: valid 10 minutes, 5 wrong tries, resend after 60 seconds (call the same endpoint again: the new code replaces the old one), at most 5 per hour per address; only an HMAC is stored (`member_otps`). The profile says which are confirmed (`emailVerified`, `phoneVerified`); changing the number in `PATCH /profile` un-confirms it. Members who signed up with a number have `email: null`.
- **SMS:** codes to phone numbers go through `SMS_PROVIDER` (see §5) — Twilio (`SMS_PROVIDER=twilio`). Until it's set up (temporary), codes aren't sent: they're written to the server log — in production too — and the app gets the normal "code sent" answer; read them with `pm2 logs tamelite-mobile-api`. If Twilio refuses a number (invalid, not a mobile, region not allowed) the API answers `OTP_DELIVERY_FAILED` and logs Twilio's error code.
- **Language:** `Accept-Language: ar` makes everything Arabic: error messages (validation messages name the field: `رقم الجوال: قيمة غير صالحة`), card type names, notifications and the display labels in the profile (`statusLabel`, `sourceLabel`, `membership.periodLabel`). Raw values (`status: "active"`) stay the same in both languages for app logic.
- **Strong passwords** for register, reset and change: 8–72 characters with an uppercase letter, a lowercase letter, a number and a symbol, no leading/trailing spaces → `WEAK_PASSWORD` otherwise.
- **Sign-in history:** register / login / code sign-in / Google write a row to `member_sign_ins` (successes and failures) with the email or phone tried, `X-Device-Id`, `X-Platform`, `X-App-Version`, the language, IP and user agent. (The phone model and OS version are no longer collected; older rows keep theirs.)
- **App versions:** set `MIN_APP_VERSION_ANDROID/IOS`. An app below it (by `X-App-Version`) gets `APP_UPDATE_REQUIRED` from every endpoint except `/app/*`, so it shows an update screen instead of crashing on a changed API. `LATEST_APP_VERSION_*` drives the optional "update available".
- **API versions:** the path is the contract. `/api/v1` is never changed in a breaking way (fields are only added). A breaking change goes into `/api/v2/...` (new route files, reusing the v1 modules for what didn't change) while old apps keep calling v1; once all supported apps use v2, raise the minimum app version and retire v1.
- **Activity (dashboard Members list):** "Last active" is updated by every signed-in request and sign-in (`members.last_active_at`, at most once a minute). "Time on app" is the sum of the usage sessions the app reports to `POST /app/usage` (`member_app_sessions`, total in `members.app_time_seconds`). In Flutter: on `AppLifecycleState.resumed` create a `sessionId` (UUID) and note the start; every ~60 s and on `paused`, send the seconds so far. Resending the same values is safe; only the growth counts. Queue failed reports and retry later.
- **Error tracking:** every error response is written to `api_error_logs` with a `category` (`validation`, `business`, `not_found`, `auth`, `rate_limit`, `outdated_app`, `database`, `external_service`, `code_bug`, and `client_crash` / `client_error` from the app), severity, internal detail and stack (never sent to the app), path, API version, member, device, platform, app and OS version, and language. Passwords, tokens and request bodies are never stored. The Dashboard API writes to the same table (`source = 'dashboard_api'`). Useful queries:

```sql
-- what broke today, grouped
SELECT category, code, count(*) FROM api_error_logs WHERE occurred_at > now() - interval '1 day' GROUP BY 1, 2 ORDER BY 3 DESC;
-- server-side bugs and database errors with details
SELECT occurred_at, path, detail, app_version, platform FROM api_error_logs WHERE category IN ('code_bug', 'database') ORDER BY occurred_at DESC;
-- is one app version failing more than the others?
SELECT app_version, count(*) FROM api_error_logs WHERE source <> 'dashboard_api' GROUP BY 1 ORDER BY 2 DESC;
```

## 3. Tokens (for the Flutter app)

- Sign-in (register / login / google) returns `accessToken` (15 min) and `refreshToken` (30 days). Store the refresh token securely (Keychain / Keystore).
- Send `Authorization: Bearer <accessToken>` on signed-in requests.
- On **401 `TOKEN_EXPIRED`**: call `/auth/refresh`, **store the new pair**, retry the request. Every refresh returns a new refresh token; the old one is dead.
- If refresh fails with 401 (`REFRESH_TOKEN_INVALID` / `_EXPIRED` / `_REUSED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DEACTIVATED`): go to the sign-in screen.
- Reusing an already-used refresh token revokes that whole sign-in (it was probably copied). Make sure two parallel requests don't both refresh with the same token.
- Suspending or deactivating a member in the dashboard blocks the app on the next request.
- Mobile tokens don't work on the Dashboard API and vice versa (different secret, issuer and audience).

## 3a. Device headers and push notifications (for the Flutter app)

The app's HTTP interceptor sends these on **every** request (sign-in included):

```
X-App-Version: 2.4.1      the app's version (the API contract version is the /api/v1 in the path)
X-Platform:    android | ios
X-Device-Id:   <id created once per app install, kept in storage>
Accept-Language: en | ar  the app's language: replies use it, and the device keeps it for notifications
```

- They tie each sign-in to its device, and on signed-in requests keep the device's app version, language and last-seen time current (no need to re-register after an app update or a language change).
- `POST /api/v1/devices/register` with `{ "fcmToken": "…" }`: after sign-in, when the app starts signed in, and when Firebase gives a new token (`onTokenRefresh`). Not on every request. `X-Device-Id` and `X-Platform` are required here (`INVALID_DEVICE_HEADERS` otherwise).
- The member always comes from the access token; a user id in the body is ignored.
- One record per member + device. An FCM token belongs to one install: if another member signs in on the same phone and registers, the previous member stops getting notifications there.
- Logout stops notifications to that device; a password reset stops them on all devices; a password change stops them on every device except the one that changed it. Devices register again after the next sign-in.
- Notifications are sent by the **Dashboard API** (see its README, "Push notifications"): automatic ones (card approved, renewed, reminders, expired) and admin messages from the dashboard. Each is also saved in the inbox (`GET /api/v1/notifications`).
- A push carries `data`: `notificationId`, `kind` and `screen` (`membership` or `notifications`); on tap, open that screen and call `POST /notifications/:id/read`.

## 4. What is stored

- `members` — the same members the dashboard manages. App sign-ups have `source = 'mobile_app'`, status `waiting` until they get a card; `google_sub` links a Google account, `apple_sub` an Apple ID (with `apple_refresh_token`, encrypted, revoked at Apple when the account is deleted); `last_login_at`, `password_changed_at`.
- `member_sessions` — one row per signed-in device; only a SHA-256 hash of the refresh token. Rows are revoked (`revoked_at`, `revoked_reason`), never deleted.
- `member_otps` — one-time codes (sign-up, code sign-in, forgot password), stored as an HMAC keyed with `JWT_SECRET`; a pending sign-up's name and password hash wait here until the code is entered. Used / replaced codes are marked, never deleted. (`member_password_resets` holds the codes from before this.)
- `members.email_verified_at` / `phone_verified_at` — when a code sent there was entered. `members.email` is optional: every member has an email or a phone.
- `member_sign_ins` — every sign-in attempt: member, method, success / failure code, device, model, OS and app version, language, IP.
- `api_error_logs` — every error from both APIs and the app (see 2a).
- `member_devices` — one row per member + device (`device_id`, `platform`, `locale`, `app_version`, `fcm_token`, `last_seen_at`; `os_version` is no longer written). Unique per (member, device); an FCM token is active on at most one row. Inactive rows keep `inactive_reason` (`logout`, `signed_out`, `token_moved`), never deleted.

Migrations: [`017_mobile_auth`](../database/migrations/017_mobile_auth/up.sql), [`018_member_devices`](../database/migrations/018_member_devices/up.sql), [`019_device_locale`](../database/migrations/019_device_locale/up.sql), [`021_error_logs_and_sign_ins`](../database/migrations/021_error_logs_and_sign_ins/up.sql).

## 5. Environment variables

See [`.env.example`](.env.example). Key ones:

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | Same database as the Dashboard API |
| `JWT_SECRET` | ≥ 32 random characters, **different** from the Dashboard API's |
| `ACCESS_TOKEN_MINUTES` / `REFRESH_TOKEN_DAYS` | Default 15 / 30 |
| `GOOGLE_CLIENT_IDS` | Your Android, iOS and/or web OAuth client IDs, comma-separated. Empty = Google sign-in off (`GOOGLE_SIGN_IN_DISABLED`) |
| `APPLE_BUNDLE_ID` | The iOS bundle ID Apple identity tokens must be for (`com.sayndtech.temelite`). Empty = Sign in with Apple off (`APPLE_SIGN_IN_DISABLED`) |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY_FILE` (or `APPLE_PRIVATE_KEY`) | The Sign in with Apple key (.p8) from Apple Developer → Keys. Used to exchange the one-time code and to **revoke the member’s Apple access when they delete their account** (an Apple rule; retried every hour if Apple doesn’t answer). Without it, Apple sign-in works but nothing is revoked |
| `SMTP_*`, `MAIL_FROM` | One-time codes by email; same settings as the Dashboard API. In development without SMTP, codes go to the server log |
| `SMS_PROVIDER`, `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | One-time codes by SMS. `twilio` sends through Twilio (below). `webhook` POSTs `{ "to", "message" }` as JSON (Bearer token) to another gateway's adapter. Empty: log in development, unavailable in production |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` or `TWILIO_FROM` | Twilio (Console → Account info). Sender: a Messaging Service SID `MG…` (recommended) or `TWILIO_FROM` (a Twilio number or an approved alphanumeric sender ID). Qatar must be allowed under Messaging → Settings → Geo permissions |
| `SMS_DEFAULT_COUNTRY_CODE` | Country code for numbers saved without one (default `+974`) |
| `API_DOCS` | `on` / `off`; default on except in production |
| `MIN_APP_VERSION_ANDROID` / `_IOS` | Older apps get `APP_UPDATE_REQUIRED`. Empty = no check |
| `LATEST_APP_VERSION_ANDROID` / `_IOS`, `STORE_URL_*` | For `GET /app/version` ("update available", store link) |

## 6. Tests

```bash
# API running with the test stand-ins, then from mobile-api/:
SMTP_HOST=127.0.0.1 SMTP_PORT=2626 SMS_PROVIDER=webhook SMS_WEBHOOK_URL=http://127.0.0.1:2929/sms GOOGLE_JWKS_URL=http://127.0.0.1:2727/certs GOOGLE_CLIENT_IDS=test-client-id MIN_APP_VERSION_ANDROID=1.0.0 npm run dev
API_URL=http://localhost:4100 TEST_SMTP_PORT=2626 TEST_SMS_PORT=2929 TEST_GOOGLE_PORT=2727 TEST_MIN_APP_VERSION=1.0.0 TEST_DATABASE_URL=<DATABASE_URL> npm test
```

The test file starts its own mail catcher and SMS catcher (to read the codes) and a fake Google key server (to sign ID tokens), so no real inbox, SMS account or Google account is needed. `TEST_SMTP_PORT` is required (every test member signs up with an emailed code); without `TEST_SMS_PORT` / `TEST_GOOGLE_PORT` those tests are skipped. The tests create members: use a disposable database.

## 7. Adding endpoints

Follow the 5-file module pattern (`<name>.controller/service/repository/validation/types.ts`), add a one-line `route.ts` under `src/app/api/v1/`, use `publicRoute(...)` or `route(...)` from `src/middleware/route.ts`, describe it in `src/docs/openapi.ts`, and add tests. All routes live under `/api/v1/...`: old app versions stay installed, so breaking changes go to `/api/v2/...`.

**Pages:** every list that can grow takes `page` (from 1) and `pageSize` (10 by default) and answers `{ items, total, page, pageSize, hasMore }`. Short fixed lists (subscription plans, card types, devices, notification settings, recent searches, "for you", the help screen) come whole.

**Nothing empty is sent:** the app follows category → sub-category → partner → branch → offer, and everything hangs on live offers. An offer is sent while it's live; a branch only with a live offer there; a partner only with such a branch; a category or sub-category only with such a branch in it or under it; a popular location or a promotion likewise. The checks run on every request (`BRANCH_HAS_OFFER` / `PARTNER_HAS_BRANCH` in `src/modules/offers/offers.repository.ts`, the category tree in `categories.service.ts`). The one exception: the partner application form lists every active main category.
