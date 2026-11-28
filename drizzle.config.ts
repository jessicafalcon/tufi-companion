import { defineConfig } from "drizzle-kit";

// Used by `npm run db:generate` to write SQL migration files from src/db/schema.ts.
// Migrations are applied by `npm run migrate` (scripts/migrate.mjs), never at app start.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
});
