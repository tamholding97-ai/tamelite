# Dashboard

The web UI for Temelite. Built with Next.js, TypeScript, and React. **This app never talks to PostgreSQL.** Its only backend is the Dashboard API.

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
└── <name>.types.ts (optional, or reuse packages/types)
```

## 3. How to add a new module (example: `auth`)

1. **Create the API client wrapper (once, shared by all features)** — `src/lib/api-client.ts`:

   ```ts
   const API_URL = process.env.NEXT_PUBLIC_API_URL;

   export async function apiFetch(path: string, options: RequestInit = {}) {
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

2. **Create the service** — `src/services/auth.service.ts` (talks to Dashboard API, nothing else):

   ```ts
   import { apiFetch } from "@/lib/api-client";

   export function login(email: string, password: string) {
     return apiFetch("/api/v1/auth/login", {
       method: "POST",
       body: JSON.stringify({ email, password }),
     });
   }
   ```

3. **Build the feature UI** — `src/features/auth/`:

   ```
   features/auth/
   ├── components/LoginForm.tsx
   └── hooks/useLogin.ts
   ```

   `useLogin.ts` calls `services/auth.service.ts` and manages loading/error state; `LoginForm.tsx` renders the form and calls the hook.

4. **Add the page/route** — `src/app/(auth)/login/page.tsx`, which renders `<LoginForm />`.

5. **Add translations** to `messages/en.json` and `messages/ar.json` (matching keys in both files — RTL is handled automatically for `ar`).

6. **Handle errors by `code`, not by `message`** (per the [API Response Standard](../README.md#25-api-response-standard)) so UI logic doesn't break if wording changes later.

Follow the same steps for any other feature (`users`, `roles`, `settings`, etc.) — create the service, build the feature folder, wire the page, add translations.

## 4. How communication works

- The Dashboard only ever calls the **Dashboard API**, never the Mobile API and never PostgreSQL directly.
- All requests go through `services/*.service.ts`, which use the shared `lib/api-client.ts` wrapper — this keeps the response envelope (`{success, data}` / `{success:false, message, code}`) handled in one place.
- Auth tokens (once logged in) are attached by `api-client.ts`; a `401 TOKEN_EXPIRED` response should redirect to login (the Dashboard, unlike the mobile app, generally re-authenticates rather than silently refreshing — confirm this behavior when the auth module is built).
- Language: the current locale (`en`/`ar`) is sent as `Accept-Language` on every API call, and also drives which `messages/*.json` file and text direction (LTR/RTL) the UI uses.

## 5. Environment variables

```
NEXT_PUBLIC_API_URL=
```

See `.env.example` at the repo root for the full list.
