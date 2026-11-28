// GET /api/member/session (D-048) through the route functions, against a real database.
// Needs TEST_DATABASE_URL; skipped without it. The sign-in check is the real one, reading a replaced, signed cookie.
import { randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { MemberSession, SessionStartResponse } from "@/contract";
import { fixedClock } from "@/db/clock";
import { loadBerryRules } from "@/db/data-files";
import type { Database } from "@/db/event-store";
import { accounts, events } from "@/db/schema";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { seedMemberReadyForSession, setOf, testExerciseFiles } from "@/db/testing/scenario";
import { sendRoutine, validationChannel } from "@/db/workflow/routine";
import { signedAccount } from "../../_lib/sign-in";
import { POST as postFinish } from "./finish/route";
import { GET as getSession } from "./route";
import { POST as postSets } from "./sets/route";
import { POST as postStart } from "./start/route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const clock = fixedClock("2026-11-28T15:00:00.000Z");
const testDeps = { database: test?.database as Database, clock, exercises: testExerciseFiles, berryRules: loadBerryRules() };
let cookie: string | undefined;
// The server's key in this file; the sign-in cookie is signed with it (D-049).
const TEST_KEY = "a key for the session route test";
vi.stubEnv("DEMO_KEY", TEST_KEY);

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => testDeps.database }));

const lowered = [{ exerciseId: "lateral-raise", sets: 1, reps: 4 }];
const reviewer = async () => {
  const id = randomUUID();
  await testDeps.database.insert(accounts).values({ id, role: "reviewer", firstName: "Claire" });
  return id;
};
const post = (path: string, body: unknown) => new Request(`http://localhost/api/member/${path}`, { method: "POST", body: JSON.stringify(body) });
const read = async () => {
  const response = await getSession();
  expect(response.status).toBe(200);
  return MemberSession.parse(await response.json());
};
const eventCount = async (streamId: string) =>
  (await testDeps.database.select({ n: count() }).from(events).where(eq(events.streamId, streamId)))[0].n;

describe.skipIf(!test)("GET /api/member/session", () => {
  it("answers 401 when nobody is signed in", async () => {
    cookie = undefined;
    const response = await getSession();
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("not_signed_in");
  });

  it("is null before a start, the session after it, the recorded sets after a set, and null after the finish", async () => {
    const { memberId, streamId } = await seedMemberReadyForSession(testDeps.database, clock);
    cookie = signedAccount(memberId, TEST_KEY);
    expect(await read()).toBeNull();

    const started = SessionStartResponse.parse(await (await postStart(post("session/start", { scorer: "standin" }))).json());
    const before = await eventCount(streamId);
    expect(await read()).toEqual({ sessionId: started.sessionId, scorer: "standin", exercises: started.exercises, recordedSets: [] });

    const [first, second] = started.exercises;
    const firstSet = setOf(first.id, 6);
    const body = { sessionId: started.sessionId, exerciseId: first.id, setIndex: 0, frameRate: 30 };
    expect((await postSets(post("session/sets", { ...body, reps: firstSet }))).status).toBe(200);
    expect((await read())?.recordedSets).toEqual([{ exerciseId: first.id, setIndex: 0 }]);

    // The same set sent again with one more rep writes a second `set_recorded`; the set is still listed once.
    expect((await postSets(post("session/sets", { ...body, reps: [...firstSet, ...setOf(first.id, 1)] }))).status).toBe(200);
    expect((await postSets(post("session/sets", { ...body, exerciseId: second.id, reps: setOf(second.id, 6) }))).status).toBe(200);
    expect((await read())?.recordedSets).toEqual([
      { exerciseId: first.id, setIndex: 0 },
      { exerciseId: second.id, setIndex: 0 },
    ]);

    // Reading wrote nothing: the day has the start's events plus the three `set_recorded`.
    expect(await eventCount(streamId)).toBe(before + 3);

    expect((await postFinish(post("session/finish", { sessionId: started.sessionId, reason: "ended_early" }))).status).toBe(200);
    expect(await read()).toBeNull();
  });

  it("returns the reviewer's list when the routine was changed before the start", async () => {
    const { memberId } = await seedMemberReadyForSession(testDeps.database, clock);
    cookie = signedAccount(memberId, TEST_KEY);
    const { requestId } = await sendRoutine(testDeps, memberId);
    await validationChannel(testDeps, await reviewer()).decide(requestId, { kind: "change", exercises: lowered, note: "Start with one." });

    const started = SessionStartResponse.parse(await (await postStart(post("session/start", { scorer: "camera" }))).json());
    expect(started.exercises.map((e) => [e.id, e.target])).toEqual([[lowered[0].exerciseId, { sets: 1, reps: 4 }]]);
    expect(await read()).toEqual({ sessionId: started.sessionId, scorer: "camera", exercises: started.exercises, recordedSets: [] });
  });

  it("still returns what the start returned when the reviewer changes the routine during the session", async () => {
    const { memberId } = await seedMemberReadyForSession(testDeps.database, clock);
    cookie = signedAccount(memberId, TEST_KEY);
    const { requestId } = await sendRoutine(testDeps, memberId);
    const started = SessionStartResponse.parse(await (await postStart(post("session/start", { scorer: "standin" }))).json());
    expect(started.exercises).toHaveLength(3);
    await validationChannel(testDeps, await reviewer()).decide(requestId, { kind: "change", exercises: lowered, note: "Start with one." });
    expect((await read())?.exercises).toEqual(started.exercises);
  });
});
