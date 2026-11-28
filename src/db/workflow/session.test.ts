// The session log against a real database. Needs TEST_DATABASE_URL; skipped without it.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { shrugRep } from "@/domain/testing/exercises";
import { fixedClock } from "../clock";
import { appendEvent, InvalidTransitionError, readStream, type Database } from "../event-store";
import { reps } from "../schema";
import { closeTestDatabase, openTestDatabase } from "../testing/database";
import { rep, seedMemberReadyForSession, setOf, testBerryRules, testExerciseFiles } from "../testing/scenario";
import { recordSet, startSession } from "./session";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

describe.skipIf(!test)("the session log", () => {
  const database = test?.database as Database;
  const clock = fixedClock("2026-11-28T15:00:00.000Z");
  const deps = { database, clock, exercises: testExerciseFiles, berryRules: testBerryRules };

  async function activeSession() {
    const seeded = await seedMemberReadyForSession(database, clock);
    const started = await startSession(deps, seeded.memberId, "standin");
    return { ...seeded, ...started };
  }
  const post = (memberId: string, sessionId: string, exerciseId: string, results: ReturnType<typeof setOf>) =>
    recordSet(deps, memberId, { sessionId, exerciseId, setIndex: 0, frameRate: 30, reps: results });

  it("starting returns the routine's exercises with their targets, and writes session_started", async () => {
    const { exercises, sessionId, routineId, dayRef } = await activeSession();
    expect(exercises.map((e) => `${e.id} ${e.target.sets}x${e.target.reps}`)).toEqual([
      "lateral-raise 1x6",
      "band-pull-apart 1x6",
      "side-tilt 1x6",
    ]);
    const last = (await readStream(database, dayRef)).at(-1)!;
    expect(last.type).toBe("session_started");
    // Started directly, not through the nudge's link: opened by the member (D-249).
    expect(last.payload).toEqual({ sessionId, routineId, scorer: "standin", openedByMember: true, rewarded: true });
  });

  it("posting rep results produces the three counts: detected, met the form, target", async () => {
    const { memberId, sessionId } = await activeSession();
    // Six reps of the first exercise, two of them with the shoulders up.
    const first = await post(memberId, sessionId, "lateral-raise", setOf("lateral-raise", 6, 2));
    expect(first.totals).toEqual([
      { exerciseId: "lateral-raise", detected: 6, metForm: 4, target: 6 },
      { exerciseId: "band-pull-apart", detected: 0, metForm: 0, target: 6 },
      { exerciseId: "side-tilt", detected: 0, metForm: 0, target: 6 },
    ]);
    // Four reps of the second, all good: a set that stopped early.
    const second = await post(memberId, sessionId, "band-pull-apart", setOf("band-pull-apart", 4));
    expect(second.totals[1]).toEqual({ exerciseId: "band-pull-apart", detected: 4, metForm: 4, target: 6 });
    expect(second.totals[0]).toEqual(first.totals[0]);
  });

  it("posting the same rep twice counts it once", async () => {
    const { memberId, sessionId, dayRef } = await activeSession();
    const results = setOf("lateral-raise", 6, 1);
    const once = await post(memberId, sessionId, "lateral-raise", results);
    expect(once).toMatchObject({ stored: 6, repeated: 0 });

    // The whole request again, as a retry after a lost answer.
    const twice = await post(memberId, sessionId, "lateral-raise", results);
    expect(twice).toMatchObject({ stored: 0, repeated: 6 });
    expect(twice.totals).toEqual(once.totals);
    expect(twice.totals[0]).toEqual({ exerciseId: "lateral-raise", detected: 6, metForm: 5, target: 6 });

    const rows = await database.select().from(reps).where(eq(reps.sessionId, sessionId));
    expect(rows).toHaveLength(6);
    const recorded = (await readStream(database, dayRef)).filter((e) => e.type === "set_recorded");
    expect(recorded).toHaveLength(1);
    expect(recorded[0].payload.repIds).toHaveLength(6);

    // One old rep mixed with one new rep: only the new one is counted.
    const mixed = await post(memberId, sessionId, "lateral-raise", [results[0], rep("lateral-raise", 0, 6)]);
    expect(mixed).toMatchObject({ stored: 1, repeated: 1 });
    expect(mixed.totals[0].detected).toBe(7);
  });

  it("stores each rep with its id, raw measurements and the exercise version, and judges on the server", async () => {
    const { memberId, sessionId } = await activeSession();
    // The browser says this rep met the form. Its measurements say it did not; the server's judgement counts.
    const claimed = { ...rep("side-tilt", 0, 0, shrugRep), metForm: true, faults: [] };
    const { totals } = await post(memberId, sessionId, "side-tilt", [claimed]);
    expect(totals[2]).toEqual({ exerciseId: "side-tilt", detected: 1, metForm: 0, target: 6 });
    const [row] = await database.select().from(reps).where(eq(reps.id, claimed.repId));
    expect(row).toMatchObject({
      sessionId,
      exerciseId: "side-tilt",
      setIndex: 0,
      repIndex: 0,
      measurements: shrugRep,
      browserFaults: [],
      exerciseVersion: "side-tilt-test-1@testtest",
      trace: null,
    });
  });

  it("keeps a trace only when the member opted in and the rep has a fault", async () => {
    const trace = { fps: 30, frames: [{ t: 0, points: [[0.1, 0.2]] as [number, number][] }] };
    const withTrace = (measurements?: Record<string, number>) => ({ ...rep("lateral-raise", 0, 0, measurements), trace });

    const optedOut = await activeSession();
    const kept = withTrace(shrugRep);
    await post(optedOut.memberId, optedOut.sessionId, "lateral-raise", [kept]);
    expect((await database.select().from(reps).where(eq(reps.id, kept.repId)))[0].trace).toBeNull();

    const optedIn = await activeSession();
    await appendEvent(database, optedIn.memberId, clock, { type: "trace_opt_in_set", payload: { enabled: true }, actor: "member", actorId: optedIn.memberId });
    const faulty = withTrace(shrugRep);
    const clean = withTrace();
    await post(optedIn.memberId, optedIn.sessionId, "lateral-raise", [faulty, clean]);
    expect((await database.select().from(reps).where(eq(reps.id, faulty.repId)))[0].trace).toEqual(trace);
    expect((await database.select().from(reps).where(eq(reps.id, clean.repId)))[0].trace).toBeNull();
  });

  it("refuses reps when no session is active, for another session, or for an exercise outside the routine", async () => {
    const seeded = await seedMemberReadyForSession(database, clock);
    await expect(post(seeded.memberId, randomUUID(), "lateral-raise", setOf("lateral-raise", 1))).rejects.toThrow(InvalidTransitionError);

    const { memberId, sessionId } = await activeSession();
    await expect(post(memberId, randomUUID(), "lateral-raise", setOf("lateral-raise", 1))).rejects.toThrow(InvalidTransitionError);
    await expect(post(memberId, sessionId, "chin-tuck", setOf("chin-tuck", 1))).rejects.toThrow('Exercise "chin-tuck" is not in the routine.');
    await expect(post(memberId, sessionId, "side-tilt", setOf("lateral-raise", 1))).rejects.toThrow(/is not of exercise "side-tilt"/);
    expect(await database.select().from(reps).where(eq(reps.sessionId, sessionId))).toHaveLength(0);
  });
});
