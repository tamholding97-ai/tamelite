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
| POST | `/api/v1/auth/register` | – | Sign up (name, email, phone, password); returns tokens + profile. Member starts as `waiting` (no card yet). | `src/app/api/v1/auth/register/route.ts` |
| POST | `/api/v1/auth/login` | – | Email + password; returns tokens + profile. `mustChangePassword: true` after an admin-issued temporary password. | `src/app/api/v1/auth/login/route.ts` |
| POST | `/api/v1/auth/google` | – | Google Sign-In ID token; signs in, links to the member with the same email, or creates one (`isNewMember`). | `src/app/api/v1/auth/google/route.ts` |
| POST | `/api/v1/auth/refresh` | – | Refresh token → new access **and** refresh token (the old one stops working). | `src/app/api/v1/auth/refresh/route.ts` |
| POST | `/api/v1/auth/logout` | – | Signs this device out (revokes its refresh token). | `src/app/api/v1/auth/logout/route.ts` |
| POST | `/api/v1/auth/forgot-password` | – | Emails a 6-digit code, valid 15 minutes. Same answer for unknown emails. | `src/app/api/v1/auth/forgot-password/route.ts` |
| POST | `/api/v1/auth/reset-password` | – | Code + new password; signs out every device. | `src/app/api/v1/auth/reset-password/route.ts` |
| POST | `/api/v1/auth/change-password` | Bearer | Current + new password (also replaces a temporary password); signs out other devices. | `src/app/api/v1/auth/change-password/route.ts` |
| GET | `/api/v1/profile` | Bearer | The signed-in member: card number and type, membership period and dates, flags. | `src/app/api/v1/profile/route.ts` |
| POST | `/api/v1/devices/register` | Bearer | Saves this device's FCM token (device from the `X-*` headers). 201 first time, then 200. | `src/app/api/v1/devices/register/route.ts` |
| GET | `/api/v1/devices` | Bearer | The member's devices that can receive notifications (FCM token never returned). | `src/app/api/v1/devices/route.ts` |
| PATCH | `/api/v1/profile` | Bearer | Change name and / or mobile number (Google sign-ups add their number here). | `src/app/api/v1/profile/route.ts` |
| GET | `/api/v1/notifications` | Bearer | The inbox, newest first, in the request's language, with `unreadCount`. | `src/app/api/v1/notifications/route.ts` |
| POST | `/api/v1/notifications/:id/read` | Bearer | Mark one read (e.g. when the push is tapped: its `data.notificationId`). | `src/app/api/v1/notifications/[id]/read/route.ts` |
| POST | `/api/v1/notifications/read-all` | Bearer | Mark all read. | `src/app/api/v1/notifications/read-all/route.ts` |
| GET | `/api/v1/app/version` | – | Call at app start: `updateRequired` / `updateAvailable` / `storeUrl` for this platform + version. | `src/app/api/v1/app/version/route.ts` |
| POST | `/api/v1/app/usage` | Bearer | Time spent in the app: `{ sessionId, startedAt, durationSeconds }`, sent about every minute while open and when the app goes to the background. Shown as "Time on app" in the dashboard. | `src/app/api/v1/app/usage/route.ts` |
| POST | `/api/v1/app/errors` | optional | The app reports a crash or error; stored in `api_error_logs` with the device details. | `src/app/api/v1/app/errors/route.ts` |

Each route file is one line that points at a controller; the work happens in the module:

```
src/modules/auth/
├── auth.controller.ts   ← HTTP in/out for all /auth endpoints
├── auth.service.ts      ← register, login, googleSignIn, refresh, logout, forgot/reset/change password
├── auth.repository.ts   ← SQL: members, member_sessions, member_password_resets
├── auth.validation.ts   ← request bodies (zod)
├── auth.types.ts
└── auth.emails.ts       ← the reset-code email (English + Arabic)
src/modules/profile/     ← GET /profile (same 5-file pattern)
src/modules/devices/     ← /devices: FCM registration, device list, sign-out → stop notifications
src/modules/app/         ← /app/version and /app/errors
src/i18n/messages.ts     ← every error message and display label in English and Arabic
src/lib/error-log.ts     ← classifies errors (validation, database, code bug…) and writes api_error_logs
src/lib/app-version.ts   ← minimum / latest app version per platform, APP_UPDATE_REQUIRED
src/app/api/[...path]/   ← unknown paths answer ROUTE_NOT_FOUND in the standard envelope
src/lib/client-info.ts   ← reads the X-App-Version / X-Platform / X-Device-Id / X-Locale headers
src/lib/                 ← db, jwt (access tokens), secrets (refresh tokens, reset codes), google, mailer, password, rate-limit
src/middleware/          ← route wrapper (errors → envelope, language), bearer-token auth
src/docs/openapi.ts      ← the OpenAPI spec behind /api/docs — update it with the routes
```

Every response follows the root [README §25](../README.md#25-api-response-standard): `{ "success": true, "data": … }`, or `{ "success": false, "message", "code" }`. The app branches on `code`; `message` is already in the app's language.

- **POST / PATCH errors:** HTTP **400**.
- **GET errors:** HTTP **200** with `success: false` and empty `data` (`null` for the profile, `[]` for devices, an empty page for the inbox), so a screen shows its empty state instead of crashing. Check `success`.
- **401** (any method) only for token problems, so the refresh flow keeps working.

## 2a. Language, passwords, app versions, error tracking

- **Language:** `X-Locale: ar` (or `Accept-Language`) makes everything Arabic: error messages (validation messages name the field: `رقم الجوال: قيمة غير صالحة`), card type names, notifications and the display labels in the profile (`statusLabel`, `sourceLabel`, `membership.periodLabel`). Raw values (`status: "active"`) stay the same in both languages for app logic.
- **Strong passwords** for register, reset and change: 8–72 characters with an uppercase letter, a lowercase letter, a number and a symbol, no leading/trailing spaces → `WEAK_PASSWORD` otherwise.
- **Sign-in history:** register / login / Google write a row to `member_sign_ins` (successes and failures) with `X-Device-Id`, `X-Platform`, `X-App-Version`, `X-Locale`, IP, user agent and, from the body, `deviceModel` and `osVersion` (send them from `device_info_plus`).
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
X-Locale:      en | ar    the app's language: replies use it, and the device keeps it for notifications
```

- They tie each sign-in to its device, and on signed-in requests keep the device's app version, language and last-seen time current (no need to re-register after an app update or a language change).
- `X-Locale` also sets the reply language (card type names); it wins over `Accept-Language`, which still works.
- `POST /api/v1/devices/register` with `{ "fcmToken": "…" }`: after sign-in, when the app starts signed in, and when Firebase gives a new token (`onTokenRefresh`). Not on every request. `X-Device-Id` and `X-Platform` are required here (`INVALID_DEVICE_HEADERS` otherwise).
- The member always comes from the access token; a user id in the body is ignored.
- One record per member + device. An FCM token belongs to one install: if another member signs in on the same phone and registers, the previous member stops getting notifications there.
- Logout stops notifications to that device; a password reset stops them on all devices; a password change stops them on every device except the one that changed it. Devices register again after the next sign-in.
- Notifications are sent by the **Dashboard API** (see its README, "Push notifications"): automatic ones (card approved, renewed, reminders, expired) and admin messages from the dashboard. Each is also saved in the inbox (`GET /api/v1/notifications`).
- A push carries `data`: `notificationId`, `kind` and `screen` (`membership` or `notifications`); on tap, open that screen and call `POST /notifications/:id/read`.

## 4. What is stored

- `members` — the same members the dashboard manages. App sign-ups have `source = 'mobile_app'`, status `waiting` until they get a card; `google_sub` links a Google account; `last_login_at`, `password_changed_at`.
- `member_sessions` — one row per signed-in device; only a SHA-256 hash of the refresh token. Rows are revoked (`revoked_at`, `revoked_reason`), never deleted.
- `member_password_resets` — reset codes, stored as an HMAC keyed with `JWT_SECRET`; used / replaced codes are marked, never deleted.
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
| `SMTP_*`, `MAIL_FROM` | For forgot-password codes; same settings as the Dashboard API |
| `API_DOCS` | `on` / `off`; default on except in production |
| `MIN_APP_VERSION_ANDROID` / `_IOS` | Older apps get `APP_UPDATE_REQUIRED`. Empty = no check |
| `LATEST_APP_VERSION_ANDROID` / `_IOS`, `STORE_URL_*` | For `GET /app/version` ("update available", store link) |

## 6. Tests

```bash
# API running with the test stand-ins, then from mobile-api/:
SMTP_HOST=127.0.0.1 SMTP_PORT=2626 GOOGLE_JWKS_URL=http://127.0.0.1:2727/certs GOOGLE_CLIENT_IDS=test-client-id MIN_APP_VERSION_ANDROID=1.0.0 npm run dev
API_URL=http://localhost:4100 TEST_SMTP_PORT=2626 TEST_GOOGLE_PORT=2727 TEST_MIN_APP_VERSION=1.0.0 TEST_DATABASE_URL=<DATABASE_URL> npm test
```

The test file starts its own mail catcher (to read reset codes) and a fake Google key server (to sign ID tokens), so no real inbox or Google account is needed. Without `TEST_SMTP_PORT` / `TEST_GOOGLE_PORT` those tests are skipped. The tests create members: use a disposable database.

## 7. Adding endpoints

Follow the 5-file module pattern (`<name>.controller/service/repository/validation/types.ts`), add a one-line `route.ts` under `src/app/api/v1/`, use `publicRoute(...)` or `route(...)` from `src/middleware/route.ts`, describe it in `src/docs/openapi.ts`, and add tests. All routes live under `/api/v1/...`: old app versions stay installed, so breaking changes go to `/api/v2/...`.
