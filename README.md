# TAM Elite

TAM Elite is a membership card programme. Members get a digital card in the mobile app and use it at
partner businesses (restaurants, shops, clinics…) to get discounts. Partner staff confirm each use by
scanning a QR code with the partner app. The TAM Elite team runs everything from the admin dashboard.

This repository holds the **admin dashboard**, the **two APIs** and the **database**. The two Flutter
apps (member app and partner app) are kept in separate repositories and talk to the Mobile API.

---

## Contents

1. [The apps](#1-the-apps)
2. [Folder structure](#2-folder-structure)
3. [Run it locally](#3-run-it-locally)
4. [Commands](#4-commands)
5. [Settings (environment variables)](#5-settings-environment-variables)
6. [What the system does](#6-what-the-system-does)
7. [The hourly background job](#7-the-hourly-background-job)
8. [Sign-in and permissions](#8-sign-in-and-permissions)
9. [English and Arabic](#9-english-and-arabic)
10. [API rules](#10-api-rules)
11. [Security](#11-security)
12. [Testing](#12-testing)
13. [Deploying](#13-deploying)
14. [Git workflow](#14-git-workflow)
15. [Not built yet / known gaps](#15-not-built-yet--known-gaps)
16. [More documentation](#16-more-documentation)

---

## 1. The apps

```
 Admin dashboard (:3000)        Member app (Flutter)     Partner app (Flutter)
          │                              │                        │
          ▼                              └───────────┬────────────┘
 Dashboard API (:4000)                               ▼
          │                                Mobile API (:4100)
          └────────────────┬─────────────────────────┘
                           ▼
                PostgreSQL (one database)
```

| App | What it is | Used by | Local address |
| --- | --- | --- | --- |
| `dashboard` | Next.js admin website (React, JavaScript) | The TAM Elite team | http://localhost:3000 |
| `dashboard-api` | Next.js API (TypeScript) for the dashboard, plus the hourly job | The dashboard | http://localhost:4000 |
| `mobile-api` | Next.js API (TypeScript) for both Flutter apps | Member app, partner app | http://localhost:4100 |
| `database` | PostgreSQL migrations and seeds | Both APIs | — |

**The golden rule:** no app ever connects to the database directly. Every change goes through an API,
which checks who is asking, their permission and the data.

## 2. Folder structure

```
tamelite/
├── dashboard/            admin website
│   ├── src/app/[locale]/(dashboard)/   one folder per page
│   ├── src/features/<feature>/         the page's views, hooks, dialogs
│   ├── src/services/                   calls to the Dashboard API
│   └── messages/en.json, ar.json       all texts, in both languages
├── dashboard-api/        API for the dashboard
│   ├── src/app/api/v1/<route>/         thin route files
│   ├── src/modules/<feature>/          validation, SQL and rules
│   ├── src/lib/                        database, errors, email, push, images…
│   └── tests/                          end-to-end tests
├── mobile-api/           API for the apps (same layout, plus src/docs = Swagger, src/i18n = texts)
├── database/
│   ├── migrations/       001 … 082, each with up.sql and down.sql
│   └── seeds/            roles, permissions, settings, demo data
├── deploy/hostinger/     server setup, deploy script, PM2 and nginx config, guide
├── docs/                 API standard, PDFs (backend review, test workbook, redeem flow)
├── uploads/              public pictures (local development)
└── uploads-private/      members' card photos (never served directly)
```

`packages/` (types, utils, validation) is reserved for shared code and is empty for now.

## 3. Run it locally

You need **Node.js 20.9+** and **PostgreSQL 14+** (or Docker, for `npm run db:up`). Commands are for
PowerShell, from the repository folder.

```powershell
# 1. Install
npm install

# 2. Settings: copy the examples, then fill them in (see section 5)
Copy-Item dashboard\.env.example dashboard\.env.local
Copy-Item dashboard-api\.env.example dashboard-api\.env.local
Copy-Item mobile-api\.env.example mobile-api\.env.local
#   - JWT_SECRET in both API files: two DIFFERENT long random values
#   - DATABASE_URL in both API files: the same database
#   - SEED_ADMIN_PASSWORD in dashboard-api\.env.local
#   - NEXT_PUBLIC_USE_MOCKS=false in dashboard\.env.local

# 3. Database
npm run db:up            # only if you use Docker for PostgreSQL
npm run db:migrate
npm run db:seed          # roles, permissions, settings, the first super admin and admin
npm run db:seed:demo     # optional: demo members, partners, offers

# 4. Start the three apps (each in its own terminal)
npm run dev:api          # http://localhost:4000
npm run dev:mobile       # http://localhost:4100   (API docs: http://localhost:4100/api/docs)
npm run dev:dashboard    # http://localhost:3000
```

Sign in at http://localhost:3000 with `SEED_SUPER_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`.

Without email (SMTP) settings nothing is sent: emails and one-time codes are written to the API's
terminal instead, which is enough for development.

## 4. Commands

| Command | What it does |
| --- | --- |
| `npm run dev:dashboard` / `dev:api` / `dev:mobile` | Start an app in development |
| `npm run build:dashboard` / `build:api` / `build:mobile` | Production build |
| `npm run lint:dashboard` | Check the dashboard code |
| `npm run typecheck:api` / `typecheck:mobile` | TypeScript checks of the APIs |
| `npm run test:mobile` · `npm test -w dashboard-api` | End-to-end tests (section 12) |
| `npm run db:migrate` | Apply new migrations |
| `npm run db:rollback` | Undo the last migration |
| `npm run db:status` | List which migrations have run |
| `npm run db:seed` | Roles, permissions, settings, first admins (safe to run again) |
| `npm run db:seed:demo` / `db:seed:catalog` | Demo data / a catalog of partners and offers |
| `npm run db:up` / `db:down` | Start / stop PostgreSQL in Docker |

## 5. Settings (environment variables)

Each app has a `.env.example` that explains every setting. Copy it to `.env.local` (development) or
`.env.production` (server). **These files hold secrets: they are git-ignored, never commit them or
share them in chat.**

The ones that matter most:

| Setting | App | What it does |
| --- | --- | --- |
| `DATABASE_URL` | both APIs | The one PostgreSQL database |
| `JWT_SECRET` | both APIs | Signs sign-in tokens. **Different value in each API** |
| `CORS_ORIGINS` | both APIs | Websites allowed to call the API |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | both APIs | Sending email. Empty = written to the log |
| `UPLOADS_DIR`, `PRIVATE_UPLOADS_DIR`, `MEDIA_BASE_URL` | both APIs | Where pictures are saved and served from. **Same values in both** |
| `MEMBER_QR_BASE_URL` | both APIs | The member card's QR address. **Same value in both** |
| `FIREBASE_SERVICE_ACCOUNT_FILE` | dashboard-api | Push notifications. Empty = no push (the in-app inbox still works) |
| `MEMBERSHIP_JOBS` | dashboard-api | The hourly job, `on` / `off` (section 7) |
| `ACTIVITY_RETENTION_DAYS` | dashboard-api | Delete old app activity after this many days (0 = keep) |
| `SEED_*` | dashboard-api | The first admins created by `db:seed` |
| `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS` | mobile-api | App sign-in: 15 minutes / 7 days |
| `GOOGLE_CLIENT_IDS` | mobile-api | Google sign-in. Empty = off |
| `APPLE_BUNDLE_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY_FILE` | mobile-api | Sign in with Apple (required by Apple next to Google). The key (.p8) is a secret: keep it outside the code folder |
| `SMS_PROVIDER` (+ Brevo / Twilio keys) | mobile-api | Codes by SMS |
| `TWO_FACTOR_ENCRYPTION_KEY` | mobile-api | Protects members' two-step verification. **Back it up: if lost, every member's 2FA stops working** |
| `PAYMENTS_ENABLED` | mobile-api | `false` until a payment gateway is connected |
| `SUPPORT_TICKETS_ENABLED` | mobile-api | `false` until the app has the ticket screens |
| `NEXT_PUBLIC_API_URL` | dashboard | The Dashboard API's address |
| `NEXT_PUBLIC_USE_MOCKS` | dashboard | `true` = fake data in the browser, no API needed. Use `false` |

## 6. What the system does

| Area | Dashboard pages | What happens |
| --- | --- | --- |
| **Members and cards** | Card Requests, Members, Card Types, Periods, Subscription Plans, Card Design | Members request a card in the app (or an admin adds one). Approving creates the member with a one-time temporary password, emails it and notifies the app. Free cards never end; paid cards run for a period (1 month, 3 months, 1 year, lifetime). Every period is kept as history |
| **What members browse** | Categories, Sub-categories, Trending, Partners, Partner Applications, Offers, Partner Promotions, Popular Locations | Partners with branches and offers per card type. Branches and partners switch themselves off when they have no live offer and back on when one starts. No duplicate names (any case or spacing) |
| **Using the card** | Redemptions, Redemption Rules | The member shows a QR (valid 5 minutes), partner staff scan it in the partner app and confirm. The member gets a receipt email and the offer is blocked for a while (per card type, 1 month by default). Every scan is recorded |
| **Talking to members** | Notifications, Feedback, Help & Support | Push + in-app inbox + optional email, to everyone, a card type, one member or a smart group. Feedback from the app. Help articles and contact details |
| **Running the system** | Overview, Reports, Admins, Roles, Permissions, Settings, App Versions, Error Logs | Numbers and charts, CSV exports, admin accounts and what each role may do, forcing app updates, every error in one place |
| **Later phases** | Certificates, Campaigns, Payments, Integrations, User Tracking | "Coming soon" pages |

The full description of every page, button and status is in the user guide (section 16).

## 7. The hourly background job

Runs inside the Dashboard API (started in `dashboard-api/src/instrumentation.ts`): 15 seconds after the
API starts, then every hour. It is safe to run any number of times. Each run:

1. **Ended memberships:** paid cards past their end date go back to the Free card (or `expired` if there
   is no Free card type).
2. **Renewal reminders:** 15 days before the end and on the last day (push, inbox, email), once each.
3. **Offers, branches, partners:** ended offers become inactive; branches and partners switch off / on
   with their offers.
4. **Promotions:** past their end date become inactive.
5. **Offer alerts:** "expiring savings" and "new deals" for members.
6. **Push retries:** failed pushes are sent again.
7. **Clean-up:** old app activity is deleted when `ACTIVITY_RETENTION_DAYS` is set.

To run it from outside instead (cron), set `MEMBERSHIP_JOBS=off` and call `POST /api/v1/jobs/membership`.

## 8. Sign-in and permissions

| Who | Signs in with | How long |
| --- | --- | --- |
| **Admins** (dashboard) | Email + password. New admins are invited by email | 8 hours, then sign in again |
| **Members** (member app) | Email or mobile + password, a one-time code, Google, or Apple (iPhone); optional two-step verification | 15-minute access token, renewed with a 7-day refresh token |
| **Partner staff** (partner app) | Email + password (accounts made by admins per partner) | Same as members |

- **Permissions:** each admin has a role (Super Admin, Admin, or custom) and each role has permission keys
  (`members.manage`, `offers.manage`, …). They are checked on the server for every request, not just
  hidden in the menu.
- **Sensitive changes ask for the password again:** App Versions, the Contact Support box, deleting help
  articles. Five wrong tries lock it for 15 minutes.
- **Stolen app sessions:** refresh tokens change on every use; reusing an old one signs that device out.

## 9. English and Arabic

- **Dashboard:** every text is in `dashboard/messages/en.json` and `ar.json` (same keys in both). Arabic
  turns the layout right-to-left. Add every new text to both files.
- **Data members see:** stored in both languages (`name_en`, `name_ar`…).
- **Mobile API:** answers in the language of the `Accept-Language` header (texts in
  `mobile-api/src/i18n/messages.ts`). Push and emails go out in the member's language.

## 10. API rules

- All routes are under **`/api/v1`**.
- **Every answer has the same shape:**
  `{ "success": true, "data": … }` or `{ "success": false, "message": "…", "code": "SOME_CODE" }`.
- `400` for normal errors (validation, not found, not allowed…), `401` only for sign-in / token
  problems. **Apps decide by `code`, never by `message`.**
- The full contract, with examples: **[docs/api-standard.md](docs/api-standard.md)**.
- The Mobile API has interactive docs for the Flutter developers at `/api/docs` (outside production).
- Every error is saved in the database and shown on the **Error Logs** page.

## 11. Security

- Passwords stored only as bcrypt hashes; strong passwords required.
- Separate token secrets for the two APIs: a dashboard token can't be used on the Mobile API.
- Permissions checked on the server for every request.
- Every input validated (zod); SQL always parameterised; database `CHECK` rules on every status.
- Request limits per admin, per member, on sign-in and codes, and in nginx.
- Secure HTTP headers (no framing, no sniffing, strict content policy, HTTPS only in production).
- Pictures checked, resized and re-saved; members' photos private, behind expiring links.
- Records are marked deleted / removed instead of erased where the history matters.
- A database backup before every deploy.

## 12. Testing

End-to-end tests call a **running** API and create data, so use a **test database**, not a real one.

| Suite | Tests | Run |
| --- | --- | --- |
| Dashboard API | 83 | `$env:API_URL="http://localhost:4000"; $env:TEST_PASSWORD="<SEED_ADMIN_PASSWORD>"; npm test -w dashboard-api` |
| Mobile API | 69 | Start the API with `CATALOG_CACHE_SECONDS=0`, then `$env:API_URL="http://localhost:4100"; npm run test:mobile` |

How to set each one up is at the top of each test file (`tests/api.e2e.test.mjs`).

Before every commit: `npm run typecheck:api`, `npm run typecheck:mobile`, `npm run lint:dashboard`.

## 13. Deploying

Production is **one Hostinger VPS** with nginx (HTTPS), PM2 (keeps the three apps running) and
PostgreSQL. The step-by-step guide is **[deploy/hostinger/README.md](deploy/hostinger/README.md)**.

| Address | Goes to |
| --- | --- |
| `admin.<domain>` | Dashboard |
| `api.<domain>` | Dashboard API (and the pictures at `/media`) |
| `mobile-api.<domain>` | Mobile API |
| `app.<domain>` | The member app's web version |

**To update the live server** (on the VPS, as the `tamelite` user, in the code folder):

```bash
bash deploy/hostinger/deploy.sh
```

It stops at the first error and, in order: pulls `main`, installs, **backs up the database** (kept 14
days), runs new migrations, builds the three apps and restarts them. If a build fails the old version
keeps running, but migrations have already run, so write migrations the old code can live with (add
columns; don't rename or drop in the same release).

## 14. Git workflow

- Work and commit on **`dev`**. **`main`** is what's deployed.
- Merge `dev` into `main` in a temporary folder, **never** with `git checkout main` in the project folder
  (switching branches there breaks the running dev servers):

```powershell
git worktree add ..\tamelite-main main
git -C ..\tamelite-main merge dev
git -C ..\tamelite-main push origin main
git worktree remove ..\tamelite-main
```

- Then deploy (section 13).
- **Database changes are always a new migration** (`database/migrations/083_<name>/up.sql` and
  `down.sql`). Never edit a migration that has already run on the server.

**Adding a feature, in short:** migration → API module and route (with its permission) → dashboard
service, page, menu item and texts in both languages → tests. Step-by-step guides are in each app's
README (section 16).

## 15. Not built yet / known gaps

| Item | State |
| --- | --- |
| **Online payments** | Not connected. Paid cards in the app are refused (`PAYMENT_UNAVAILABLE`); paid cards are given by approving card requests. Revenue figures stay empty until payments run |
| **Coming-soon pages** | Certificates, Campaigns, Payments, Integrations, User Tracking |
| **Support tickets** | Built, switched off until the app has the screens |
| **Session timeout setting** | Saved in Settings but not applied: admin sign-in always lasts 8 hours |
| **Two-step verification for admins** | Not built (members have it) |
| **Audit log** | Not built (only App Versions and Contact Support keep a change history) |
| **Automatic checks (CI)** | None yet: run type checks, lint and tests by hand |
| **Several servers** | Request limits are kept in memory: fine for one server; several would need Redis or the database |

## 16. More documentation

| Document | For |
| --- | --- |
| [dashboard/README.md](dashboard/README.md) | Dashboard: structure, permissions, adding a page |
| [dashboard-api/README.md](dashboard-api/README.md) | Dashboard API: endpoints, adding a module, settings |
| [mobile-api/README.md](mobile-api/README.md) | Mobile API: endpoints, tokens, device headers, push, for the Flutter developers |
| [database/README.md](database/README.md) | Migrations and their rules |
| [deploy/hostinger/README.md](deploy/hostinger/README.md) | Putting it live on the VPS |
| [docs/api-standard.md](docs/api-standard.md) | The API response and error contract |
| **TAM Elite — How the Dashboard and the App Work** (Claude Doc) | Users: every page, button and status |
| **TAM Elite — Developer Guide** (Claude Doc) | Developers: architecture, rules, statuses, modules |
