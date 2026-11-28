// GET /api/reviewer/flagged-reps (D-051: each item's cue) through the route function, against a real database.
// Needs TEST_DATABASE_URL; skipped without it. The sign-in check is the real one, reading a replaced, signed cookie.
import { afterAll, describe, expect, it, vi } from "vitest";
import { FlaggedRep } from "@/contract";
import { fixtureCalendar } from "@/db/calendar";
import { fixedClock } from "@/db/clock";
import { loadExercises } from "@/db/data-files";
import type { Database } from "@/db/event-store";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { realSet, seededDemo } from "@/db/testing/scenario";
import { finishSession } from "@/db/workflow/berries";
import { recordSet, startSession } from "@/db/workflow/session";
import { acceptSlot } from "@/db/workflow/slot";
import { memberToday } from "@/db/workflow/today";
import { signedAccount } from "../../_lib/sign-in";
import { GET } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const clock = fixedClock("2026-11-28T15:05:30.000Z");
const testDeps = { database: test?.database as Database, clock, calendar: fixtureCalendar(clock) };
let cookie: string | undefined;
const TEST_KEY = "a key for the flagged reps route test";
vi.stubEnv("DEMO_KEY", TEST_KEY);

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => testDeps.database }));

describe.skipIf(!test)("GET /api/reviewer/flagged-reps", () => {
  it("each flagged rep carries its checkpoint's cue from the current exercise file; the member's cookie answers 401", async () => {
    // The seeded demo (opted in to traces), and a session whose faulty reps carry a trace.
    const { memberId, reviewerId } = await seededDemo(testDeps.database, clock);
    await memberToday(testDeps, memberId);
    await acceptSlot(testDeps, memberId);
    const { sessionId, exercises } = await startSession(testDeps, memberId, "standin");
    const trace = { fps: 30, frames: [{ t: 0, points: [[0.4, 0.3], [0.6, 0.3]] as [number, number][] }] };
    const faultyIds: string[] = [];
    for (const [i, exercise] of exercises.entries()) {
      const reps = realSet(exercise, 6 + i, i).map((r) => ({ ...r, trace }));
      faultyIds.push(...reps.slice(0, i).map((r) => r.repId));
      await recordSet(testDeps, memberId, { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps });
    }
    await finishSession(testDeps, memberId, { sessionId, reason: "completed" });

    cookie = signedAccount(memberId, TEST_KEY);
    expect((await GET()).status).toBe(401);

    cookie = signedAccount(reviewerId, TEST_KEY);
    const response = await GET();
    expect(response.status).toBe(200);
    const items = FlaggedRep.array().parse(await response.json()).filter((r) => faultyIds.includes(r.repId));
    expect(items).toHaveLength(3);
    const files = loadExercises();
    for (const item of items) {
      const checkpoint = files[item.exerciseId].data.checkpoints.find((c) => c.id === item.checkpointId)!;
      expect(item.cue).toBe(checkpoint.cue.text);
    }
    expect(items.map((r) => r.checkpointId).sort()).toEqual(["shoulder-lift-opposite-side", "shoulder-lift-opposite-side", "shrug"]);
  });
});
