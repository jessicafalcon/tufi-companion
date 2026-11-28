// Applies the SQL migrations in src/db/migrations to DATABASE_URL.
// A separate command, never run at app start: locally `npm run migrate`,
// in Docker `docker compose run --rm migrate`, on Qovery a lifecycle job
// running `node scripts/migrate.mjs` in the app's image.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("migrate: DATABASE_URL is not set.");
  process.exit(1);
}

const folder = fileURLToPath(new URL("../src/db/migrations", import.meta.url));
const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  await sql`select 1`;
  if (!existsSync(`${folder}/meta/_journal.json`)) {
    console.log("migrate: database reachable. No migrations yet (task 1.1 writes the first).");
  } else {
    await migrate(drizzle(sql), { migrationsFolder: folder });
    console.log("migrate: done.");
  }
} catch (error) {
  console.error("migrate: failed.", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
