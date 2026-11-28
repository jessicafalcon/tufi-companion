// The one database connection of the app. Created on first use, so that building
// the app does not need a database.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

let sqlClient: postgres.Sql | undefined;

export function sql(): postgres.Sql {
  if (!sqlClient) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");
    sqlClient = postgres(url, { max: 5 });
  }
  return sqlClient;
}

export function db() {
  return drizzle(sql());
}
