// The member's reads against a real database, with the seeded demo and the real data files.
// Needs TEST_DATABASE_URL; skipped without it.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { dayStreamId, FlaggedRep, MemberToday, PhysicianLog, Provenance } from "@/contract";
import { measurementsFor } from "@/domain/seed";
import { fixtureCalendar } from "../calendar";
import { fixedClock } from "../clock";
import { readStream, type Database } from "../event-store";
import { closeTestDatabase, openTestDatabase } from "../testing/database";
import { realSet, seededDemo } from "../testing/scenario";
import { madeUpWearable } from "../testing/wearable";
import { finishSession } from "./berries";
import { answerInvitation, inviteCircle, sendCheer } from "./circle";
import { setTraceOptIn } from "./routine";
import { recordSet, startSession } from "./session";
import { acceptSlot, type EnergyDeps } from "./slot";
import { flaggedReps, memberToday, physicianLogFor, provenance, repTrace, sendPhysicianLog } from "./today";

const test = await openTestDatabase();
afterAll(closeTestDatabase);
afterEach(() => {
  delete process.env.DEMO_RESET_ENABLED;
});

describe.skipIf(!test)("what the member's screens read", () => {
  const database = test?.database as Database;
  // Saturday 28 Nov 2026 in Paris: 16:05:30, then a little later.
  const at = (time: string) => {
    const clock = fixedClock(`2026-11-28T${time}.000Z`);
    return { database, clock, calendar: fixtureCalendar(clock) };
  };
  const pitch = at("15:05:30");
  const dayEvents = async (memberId: string) => (await readStream(database, { stream: "day", streamId: dayStreamId(memberId, "2026-11-28") })).map((e) => e.type);

  it("GET /member/today at the seeded start: the missed 10:00 slot, a slot now, and the template sentence", async () => {
    const { memberId } = await seededDemo(database, pitch.clock);
    const today = MemberToday.parse(await memberToday(pitch, memberId));
    expect(today.member).toEqual({ firstName: "Jessica" });
    expect(today.history).toEqual([
      { ache: "neck", reportedOn: "2026-11-25" },
      { ache: "shoulder", reportedOn: "2026-11-28" },
    ]);
    expect(today.day.state).toBe("slot_proposed");
    expect(today.day.skippedSlots).toEqual([{ start: "2026-11-28T09:00:00.000Z" }]);
    expect(today.day.proposedSlot).toEqual({ start: "2026-11-28T15:05:00.000Z", end: "2026-11-28T15:15:00.000Z" });
    expect(today.day.slotSentence).toEqual({
      text: "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available!",
      source: "template",
      callId: null,
    });
    expect(today.routine).toMatchObject({ status: "validated", decidedAt: "2026-11-28T08:40:00.000Z", note: null, traceOptIn: true });
    expect(today.routine.exercises).toEqual([
      { exerciseId: "shoulder-band-lateral-raise", name: "Lateral raise with a band", sets: 1, reps: 6 },
      { exerciseId: "shoulder-band-pull-apart", name: "Band pull-apart", sets: 1, reps: 6 },
      { exerciseId: "neck-side-tilt", name: "Side tilt, ear towards shoulder", sets: 1, reps: 6 },
    ]);
    expect(today.circle).toEqual([
      { firstName: "Camille", status: "none" },
      { firstName: "Sofia", status: "none" },
      { firstName: "Fabricio", status: "none" },
    ]);
    expect(today.session).toBeNull();
    expect(today.demo).toBeNull();
  });

  it("polling writes one slot_proposed, and then nothing however often it is read", async () => {
    const { memberId } = await seededDemo(database, pitch.clock);
    const first = await memberToday(pitch, memberId);
    for (const time of ["15:05:31", "15:05:32", "15:07:00", "15:14:59"]) {
      expect((await memberToday(at(time), memberId)).day.proposedSlot).toEqual(first.day.proposedSlot);
    }
    expect(await dayEvents(memberId)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed"]);
  });

  it("while the presenter talks: the 'now' slot stays, the 10:00 slot is still the missed one, and the sentence still says now (D-123)", async () => {
    const { memberId } = await seededDemo(database, pitch.clock);
    const first = await memberToday(pitch, memberId);
    for (const time of ["15:15:00", "15:16:00", "15:40:00"]) {
      const later = await memberToday(at(time), memberId);
      expect(later.day).toEqual(first.day);
    }
    expect(first.day.skippedSlots).toEqual([{ start: "2026-11-28T09:00:00.000Z" }]);
    expect(first.day.slotSentence?.text).toBe(
      "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available!",
    );
    expect(await dayEvents(memberId)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed"]);
  });

  it("the demo's circle addresses appear only when the demo is enabled, the juror's first", async () => {
    const { memberId, tokens } = await seededDemo(database, pitch.clock);
    expect((await memberToday(pitch, memberId)).demo).toBeNull();
    process.env.DEMO_RESET_ENABLED = "true";
    expect((await memberToday(pitch, memberId)).demo).toEqual({ circlePageUrls: tokens.map((t) => `/circle/${t}`) });
  });

  it("follows the day: the circle's statuses, the session and the last cheer by first name", async () => {
    const { memberId, tokens } = await seededDemo(database, pitch.clock);
    await memberToday(pitch, memberId);
    await acceptSlot(pitch, memberId);
    await inviteCircle(pitch, memberId);
    await answerInvitation(pitch, tokens[0], "accept");
    await answerInvitation(pitch, tokens[2], "decline");
    const { sessionId } = await startSession(pitch, memberId, "standin");
    const before = await memberToday(pitch, memberId);
    expect(before.day.state).toBe("session_active");
    expect(before.circle.map((c) => c.status)).toEqual(["joined", "invited", "declined"]);
    expect(before.session).toEqual({ id: sessionId, lastCheer: null });

    const cheerAt = at("15:06:10");
    await sendCheer(cheerAt, tokens[0]);
    expect((await memberToday(cheerAt, memberId)).session).toEqual({ id: sessionId, lastCheer: { at: "2026-11-28T15:06:10.000Z", fromFirstName: "Camille" } });
  });

  /** A finished session: 15 of 18, with the juror joined. The faulty reps carry a trace. */
  async function finishedDay() {
    const demo = await seededDemo(database, pitch.clock);
    await memberToday(pitch, demo.memberId);
    await acceptSlot(pitch, demo.memberId);
    await inviteCircle(pitch, demo.memberId);
    await answerInvitation(pitch, demo.tokens[0], "accept");
    const { sessionId, exercises } = await startSession(pitch, demo.memberId, "standin");
    const trace = { fps: 30, frames: [{ t: 0, points: [[0.4, 0.3], [0.6, 0.3]] as [number, number][] }] };
    const repIds: string[] = [];
    for (const [i, exercise] of exercises.entries()) {
      const reps = realSet(exercise, 6, i).map((r) => ({ ...r, trace }));
      repIds.push(...reps.slice(0, i).map((r) => r.repId));
      await recordSet(pitch, demo.memberId, { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps });
    }
    await finishSession(pitch, demo.memberId, { sessionId, reason: "completed" });
    return { ...demo, sessionId, exercises, faultyRepIds: repIds, trace };
  }

  it("the physician log: four days, sample data marked, today's counts and faults, and the flagged reps", async () => {
    const { memberId, faultyRepIds, exercises } = await finishedDay();
    const log = PhysicianLog.parse(await physicianLogFor(pitch, memberId));
    expect(log.routine).toMatchObject({ status: "validated", validatedBy: "Alan" });
    expect(log.days.map((d) => [d.day, d.isSample, d.done])).toEqual([
      ["2026-11-25", true, true],
      ["2026-11-26", true, false],
      ["2026-11-27", true, true],
      ["2026-11-28", false, true],
    ]);
    const today = log.days[3].exercises;
    expect(today.map((e) => [e.detected, e.metForm, e.target])).toEqual([[6, 6, 6], [6, 5, 6], [6, 4, 6]]);
    expect(today[0].faults).toEqual([]);
    expect(today[1].faults).toMatchObject([{ checkpointId: "shrug", count: 1 }]);
    expect(today[2].faults).toMatchObject([{ checkpointId: "shoulder-lift-opposite-side", count: 2 }]);
    // How far off, from the real exercise file's threshold.
    const pullApart = exercises[1];
    const shrug = pullApart.checkpoints.find((c) => c.id === "shrug")!;
    expect(today[1].faults[0].meanOffBy).toBeCloseTo(measurementsFor(pullApart, "faulty")[shrug.measure] - shrug.threshold);
    expect([...log.flaggedRepIds].sort()).toEqual([...faultyRepIds].sort());
  });

  it("sending the log is one event, and the scorecard then shows when", async () => {
    const { memberId } = await finishedDay();
    const sent = await sendPhysicianLog(at("15:20:00"), memberId);
    expect(sent).toEqual({ sentAt: "2026-11-28T15:20:00.000Z" });
    const stream = await readStream(database, { stream: "member", streamId: memberId });
    expect(stream.at(-1)).toMatchObject({ type: "physician_log_sent", payload: { recipient: "simulated" }, actor: "member" });
  });

  it("the reviewer sees flagged reps and their traces only while the member is opted in", async () => {
    const { memberId, faultyRepIds, trace, exercises } = await finishedDay();
    const mine = (await flaggedReps(pitch)).filter((r) => faultyRepIds.includes(r.repId));
    expect(mine).toHaveLength(3);
    expect(mine.map((r) => `${r.exerciseId} ${r.checkpointId}`).sort()).toEqual(["neck-side-tilt shoulder-lift-opposite-side", "neck-side-tilt shoulder-lift-opposite-side", "shoulder-band-pull-apart shrug"]);
    expect(mine.every((r) => r.offBy > 0)).toBe(true);
    // Each carries its checkpoint's cue from the current exercise file (D-051).
    const cueOf = (exerciseId: string, checkpointId: string) => exercises.find((e) => e.id === exerciseId)!.checkpoints.find((c) => c.id === checkpointId)!.cue.text;
    for (const r of mine) expect(r.cue).toBe(cueOf(r.exerciseId, r.checkpointId));
    expect(mine.every((r) => FlaggedRep.safeParse(r).success)).toBe(true);
    expect(await repTrace(pitch, faultyRepIds[0])).toEqual(trace);
    await expect(repTrace(pitch, randomUUID())).rejects.toThrow("There is no trace for this rep.");

    // The member turns the setting off: the reps are no longer listed and the trace is no longer served.
    await setTraceOptIn(pitch, memberId, false);
    expect((await flaggedReps(pitch)).filter((r) => faultyRepIds.includes(r.repId))).toEqual([]);
    await expect(repTrace(pitch, faultyRepIds[0])).rejects.toThrow("There is no trace for this rep.");
    expect((await physicianLogFor(pitch, memberId)).flaggedRepIds).toEqual([]);
  });

  it("with a member filter (D-061): only that member's flagged reps and traces, and nothing once they opt out", async () => {
    const a = await finishedDay();
    const b = await finishedDay();
    const all = await flaggedReps(pitch);
    const mineA = await flaggedReps(pitch, a.memberId);
    // The reviewer's list cut to A's reps: the same items, the same order.
    expect(mineA).toEqual(all.filter((r) => a.faultyRepIds.includes(r.repId)));
    expect(mineA.map((r) => r.repId).sort()).toEqual([...a.faultyRepIds].sort());
    expect((await flaggedReps(pitch, b.memberId)).map((r) => r.repId).sort()).toEqual([...b.faultyRepIds].sort());
    expect(await repTrace(pitch, a.faultyRepIds[0], a.memberId)).toEqual(a.trace);
    await expect(repTrace(pitch, b.faultyRepIds[0], a.memberId)).rejects.toThrow("There is no trace for this rep.");
    await expect(repTrace(pitch, randomUUID(), a.memberId)).rejects.toThrow("There is no trace for this rep.");
    // Without the filter, B's trace is still the reviewer's to read.
    expect(await repTrace(pitch, b.faultyRepIds[0])).toEqual(b.trace);

    await setTraceOptIn(pitch, a.memberId, false);
    expect(await flaggedReps(pitch, a.memberId)).toEqual([]);
    await expect(repTrace(pitch, a.faultyRepIds[0], a.memberId)).rejects.toThrow("There is no trace for this rep.");
    expect((await flaggedReps(pitch, b.memberId)).map((r) => r.repId).sort()).toEqual([...b.faultyRepIds].sort());
  });

  it("where this came from: the events and the rule version for each subject", async () => {
    const { memberId } = await finishedDay();
    const of = async (subject: "berries" | "totals" | "slot" | "comparison") => Provenance.parse(await provenance(pitch, memberId, subject));
    const berries = await of("berries");
    expect(berries.events.map((e) => e.type)).toEqual(["circle_joined", "session_started", "session_scored", "showed_up", "berries_awarded"]);
    expect(berries.rule?.versionId).toMatch(/^berries-3@[0-9a-f]{8}$/);
    const totals = await of("totals");
    expect(totals.events.map((e) => e.type)).toEqual(["session_started", "set_recorded", "set_recorded", "set_recorded", "session_scored"]);
    expect(totals.rule?.versionId).toMatch(/lateral-raise-\d+@[0-9a-f]{8}/);
    const slot = await of("slot");
    expect(slot.events.map((e) => e.type)).toEqual(["history_entry_recorded", "history_entry_recorded", "slot_proposed", "slot_skipped", "slot_proposed", "slot_accepted"]);
    expect(slot.rule?.versionId).toMatch(/^slot-2@[0-9a-f]{8}$/);
    const comparison = await of("comparison");
    expect(comparison.events.filter((e) => e.type === "berries_awarded")).toHaveLength(3);
    expect([berries, totals, slot, comparison].every((p) => p.modelCall === null)).toBe(true);
  });
});

describe.skipIf(!test)("the member's day with SLOT_PICK=energy (D-053)", () => {
  const database = test?.database as Database;
  const at = (time: string, more: Partial<EnergyDeps> = { slotPick: "energy", wearable: madeUpWearable("2026-11-28") }) => {
    const clock = fixedClock(`2026-11-28T${time}.000Z`);
    return { database, clock, calendar: fixtureCalendar(clock), ...more };
  };

  it("with 'now', the default, proposedSlot has no reason and the sentence is the one it was", async () => {
    const deps = at("12:10:00", {});
    const { memberId } = await seededDemo(database, deps.clock);
    const today = await memberToday(deps, memberId);
    expect(today.day.proposedSlot).toStrictEqual({ start: "2026-11-28T12:10:00.000Z", end: "2026-11-28T12:20:00.000Z" });
    expect(today.day.slotSentence?.text).toBe(
      "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available!",
    );
  });

  it("at 13:10, in the afternoon window, the slot is still now, with the reason 'free', and the sentence does not mention energy (D-054)", async () => {
    const deps = at("12:10:00");
    const { memberId } = await seededDemo(database, deps.clock);
    const today = MemberToday.parse(await memberToday(deps, memberId));
    expect(today.day.proposedSlot).toStrictEqual({ start: "2026-11-28T12:10:00.000Z", end: "2026-11-28T12:20:00.000Z", reason: "free" });
    expect(today.day.slotSentence?.text).toBe(
      "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available!",
    );
  });

  it("at 16:05, outside every window, the slot is now with the reason 'free_and_energy', and the sentence says so without a sleep figure", async () => {
    const deps = at("15:05:00");
    const { memberId } = await seededDemo(database, deps.clock);
    const today = MemberToday.parse(await memberToday(deps, memberId));
    // The seeded missed slot is as it was (D-052).
    expect(today.day.skippedSlots).toEqual([{ start: "2026-11-28T09:00:00.000Z" }]);
    expect(today.day.proposedSlot).toStrictEqual({ start: "2026-11-28T15:05:00.000Z", end: "2026-11-28T15:15:00.000Z", reason: "free_and_energy" });
    expect(today.day.slotSentence).toEqual({
      text: "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available and have energy!",
      source: "template",
      callId: null,
    });
    // Polling again writes nothing more.
    await memberToday(at("15:05:01"), memberId);
    const events = await readStream(database, { stream: "day", streamId: dayStreamId(memberId, "2026-11-28") });
    expect(events.map((e) => e.type)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed"]);
    // The seed's own proposal carries no reason; the live one does, with the rule's version.
    expect(events[0].payload).not.toHaveProperty("reason");
    expect(events[2].payload).toMatchObject({ reason: "free_and_energy", energyRuleVersion: expect.stringMatching(/^energy-2@[0-9a-f]{8}$/) });
    // Where the slot came from still answers, and shows the event with its reason.
    const where = Provenance.parse(await provenance(at("15:05:02"), memberId, "slot"));
    expect(where.events.at(-1)?.payload).toMatchObject({ reason: "free_and_energy" });
  });

  it("with no nights the reason is 'free', and the sentence does not mention energy", async () => {
    const deps = at("12:10:00", { slotPick: "energy" });
    const { memberId } = await seededDemo(database, deps.clock);
    const today = MemberToday.parse(await memberToday(deps, memberId));
    expect(today.day.proposedSlot).toStrictEqual({ start: "2026-11-28T12:10:00.000Z", end: "2026-11-28T12:20:00.000Z", reason: "free" });
    expect(today.day.slotSentence?.text).not.toContain("energy");
  });
});
