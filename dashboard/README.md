# Dashboard

The web UI for Temelite. Built with Next.js (App Router), React and **JavaScript**. **This app never talks to PostgreSQL.** Its only backend is the Dashboard API.

## Getting started

```bash
cd dashboard
cp .env.example .env.local     # already present with mock mode on
npm install
npm run dev                    # http://localhost:3000  →  redirects to /en/dashboard
```

With `NEXT_PUBLIC_USE_MOCKS=true` the app runs against an in-browser mock of the Dashboard API (`src/lib/mock/`), so every screen works before the backend exists. Sign in with `admin@temelite.com` / `password123`. When `dashboard-api` is running, set `NEXT_PUBLIC_USE_MOCKS=false` and point `NEXT_PUBLIC_API_URL` at it; nothing else changes.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server with Turbopack |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint (next/core-web-vitals) |
| `npm run format` | Prettier + Tailwind class sorting |

### Stack

| Concern | Package |
| --- | --- |
| Framework | `next` 15 (App Router), `react` 19 |
| i18n + RTL | `next-intl` — `/en/...` LTR, `/ar/...` RTL, messages in `messages/*.json` |
| Styling | `tailwindcss` v4 — design tokens live in `src/styles/globals.css`; fonts Nunito Sans + Tajawal (Arabic) |
| Server state | `@tanstack/react-query` |
| Forms + validation | `react-hook-form`, `zod`, `@hookform/resolvers` |
| Charts | `recharts` |
| Icons / toasts | `lucide-react`, `sonner` |
| Utilities | `clsx`, `tailwind-merge`, `class-variance-authority` |

### Screens included

Built from the Urban Point Figma design: grouped, collapsible sidebar; Platform Overview (hero, five KPI cards, growth chart with Users/Revenue toggle, subscriptions donut, recent card requests); Card Requests (status filter). Also working: the **Admin** group (Admins, Roles, Permissions) and General Settings. Other sidebar sections, including Users (app members), show an "isn't available yet" page until their designs are built.

### Permissions

Access follows User → Role → Permissions (root README §11). `GET /api/v1/auth/me` returns the signed-in admin's `permissions` array, and `useAuth().can(key)` checks it:

| Where | Permission |
| --- | --- |
| Admins page / invite / suspend | `users.view` / `users.create` / `users.suspend` |
| Roles page, Permissions page (read-only) | `roles.view` |
| Editing the permission matrix | `roles.manage` |
| Settings page / saving | `settings.view` / `settings.manage` |

Sidebar items declare their `permission` in `components/layout/nav-items.js` and are hidden without it; pages are wrapped in `<RequirePermission>`. This only shapes the UI — the API must enforce the same rules, and answers with `400 PERMISSION_DENIED` (the mock does too). To try another role in mock mode, sign in as any active user from `lib/mock/data.js` with `password123`, e.g. `sara.nasser@temelite.com` (Editor) or `omar.haddad@temelite.com` (Manager).

### Where things live

```
src/
├── app/[locale]/(auth)/login        ← public pages
├── app/[locale]/(dashboard)/...     ← pages behind AuthGuard + AppShell
├── components/ui/                   ← Button, Input, Select, Field, Badge, Panel, Table, Dialog…
├── components/layout/               ← AppShell, Sidebar, Topbar, LanguageSwitcher
├── features/<domain>/               ← components + hooks per domain (auth, overview, users, roles, permissions, settings)
├── services/*.service.js            ← one file per API resource, all via lib/api-client.js
├── lib/api-client.js                ← envelope handling, Accept-Language, bearer token, 401 handling
├── lib/mock/                        ← mock Dashboard API (same contract as the real one)
├── i18n/                            ← next-intl routing, navigation, request config
└── middleware.js                    ← locale detection / redirect
```

RTL is handled with logical Tailwind utilities (`ms-`, `ps-`, `start-`, `text-start`) plus `rtl:` variants for directional icons, so new components should use those instead of `left/right`.

---


## 1. How it works

```
Browser
   │
   ▼
Dashboard (this app)
   │  HTTPS + JSON  (via services/)
   ▼
Dashboard API
   │  SQL
   ▼
PostgreSQL
```

The Dashboard is a pure presentation layer: pages/routing, components, and state. Any data it needs is fetched from the **Dashboard API** through a small service layer — it never queries a database or holds business logic.

## 2. Folder structure

```
dashboard/
├── src/
│   ├── app/          ← Next.js App Router pages/layouts
│   ├── components/   ← shared, reusable UI components (buttons, tables, modals)
│   ├── features/     ← feature-specific UI grouped by domain (e.g. auth, users)
│   ├── hooks/        ← shared React hooks
│   ├── services/     ← one file per API resource; wraps fetch calls to Dashboard API
│   ├── lib/           ← api client, formatting helpers, i18n setup
│   ├── types/         ← local types (shared ones live in packages/types)
│   └── styles/
├── public/
├── messages/
│   ├── en.json
│   └── ar.json
└── package.json
```

A **feature** groups everything the UI needs for one domain:

```
features/<name>/
├── components/    # feature-specific components
├── hooks/         # feature-specific hooks (e.g. useLogin)
└── <name>.types.js (optional, or reuse packages/types)
```

## 3. How to add a new module (example: `auth`)

1. **Create the API client wrapper (once, shared by all features)** — `src/lib/api-client.js`:

   ```js
   const API_URL = process.env.NEXT_PUBLIC_API_URL;

   export async function apiFetch(path, options = {}) {
     const res = await fetch(`${API_URL}${path}`, {
       ...options,
       headers: {
         "Content-Type": "application/json",
         "Accept-Language": getCurrentLocale(),
         ...options.headers,
       },
     });
     const body = await res.json();
     if (!body.success) throw body; // { success: false, message, code }
     return body.data;
   }
   ```

2. **Create the service** — `src/services/auth.service.js` (talks to Dashboard API, nothing else):

   ```js
   import { apiFetch } from "@/lib/api-client";

   export function login(email, password) {
     return apiFetch("/api/v1/auth/login", {
       method: "POST",
       body: JSON.stringify({ email, password }),
     });
   }
   ```

3. **Build the feature UI** — `src/features/auth/`:

   ```
   features/auth/
   ├── components/LoginForm.js
   └── hooks/useLogin.js
   ```

   `useLogin.js` calls `services/auth.service.js` and manages loading/error state; `LoginForm.js` renders the form and calls the hook.

4. **Add the page/route** — `src/app/[locale]/(auth)/login/page.js`, which renders `<LoginForm />`.

5. **Add translations** to `messages/en.json` and `messages/ar.json` (matching keys in both files — RTL is handled automatically for `ar`).

6. **Handle errors by `code`, not by `message`** (per the [API Response Standard](../README.md#25-api-response-standard)) so UI logic doesn't break if wording changes later.

Follow the same steps for any other feature (`users`, `roles`, `settings`, etc.) — create the service, build the feature folder, wire the page, add translations.

## 4. How communication works

- The Dashboard only ever calls the **Dashboard API**, never the Mobile API and never PostgreSQL directly.
- All requests go through `services/*.service.js`, which use the shared `lib/api-client.js` wrapper — this keeps the response envelope (`{success, data}` / `{success:false, message, code}`) handled in one place.
- Auth tokens (once logged in) are attached by `api-client.js`; a `401 TOKEN_EXPIRED` response should redirect to login (the Dashboard, unlike the mobile app, generally re-authenticates rather than silently refreshing — confirm this behavior when the auth module is built).
- Language: the current locale (`en`/`ar`) is sent as `Accept-Language` on every API call, and also drives which `messages/*.json` file and text direction (LTR/RTL) the UI uses.

## 5. Environment variables

```
NEXT_PUBLIC_API_URL=
```

See `.env.example` at the repo root for the full list.
