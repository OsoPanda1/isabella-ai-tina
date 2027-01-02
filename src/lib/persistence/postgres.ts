/**
 * PostgreSQL Persistence Manager (src/lib/persistence/postgres.ts)
 * -------------------------------------------------------------
 * Provides connection pooling, migration runner, and health checks
 * for PostgreSQL / Neon / Supabase database authorities.
 */
import pg, { type QueryResultRow } from "pg";
import { config } from "../config";

let pool: pg.Pool | null = null;
let billingWorkerPool: pg.Pool | null = null;

export function getPgPool(): pg.Pool | null {
  if (pool) return pool;
  const connectionString = config().DATABASE_URL;
  if (!connectionString) return null;

  try {
    pool = new pg.Pool({
      connectionString,
      ssl:
        connectionString.includes("sslmode=require") ||
        connectionString.includes("neon.tech") ||
        connectionString.includes("supabase.co")
          ? { rejectUnauthorized: true }
          : undefined,
      max: 10,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      statement_timeout: 15000,
      query_timeout: 15000,
    });
    pool.on("error", () => {
      console.error("[Postgres] Idle client error; connection will be replaced.");
    });
    return pool;
  } catch (err) {
    console.error("[Postgres] Failed to initialize pool:", err);
    return null;
  }
}

/**
 * Dedicated worker connection for cross-tenant renewal queue processing.
 * The login used by BILLING_WORKER_DATABASE_URL must be a member of the
 * restricted NOLOGIN role isabella_billing_worker. Callers must SET LOCAL ROLE
 * within a transaction. The normal application pool must not have this grant.
 */
export function getBillingWorkerPool(): pg.Pool | null {
  if (billingWorkerPool) return billingWorkerPool;
  const connectionString = config().BILLING_WORKER_DATABASE_URL;
  if (!connectionString) return null;
  try {
    billingWorkerPool = new pg.Pool({
      connectionString,
      ssl:
        connectionString.includes("sslmode=require") ||
        connectionString.includes("neon.tech") ||
        connectionString.includes("supabase.co")
          ? { rejectUnauthorized: true }
          : undefined,
      max: 2,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      statement_timeout: 10000,
      query_timeout: 10000,
      application_name: "isabella-billing-worker",
    });
    billingWorkerPool.on("error", () => {
      console.error("[Postgres] Billing worker connection error; connection will be replaced.");
    });
    return billingWorkerPool;
  } catch (err) {
    console.error("[Postgres] Failed to initialize restricted billing worker pool.");
    return null;
  }
}

/**
 * Consulta parametrizada. Devuelve las filas; lanza si el pool no está
 * disponible (fail-closed: nunca degrada a un fallback en memoria).
 */
export async function pgQuery<T extends QueryResultRow = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const p = getPgPool();
  if (!p) throw new Error("PostgreSQL unavailable");

  const result = await p.query<T>(text, params);
  return result.rows;
}

/**
 * Ejecución parametrizada (INSERT/UPDATE/DELETE). Devuelve el número de
 * filas afectadas; lanza si el pool no está disponible.
 */
export async function pgExecute(text: string, params?: unknown[]): Promise<{ rowCount: number }> {
  const p = getPgPool();
  if (!p) throw new Error("PostgreSQL unavailable");

  const result = await p.query(text, params);
  return { rowCount: result.rowCount ?? 0 };
}

/**
 * Verifies that the isolated worker URL can assume the restricted role and access
 * only the subscription/renewal queue tables needed by the daily notice worker.
 */
export async function verifyBillingWorkerAuthority(): Promise<boolean> {
  const p = getBillingWorkerPool();
  if (!p) return false;
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE isabella_billing_worker");
    const who = await client.query<{ role_name: string }>("SELECT current_user AS role_name");
    if (who.rows[0]?.role_name !== "isabella_billing_worker") {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query("SELECT 1 FROM isabella_subscriptions LIMIT 0");
    await client.query("SELECT 1 FROM isabella_billing_renewal_notices LIMIT 0");
    await client.query("ROLLBACK");
    return true;
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    return false;
  } finally {
    client.release();
  }
}

export async function runPostgresMigration(sql: string): Promise<boolean> {
  const p = getPgPool();
  if (!p) return false;
  try {
    const client = await p.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("[Postgres] Migration error:", err);
    return false;
  }
}

export async function pgHealthCheck(): Promise<{
  ok: boolean;
  latencyMs?: number;
  error?: string;
}> {
  const p = getPgPool();
  if (!p) {
    return { ok: false, error: "DATABASE_URL_NOT_CONFIGURED" };
  }
  const start = Date.now();
  try {
    const res = await p.query("SELECT 1 as alive");
    return { ok: res.rows.length > 0, latencyMs: Date.now() - start };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - start, error: String(err) };
  }
}

export default { getPgPool, getBillingWorkerPool, verifyBillingWorkerAuthority, runPostgresMigration, pgHealthCheck };
