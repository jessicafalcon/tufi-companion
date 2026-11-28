// Builders for database tests: a member with a routine and a day ready for a session, and rep results.
import { randomUUID } from "node:crypto";
import { dayStreamId, type BerryRules, type Clock, type Exercise, type RepResult, type RoutineExercise } from "@/contract";
import { measurementsFor } from "@/domain/seed";
import { parisDay } from "@/domain/time";
import { goodRep, testExercises, testRoutine } from "@/domain/testing/exercises";
import type { Versioned } from "../data-files";
import { appendEvent, type Database } from "../event-store";
import { accounts } from "../schema";
import { fixtureCalendar } from "../calendar";
import { applySeed, demoToken, loadSeed, planDemoSeedFromCalendar } from "../seed";

export const testExerciseFiles: Record<string, Versioned<Exercise>> = Object.fromEntries(
  Object.values(testExercises).map((data) => [data.id, { data, versionId: `${data.version}@testtest` }]),
);

/** The values of the brief, as a test double of data/berry-rules.json. */
export const testBerryRules: Versioned<BerryRules> = {
  data: { version: "berries-test", showedUp: 10, formMax: 70, finished: 20, cap: 100, circleBoost: 0.1, rewardedSessionsPerDay: 1 },
  versionId: "berries-test@testtest",
};

/** A fresh member whose routine is drafted and whose slot is accepted: the day is at `circle_suggested`. */
export async function seedMemberReadyForSession(database: Database, clock: Clock, routine: RoutineExercise[] = testRoutine) {
  const memberId = randomUUID();
  const routineId = randomUUID();
  await database.insert(accounts).values({ id: memberId, role: "member", firstName: "Nicolas" });
  await appendEvent(database, routineId, clock, {
    type: "routine_drafted",
    payload: { routineId, exercises: routine, databaseVersion: "exercise-db@test" },
    actor: "seed",
    actorId: memberId,
  });
  const now = clock.now();
  const streamId = dayStreamId(memberId, parisDay(now));
  await appendEvent(database, streamId, clock, { type: "slot_proposed", payload: { start: now, end: now, ruleVersion: "slot-1@test" }, actor: "system", actorId: null });
  await appendEvent(database, streamId, clock, { type: "slot_accepted", payload: { start: now }, actor: "member", actorId: memberId });
  return { memberId, routineId, streamId, dayRef: { stream: "day" as const, streamId } };
}

/** One rep result as the browser sends it, with a fresh id. */
export function rep(exerciseId: string, setIndex: number, repIndex: number, measurements: Record<string, number> = goodRep): RepResult {
  return {
    repId: randomUUID(),
    exerciseId,
    setIndex,
    repIndex,
    durationMs: 2100,
    measurements,
    faults: [],
    metForm: true,
    exerciseVersion: testExerciseFiles[exerciseId]?.versionId ?? "unknown@testtest",
  };
}

/** A set of `count` reps, of which the first `faulty` have the given faulty measurements. */
export function setOf(exerciseId: string, count: number, faulty = 0, faultyMeasurements: Record<string, number> = { ...goodRep, shrugRatio: 0.3 }) {
  return Array.from({ length: count }, (_, index) => rep(exerciseId, 0, index, index < faulty ? faultyMeasurements : goodRep));
}

// --- The demo's own start, with the real data files -----------------------------------------

/** The seed file with fresh ids, so it can be written into a database that is never emptied. */
export function freshSeed() {
  const seed = loadSeed();
  return {
    ...seed,
    version: `seed-test-${randomUUID()}`,
    member: { ...seed.member, id: randomUUID() },
    reviewer: { ...seed.reviewer, id: randomUUID() },
    circle: seed.circle.map((c) => ({ ...c, id: randomUUID() })),
    routine: { ...seed.routine, id: randomUUID(), requestId: randomUUID() },
  };
}

/** Writes the seeded start for a fresh member, its missed slot placed from the calendar fixture. Returns the ids and the three circle tokens. */
export async function seededDemo(database: Database, clock: Clock) {
  const seed = freshSeed();
  await applySeed(database, clock, await planDemoSeedFromCalendar(fixtureCalendar(clock), clock, seed));
  return { seed, memberId: seed.member.id, reviewerId: seed.reviewer.id, tokens: seed.circle.map((c) => demoToken(c.id)) };
}

/** One set for a real exercise file: `count` reps, the first `faulty` of them past the first checkpoint. */
export function realSet(exercise: Exercise, count: number, faulty = 0): RepResult[] {
  return Array.from({ length: count }, (_, repIndex) => ({
    repId: randomUUID(),
    exerciseId: exercise.id,
    setIndex: 0,
    repIndex,
    durationMs: 2000,
    measurements: measurementsFor(exercise, repIndex < faulty ? "faulty" : "good"),
    faults: [],
    metForm: repIndex >= faulty,
    exerciseVersion: exercise.version,
  }));
}
