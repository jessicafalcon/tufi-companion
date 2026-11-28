// Needs a database (TEST_DATABASE_URL). Skipped when there is none.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId, Event } from "@/contract";
import { foldDay } from "@/domain/fold";
import { fixedClock } from "./clock";
import { appendEvent, InvalidTransitionError, readStream, withStream, type Database, type NewEvent } from "./event-store";
import { closeTestDatabase, openTestDatabase } from "./testing/database";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const clock = fixedClock("2026-11-28T15:00:00.000Z");
const start = "2026-11-28T15:00:00.000Z";
const end = "2026-11-28T15:10:00.000Z";

describe.skipIf(!test)("the event store", () => {
  const database = test?.database as Database;
  const newDay = () => {
    const memberId = randomUUID();
    return { memberId, streamId: dayStreamId(memberId, "2026-11-28"), ref: { stream: "day" as const, streamId: dayStreamId(memberId, "2026-11-28") } };
  };
  const by = (memberId: string) => ({ actor: "member" as const, actorId: memberId });

  it("writes one event for every valid transition of a whole day, in order", async () => {
    const { memberId, streamId, ref } = newDay();
    const circleMember = randomUUID();
    const [invitationId, sessionId, routineId, repId] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const breakdown = { showedUp: 10, form: 58, finished: 20, base: 88, boost: 9, total: 97, rewarded: true };
    const steps: NewEvent[] = [
      { type: "slot_proposed", payload: { start, end, ruleVersion: "slot-1@test" }, actor: "system", actorId: null },
      { type: "slot_skipped", payload: { start, reason: "declined" }, ...by(memberId) },
      { type: "slot_proposed", payload: { start: end, end: "2026-11-28T15:20:00.000Z", ruleVersion: "slot-1@test" }, actor: "system", actorId: null },
      { type: "slot_accepted", payload: { start: end }, ...by(memberId) },
      { type: "circle_invited", payload: { invitationId }, ...by(memberId) },
      { type: "circle_joined", payload: { invitationId }, actor: "circle", actorId: circleMember },
      { type: "session_started", payload: { sessionId, routineId, scorer: "standin", rewarded: true }, ...by(memberId) },
      { type: "set_recorded", payload: { sessionId, exerciseId: "lateral-raise", setIndex: 0, repIds: [repId], frameRate: 30 }, ...by(memberId) },
      { type: "cheer_sent", payload: { invitationId, sessionId }, actor: "circle", actorId: circleMember },
      { type: "session_scored", payload: { sessionId, reason: "completed" }, ...by(memberId) },
      { type: "showed_up", payload: { sessionId }, actor: "system", actorId: null },
      { type: "berries_awarded", payload: { sessionId, breakdown, ruleVersion: "berries-1@test" }, actor: "system", actorId: null },
    ];

    for (const [index, step] of steps.entries()) {
      const written = await appendEvent(database, streamId, clock, step);
      expect(written.type).toBe(step.type);
      expect(await readStream(database, ref)).toHaveLength(index + 1);
    }

    const stored = await readStream(database, ref);
    expect(stored.map((e) => e.type)).toEqual(steps.map((s) => s.type));
    for (const event of stored) expect(Event.safeParse(event).success).toBe(true);
    expect(stored.map((e) => e.seq)).toEqual([...stored.map((e) => e.seq)].sort((a, b) => a - b));
    expect(foldDay(stored).state).toBe("berries_awarded");
  });

  it("refuses an invalid transition and writes nothing", async () => {
    const { memberId, streamId, ref } = newDay();
    // A slot cannot be accepted before one is proposed.
    await expect(
      appendEvent(database, streamId, clock, { type: "slot_accepted", payload: { start }, ...by(memberId) }),
    ).rejects.toThrow(InvalidTransitionError);
    expect(await readStream(database, ref)).toHaveLength(0);

    await appendEvent(database, streamId, clock, { type: "slot_proposed", payload: { start, end, ruleVersion: "slot-1@test" }, actor: "system", actorId: null });
    // Nor can a session be scored when none is active.
    const refusal = await appendEvent(database, streamId, clock, {
      type: "session_scored",
      payload: { sessionId: randomUUID(), reason: "completed" },
      ...by(memberId),
    }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(InvalidTransitionError);
    expect((refusal as InvalidTransitionError).reason).toBe("session_scored is not allowed from slot_proposed");
    expect((await readStream(database, ref)).map((e) => e.type)).toEqual(["slot_proposed"]);
  });

  it("writes nothing at all when one event of a request is refused", async () => {
    const { memberId, ref } = newDay();
    await expect(
      withStream(database, ref, clock, async (stream) => {
        await stream.append({ type: "slot_proposed", payload: { start, end, ruleVersion: "slot-1@test" }, actor: "system", actorId: null });
        await stream.append({ type: "circle_invited", payload: { invitationId: randomUUID() }, ...by(memberId) });
      }),
    ).rejects.toThrow("circle_invited is not allowed from slot_proposed");
    expect(await readStream(database, ref)).toHaveLength(0);
  });

  it("lets only one of two simultaneous taps through", async () => {
    const { memberId, streamId, ref } = newDay();
    await appendEvent(database, streamId, clock, { type: "slot_proposed", payload: { start, end, ruleVersion: "slot-1@test" }, actor: "system", actorId: null });
    const tap = () => appendEvent(database, streamId, clock, { type: "slot_accepted", payload: { start }, ...by(memberId) });
    const results = await Promise.allSettled([tap(), tap(), tap(), tap()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(3);
    expect((await readStream(database, ref)).map((e) => e.type)).toEqual(["slot_proposed", "slot_accepted"]);
  });

  it("refuses an event that belongs to another kind of stream", async () => {
    const { ref } = newDay();
    await expect(
      withStream(database, ref, clock, (stream) =>
        stream.append({ type: "trace_opt_in_set", payload: { enabled: true }, actor: "member", actorId: null }),
      ),
    ).rejects.toThrow(InvalidTransitionError);
  });
});
