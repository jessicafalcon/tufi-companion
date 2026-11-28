// Helper for tests that need a real Postgres. They run only when TEST_DATABASE_URL
// is set and the database answers; otherwise they are skipped, so `npm run check`
// passes on a machine with no database.
//
// The events table is append-only, so tests never clean up. Each test uses fresh
// random ids, which keeps tests independent of each other and of earlier runs.
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { Database } from "../event-store";

const url = process.env.TEST_DATABASE_URL;
const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

export type TestDatabase = { sql: postgres.Sql; database: Database };

let client: postgres.Sql | undefined;

const opened = (sql: postgres.Sql): TestDatabase => ({ sql, database: drizzle(sql) as Database });

/**
 * Connects and applies the migrations. Returns null when there is no test database.
 * A skipped `describe` still runs its body, so tests take `database` with `test?.database as Database`
 * and only use it inside `it`.
 */
export async function openTestDatabase(): Promise<TestDatabase | null> {
  if (!url) return null;
  if (client) return opened(client);
  // Test files run in parallel. A single-connection client takes a session lock,
  // so only one of them applies the migrations at a time.
  const migrator = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 3 });
  try {
    await migrator`select pg_advisory_lock(7203)`;
    await migrate(drizzle(migrator), { migrationsFolder });
  } catch (error) {
    if (isUnreachable(error)) return null;
    throw error;
  } finally {
    await migrator.end({ timeout: 1 }).catch(() => {});
  }
  const candidate = postgres(url, { max: 4, onnotice: () => {} });
  client = candidate;
  return opened(client);
}

export async function closeTestDatabase(): Promise<void> {
  await client?.end();
  client = undefined;
}

function isUnreachable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code ?? "";
  return ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "CONNECT_TIMEOUT", "EHOSTUNREACH"].includes(code);
}

// --- A database of its own for the reset -----------------------------------------------------

/**
 * The reset empties whole tables, so its test cannot share the test database with the other
 * test files, which run beside it and never clean up. It gets a second database, named after
 * the first with `_reset` added, created on first use. Returns null when there is no test database.
 */
export async function openResetTestDatabase(): Promise<(TestDatabase & { url: string; close: () => Promise<void> }) | null> {
  if (!url) return null;
  const target = new URL(url);
  const name = `${decodeURIComponent(target.pathname.slice(1))}_reset`;
  target.pathname = `/${name}`;
  const admin = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 3 });
  try {
    const [found] = await admin`select 1 from pg_database where datname = ${name}`;
    if (!found) await admin.unsafe(`create database "${name.replaceAll('"', '""')}"`);
  } catch (error) {
    if (isUnreachable(error)) return null;
    throw error;
  } finally {
    await admin.end({ timeout: 1 }).catch(() => {});
  }
  const sql = postgres(target.href, { max: 8, onnotice: () => {} });
  await migrate(drizzle(sql), { migrationsFolder });
  return { ...opened(sql), url: target.href, close: () => sql.end() };
}
