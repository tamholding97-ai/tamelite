# Dashboard API

Backend for the **Dashboard** app. Built with Next.js (API routes only — no UI). This is the **only** thing allowed to talk to PostgreSQL on behalf of the dashboard.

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

Every HTTP route lives under `src/app/api/v1/...` (Next.js route handlers). A route handler does **no logic itself** — it just parses the request and delegates to a **module**. All business logic, validation, and database access lives inside `src/modules/<name>/`.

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
