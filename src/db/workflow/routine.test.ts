// Routine validation against a real database, with the real exercise files and exercise database.
// Needs TEST_DATABASE_URL; skipped without it.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId, ValidationRequest } from "@/contract";
import { foldMember } from "@/domain/fold";
import { routineStatusLine } from "@/model/messages";
import { fixedClock } from "../clock";
import { appendEvent, InvalidTransitionError, readStream, type Database } from "../event-store";
import { accounts, validationRequests } from "../schema";
import { closeTestDatabase, openTestDatabase } from "../testing/database";
import { draftRoutineFor, memberRoutine, sendRoutine, setTraceOptIn, validationChannel } from "./routine";
import { startSession } from "./session";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

describe.skipIf(!test)("routine validation", () => {
  const database = test?.database as Database;
  const clock = fixedClock("2026-11-28T08:30:00.000Z");
  const deps = { database, clock };
  const queued = (routineId: string) => database.select().from(validationRequests).where(eq(validationRequests.routineId, routineId));
  const routineEvents = async (routineId: string) => (await readStream(database, { stream: "routine", streamId: routineId })).map((e) => e.type);

  /** A member with tight neck and shoulders in the history, a drafted routine, and a reviewer. */
  async function drafted() {
    const memberId = randomUUID();
    const reviewerId = randomUUID();
    await database.insert(accounts).values([
      { id: memberId, role: "member", firstName: "Nicolas" },
      { id: reviewerId, role: "reviewer", firstName: "Claire" },
    ]);
    for (const ache of ["neck", "shoulder"] as const) {
      await appendEvent(database, memberId, clock, { type: "history_entry_recorded", payload: { ache, reportedOn: "2026-11-28" }, actor: "seed", actorId: memberId });
    }
    const routineId = await draftRoutineFor(deps, memberId);
    return { memberId, reviewerId, routineId, reviewer: validationChannel(deps, reviewerId) };
  }
  const sent = async () => {
    const d = await drafted();
    return { ...d, ...(await sendRoutine(deps, d.memberId)) };
  };

  it("nothing is queued before the tap, and an unsent routine reads 'Not reviewed' and can still start", async () => {
    const { memberId, routineId } = await drafted();
    expect(await queued(routineId)).toEqual([]);
    const routine = await memberRoutine(deps, memberId);
    expect(routine.status).toBe("drafted");
    expect(routineStatusLine({ status: "drafted", decidedAt: routine.decidedAt, note: routine.note })).toBe("Not reviewed");
    expect(routine.exercises.map((e) => e.exerciseId)).toEqual(["shoulder-band-lateral-raise", "shoulder-band-pull-apart", "neck-side-tilt"]);

    // The session starts on the unsent routine, with the real exercise files.
    const streamId = dayStreamId(memberId, "2026-11-28");
    await appendEvent(database, streamId, clock, { type: "slot_proposed", payload: { start: clock.now(), end: clock.now(), ruleVersion: "slot-1@test" }, actor: "system", actorId: null });
    await appendEvent(database, streamId, clock, { type: "slot_accepted", payload: { start: clock.now() }, actor: "member", actorId: memberId });
    const started = await startSession(deps, memberId, "standin");
    expect(started.exercises.map((e) => e.name)).toEqual(["Lateral raise with a band", "Band pull-apart", "Side tilt, ear towards shoulder"]);
    expect(await queued(routineId)).toEqual([]);
    expect(await routineEvents(routineId)).toEqual(["routine_drafted"]);
  });

  it("the tap writes routine_sent and queues exactly one request", async () => {
    const { memberId, routineId, requestId } = await sent();
    const rows = await queued(routineId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: requestId, status: "pending", decidedAt: null, reviewerId: null, note: null });
    expect(await routineEvents(routineId)).toEqual(["routine_drafted", "routine_sent"]);
    expect((await memberRoutine(deps, memberId)).status).toBe("sent");

    // A second tap is refused, and nothing more is queued.
    await expect(sendRoutine(deps, memberId)).rejects.toThrow("routine_sent is not allowed from sent");
    expect(await queued(routineId)).toHaveLength(1);
  });

  it("validating a sent routine writes an event, by the reviewer, and settles the request", async () => {
    const { memberId, reviewerId, routineId, requestId, reviewer } = await sent();
    const later = { database, clock: fixedClock("2026-11-28T08:40:00.000Z") };
    await validationChannel(later, reviewerId).decide(requestId, { kind: "approve" });

    const events = await readStream(database, { stream: "routine", streamId: routineId });
    expect(events.map((e) => e.type)).toEqual(["routine_drafted", "routine_sent", "routine_validated"]);
    expect(events[2]).toMatchObject({ actor: "reviewer", actorId: reviewerId, payload: { routineId, requestId, reviewerId } });
    const routine = await memberRoutine(deps, memberId);
    expect(routineStatusLine({ status: routine.status as "validated", decidedAt: routine.decidedAt, note: routine.note })).toBe("Validated by Alan's medical team, 09:40");
    expect((await queued(routineId))[0]).toMatchObject({ status: "approved", reviewerId });

    // Deciding twice is refused.
    await expect(reviewer.decide(requestId, { kind: "approve" })).rejects.toThrow(InvalidTransitionError);
    await expect(reviewer.decide(requestId, { kind: "change", exercises: routine.exercises.slice(1), note: "x" })).rejects.toThrow(InvalidTransitionError);
  });

  it("a reviewer's change removes an exercise and lowers reps, with a note, and the session then uses it", async () => {
    const { memberId, routineId, requestId, reviewer } = await sent();
    const exercises = [
      { exerciseId: "shoulder-band-lateral-raise", sets: 1, reps: 6 },
      { exerciseId: "neck-side-tilt", sets: 1, reps: 4 },
    ];
    await reviewer.decide(requestId, { kind: "change", exercises, note: "Leave the pull-apart for now." });
    expect(await routineEvents(routineId)).toEqual(["routine_drafted", "routine_sent", "routine_changed"]);
    const routine = await memberRoutine(deps, memberId);
    expect(routine).toMatchObject({ status: "changed", exercises, note: "Leave the pull-apart for now." });
    expect((await queued(routineId))[0]).toMatchObject({ status: "changed", note: "Leave the pull-apart for now." });

    const streamId = dayStreamId(memberId, "2026-11-28");
    await appendEvent(database, streamId, clock, { type: "slot_proposed", payload: { start: clock.now(), end: clock.now(), ruleVersion: "slot-1@test" }, actor: "system", actorId: null });
    await appendEvent(database, streamId, clock, { type: "slot_accepted", payload: { start: clock.now() }, actor: "member", actorId: memberId });
    const started = await startSession(deps, memberId, "standin");
    expect(started.exercises.map((e) => `${e.id} ${e.target.reps}`)).toEqual(["shoulder-band-lateral-raise 6", "neck-side-tilt 4"]);
  });

  it("refuses a change that adds an exercise or raises reps, and writes nothing", async () => {
    const { routineId, requestId, reviewer } = await sent();
    const current = (await memberRoutine(deps, (await drafted()).memberId)).exercises;
    await expect(reviewer.decide(requestId, { kind: "change", exercises: [...current, { exerciseId: "neck-head-turn", sets: 1, reps: 3 }], note: "More" })).rejects.toThrow(/not add one/);
    await expect(reviewer.decide(requestId, { kind: "change", exercises: current.map((e) => ({ ...e, reps: 10 })), note: "More" })).rejects.toThrow(/not raised/);
    expect(await routineEvents(routineId)).toEqual(["routine_drafted", "routine_sent"]);
    expect((await queued(routineId))[0].status).toBe("pending");
    await expect(reviewer.decide(randomUUID(), { kind: "approve" })).rejects.toThrow("There is no such validation request.");
  });

  it("the reviewer's queue lists the request with the exercises' names", async () => {
    const { requestId, routineId, reviewer } = await sent();
    const mine = (await reviewer.listRequests()).find((r) => r.id === requestId)!;
    expect(ValidationRequest.safeParse(mine).success).toBe(true);
    expect(mine).toMatchObject({ routineId, status: "pending", decidedAt: null, reviewerId: null });
    expect(mine.exercises).toEqual([
      { exerciseId: "shoulder-band-lateral-raise", name: "Lateral raise with a band", sets: 1, reps: 6 },
      { exerciseId: "shoulder-band-pull-apart", name: "Band pull-apart", sets: 1, reps: 6 },
      { exerciseId: "neck-side-tilt", name: "Side tilt, ear towards shoulder", sets: 1, reps: 6 },
    ]);
  });

  it("the trace opt-in is an event, and the last one counts", async () => {
    const { memberId } = await drafted();
    const optIn = async () => foldMember(await readStream(database, { stream: "member", streamId: memberId })).traceOptIn;
    expect(await optIn()).toBe(false);
    await setTraceOptIn(deps, memberId, true);
    expect(await optIn()).toBe(true);
    await setTraceOptIn(deps, memberId, false);
    expect(await optIn()).toBe(false);
  });
});
