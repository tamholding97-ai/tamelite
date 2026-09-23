# Mobile API

Backend for the **Flutter** Android/iOS app. Built with Next.js (API routes only — no UI). Separate from the Dashboard API even though it can share the same PostgreSQL database. This is the **only** thing allowed to talk to PostgreSQL on behalf of the mobile app.

---

## 1. How it works

```
Flutter App
      │  HTTPS + JSON
      │  Accept-Language: en | ar
      ▼
Mobile API   (this app)
      │  SQL
      ▼
PostgreSQL
```

Same request lifecycle as the Dashboard API:

```
route.ts (app/api/v1/...)
   → middleware   (auth check, language detection)
   → controller   (parse request, call service, shape response)
   → service      (business logic)
   → repository   (SQL queries against PostgreSQL)
```

Every response follows the standard contract from the root [README.md](../README.md#25-api-response-standard):

```json
{ "success": true, "data": {} }
```
```json
{ "success": false, "message": "Error message", "code": "ERROR_CODE" }
```

## 2. Folder structure

```
mobile-api/
├── src/
│   ├── app/
│   │   └── api/
│   │       └── v1/
│   │           └── <module>/<endpoint>/route.ts   ← thin HTTP entry points
│   ├── modules/
│   │   ├── auth/
│   │   ├── profile/
│   │   ├── users/
│   │   ├── notifications/
│   │   └── settings/
│   ├── lib/            ← db client, jwt helpers, push-notification helpers
│   ├── middleware/      ← auth guard, error handler, language resolver
│   ├── config/
│   └── utils/
├── tests/
└── package.json
```

Each module follows the same 5-file pattern used by the Dashboard API:

```
modules/<name>/
├── <name>.controller.ts
├── <name>.service.ts
├── <name>.repository.ts
├── <name>.validation.ts
└── <name>.types.ts
```

## 3. How to add a new module (example: `auth`)

The Mobile API's `auth` module differs slightly from the Dashboard's because it needs **register**, **login**, and **refresh**.

1. **Create the module folder:**

   ```bash
   mkdir -p src/modules/auth
   touch src/modules/auth/{auth.controller.ts,auth.service.ts,auth.repository.ts,auth.validation.ts,auth.types.ts}
   ```

2. **Repository** — `auth.repository.ts`:

   ```ts
   import { db } from "@/lib/db";

   export async function createUser(email: string, passwordHash: string) {
     const { rows } = await db.query(
       "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email",
       [email, passwordHash]
     );
     return rows[0];
   }

   export async function storeRefreshToken(userId: string, tokenHash: string) {
     await db.query(
       "INSERT INTO refresh_tokens (user_id, token_hash) VALUES ($1, $2)",
       [userId, tokenHash]
     );
   }
   ```

3. **Service** — `auth.service.ts`:

   ```ts
   import { createUser, storeRefreshToken } from "./auth.repository";
   import { hashPassword, signAccessToken, signRefreshToken } from "@/lib/jwt";

   export async function registerUser(email: string, password: string) {
     const user = await createUser(email, await hashPassword(password));
     const accessToken = signAccessToken(user.id);
     const refreshToken = signRefreshToken(user.id);
     await storeRefreshToken(user.id, refreshToken.hash);
     return { user, accessToken, refreshToken: refreshToken.raw };
   }
   ```

4. **Controller** — `auth.controller.ts` (HTTP in/out only, same shape as Dashboard API):

   ```ts
   import { NextRequest, NextResponse } from "next/server";
   import { registerSchema } from "./auth.validation";
   import { registerUser } from "./auth.service";

   export async function register(req: NextRequest) {
     const parsed = registerSchema.safeParse(await req.json());
     if (!parsed.success) {
       return NextResponse.json(
         { success: false, message: "Invalid input", code: "VALIDATION_ERROR" },
         { status: 400 }
       );
     }
     const data = await registerUser(parsed.data.email, parsed.data.password);
     return NextResponse.json({ success: true, data }, { status: 201 });
   }
   ```

5. **Wire the routes:**

   ```
   src/app/api/v1/auth/register/route.ts   → export const POST = register;
   src/app/api/v1/auth/login/route.ts      → export const POST = login;
   src/app/api/v1/auth/refresh/route.ts    → export const POST = refresh;
   ```

6. **Add tests** under `tests/auth/`.

Follow the same pattern for `profile`, `users`, `notifications`, `settings`, or any new module.

## 4. How communication works

- **In:** Only the **Flutter app** calls this API, over HTTPS, sending JSON, a bearer access token (once authenticated), and an `Accept-Language: en` or `Accept-Language: ar` header for localized content.
- **Out:** This API is the only app allowed to open a connection to **PostgreSQL** (via `src/lib/db.ts`, using `DATABASE_URL`). It can use the same database as the Dashboard API, but the Flutter app itself never connects to PostgreSQL directly.
- **Token refresh flow** (see root [README.md §25.5](../README.md#255-401--authentication--token)):

  ```
  Flutter → Mobile API (access token)
  Mobile API → 401 TOKEN_EXPIRED
  Flutter → Mobile API (refresh token)
  Mobile API → new access token
  Flutter → retries original request
  ```

  If the refresh token is also invalid/expired, the mobile app must force a re-login.
- **Versioning:** All routes live under `/api/v1/...`. Because old app versions stay installed on users' phones, breaking changes must go to `/api/v2/...` — never modify `v1` behavior in place.

## 5. Environment variables

```
DATABASE_URL=
JWT_SECRET=
```

See `.env.example` at the repo root for the full list.
