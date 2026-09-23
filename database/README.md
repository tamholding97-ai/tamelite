# Database

PostgreSQL schema, migrations, and seed data for Temelite. This directory holds no application code — it is version-controlled SQL that both **Dashboard API** and **Mobile API** apply to the same PostgreSQL instance.

---

## 1. How it works

```
Dashboard API ──┐
                ├── PostgreSQL  ◄── migrations/ define the schema
Mobile API ─────┘                  seeds/      populate baseline data
```

- Only the two API apps connect to PostgreSQL (each via its own `DATABASE_URL`). Neither the Dashboard UI nor the Flutter app ever connects here directly.
- The schema is never edited by hand in production — every change is a new, numbered migration committed to this folder and applied through a migration command.
- Migrations run in numeric order and are never edited after they've been applied anywhere (a mistake gets fixed by a **new** migration, not by rewriting an old one).

## 2. Folder structure

```
database/
├── migrations/
│   ├── 001_initial_schema/
│   ├── 002_users/
│   ├── 003_roles/
│   │   ├── up.sql
│   │   └── down.sql
│   └── ...
├── seeds/
│   ├── 001_roles_permissions.sql   ← roles, permissions, default grants (safe to re-run)
│   ├── 002_settings.sql
│   └── demo/                       ← sample data, only with `npm run db:seed:demo`
└── README.md
```

Each migration folder contains:

- `up.sql` — applies the change (create/alter tables, indexes, constraints)
- `down.sql` — reverses it (used for rollback in development)

## 3. How to add a new migration (example: `auth` needs a `refresh_tokens` table)

1. **Create the next numbered folder:**

   ```bash
   mkdir -p database/migrations/004_refresh_tokens
   touch database/migrations/004_refresh_tokens/{up.sql,down.sql}
   ```

2. **Write `up.sql`:**

   ```sql
   CREATE TABLE refresh_tokens (
     id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     token_hash  TEXT NOT NULL,
     expires_at  TIMESTAMPTZ NOT NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
   );

   CREATE INDEX idx_refresh_tokens_user_id ON refresh_tokens(user_id);
   ```

3. **Write `down.sql`:**

   ```sql
   DROP TABLE IF EXISTS refresh_tokens;
   ```

4. **Run the migration** against your local database: `npm run db:migrate` (from the repo root or `dashboard-api/`). The runner is `dashboard-api/scripts/db.mjs`: it applies pending folders in order, each in a transaction, and records them in `schema_migrations`. `npm run db:status` lists them and `npm run db:rollback` runs the latest `down.sql`.

5. **Update the consuming module.** Whichever API owns this table gets the matching repository code — e.g. `mobile-api/src/modules/auth/auth.repository.ts` — see [mobile-api/README.md](../mobile-api/README.md#3-how-to-add-a-new-module-example-auth).

6. **Add a seed if the table needs baseline data** (e.g. default roles/permissions):

   ```bash
   touch database/seeds/002_default_permissions.sql
   ```

## 4. How communication works

- **Who connects:** Only `dashboard-api` and `mobile-api`, each using its own `DATABASE_URL` connection string, each through its own `lib/db.ts` client/pool.
- **Who never connects:** The Dashboard UI and the Flutter app — they only ever talk to their respective API, never to Postgres.
- **Shared schema:** Both APIs can read/write the same tables (e.g. `users`), but each module's repository file is still the single place that writes the SQL for that table — avoid duplicating raw queries for the same table across both APIs; if both need it, keep the SQL shape identical and documented here.
- **Schema changes ship with the feature.** A PR that adds an `auth` module should include the migration it needs in the same change, so the schema and the code that depends on it move together.

## 5. Rules

- Use primary keys and foreign keys on every table.
- Add indexes for columns used in `WHERE`/`JOIN`.
- Use unique constraints where required (e.g. `email`).
- Wrap multi-step writes in a transaction.
- Never modify a production database by hand — always via a migration.
