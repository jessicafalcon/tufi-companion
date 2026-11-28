// GET /api/health: 200 when the app can reach the database, 503 when it cannot.
import { sql } from "@/db/client";

export async function GET() {
  try {
    await sql()`select 1`;
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
