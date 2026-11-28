// Needs a database (TEST_DATABASE_URL). Skipped when there is none.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { closeTestDatabase, openTestDatabase } from "./testing/database";

const test = await openTestDatabase();
const sql = test?.sql;
afterAll(closeTestDatabase);

describe.skipIf(!sql)("schema, on a migrated database", () => {
  it("has the seven tables and the circle view of the contract", async () => {
    const tables = await sql!`select table_name, table_type from information_schema.tables where table_schema = 'public' order by table_name`;
    expect(tables.map((t) => `${t.table_name} (${t.table_type})`)).toEqual([
      "accounts (BASE TABLE)",
      "calendar_tokens (BASE TABLE)",
      "circle_links (BASE TABLE)",
      "circle_view (VIEW)",
      "events (BASE TABLE)",
      "model_calls (BASE TABLE)",
      "reps (BASE TABLE)",
      "validation_requests (BASE TABLE)",
    ]);
  });

  it("refuses UPDATE and DELETE on events, and keeps the row", async () => {
    const id = randomUUID();
    await sql!`insert into events (id, stream, stream_id, type, payload, actor, occurred_at)
               values (${id}, 'member', ${randomUUID()}, 'trace_opt_in_set', '{"enabled":true}', 'member', now())`;
    await expect(sql!`update events set type = 'changed' where id = ${id}`).rejects.toThrow(/append-only: UPDATE is refused/);
    await expect(sql!`delete from events where id = ${id}`).rejects.toThrow(/append-only: DELETE is refused/);
    const [row] = await sql!`select type from events where id = ${id}`;
    expect(row.type).toBe("trace_opt_in_set");
  });

  it("gives circle_view no column that could hold health data", async () => {
    const columns = await sql!`select column_name from information_schema.columns where table_name = 'circle_view' order by ordinal_position`;
    expect(columns.map((c) => c.column_name)).toEqual([
      "token_hash",
      "expires_at",
      "member_id",
      "circle_account_id",
      "member_first_name",
      "invitation",
      "session_started",
      "session_finished",
      "showed_up",
      "last_cheer_at",
    ]);
  });
});
