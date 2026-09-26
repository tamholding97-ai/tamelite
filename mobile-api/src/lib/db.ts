import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { env } from "@/config/env";

// One pool per process. Kept on globalThis so dev hot reloads don't open new pools.
const globalForDb = globalThis as unknown as { pgPool?: Pool };

function pool(): Pool {
  if (!globalForDb.pgPool) {
    const { DATABASE_URL, DATABASE_SSL } = env();
    globalForDb.pgPool = new Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    globalForDb.pgPool.on("error", (error) => console.error("[db] idle client error", error));
  }
  return globalForDb.pgPool;
}

/** Anything that can run a query: the pool, or a client inside a transaction. */
export type Queryable = Pick<PoolClient, "query">;

export const db = {
  query: (text: string, values?: unknown[]) => pool().query(text, values),
} as unknown as Queryable;

export async function queryRows<T extends QueryResultRow>(text: string, values: unknown[] = [], q: Queryable = db) {
  const { rows } = await q.query<T>(text, values);
  return rows;
}

export async function queryOne<T extends QueryResultRow>(text: string, values: unknown[] = [], q: Queryable = db) {
  const rows = await queryRows<T>(text, values, q);
  return rows[0] ?? null;
}

/** Runs `fn` in a transaction; rolls back if it throws. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Postgres unique_violation, e.g. a duplicate email. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}
