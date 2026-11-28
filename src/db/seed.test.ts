// The seeded start: every earlier day is sample data. The plan is checked with the real data
// files; writing it needs a database (TEST_DATABASE_URL) and is skipped without one.
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId, eventPayloads, type CalendarAdapter, type Interval } from "@/contract";
import { foldDay, foldMember, foldRoutine } from "@/domain/fold";
import { parisDay, parisInstant, timeLabel } from "@/domain/time";
import { fixtureCalendar } from "./calendar";
import { fixedClock } from "./clock";
import { loadBerryRules, loadExercises } from "./data-files";
import { readStream, type Database } from "./event-store";
import { applySeed, demoToken, loadSeed, planDemoSeed, planDemoSeedFromCalendar, readMissedSlot } from "./seed";
import { accounts } from "./schema";
import { closeTestDatabase, openTestDatabase } from "./testing/database";
import { freshSeed } from "./testing/scenario";
import { berryLedger, replayBerries, scorecard } from "./workflow/berries";
import { circleRowForToken } from "./workflow/circle";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

// Saturday 28 Nov 2026, 16:05 in Paris.
const clock = fixedClock("2026-11-28T15:05:00.000Z");
const today = "2026-11-28";

const dayOf = (streamId: string) => streamId.split(":")[1];
const paris = (time: string) => parisInstant(today, Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
/** A calendar that answers the given busy times and records what it was asked. */
const fakeCalendar = (busy: Interval[]) => {
  const asked: { memberId: string; from: string; to: string }[] = [];
  const calendar: CalendarAdapter = {
    async getBusy(memberId, from, to) {
      asked.push({ memberId, from, to });
      return busy;
    },
  };
  return { calendar, asked };
};
// The plan with the calendar fixture, as the reset makes it.
const plan = await planDemoSeedFromCalendar(fixtureCalendar(clock), clock);

describe("the seed plan, with the real data files", () => {
  const seed = loadSeed();

  it("every event of an earlier day carries the sample-data label, and no event of today does", () => {
    const dayEvents = plan.events.filter((e) => e.stream === "day");
    const earlier = dayEvents.filter((e) => dayOf(e.streamId) < today);
    const todays = dayEvents.filter((e) => dayOf(e.streamId) === today);
    expect(new Set(earlier.map((e) => dayOf(e.streamId)))).toEqual(new Set(["2026-11-25", "2026-11-26", "2026-11-27"]));
    expect(earlier.length).toBeGreaterThan(0);
    expect(earlier.every((e) => e.isSample)).toBe(true);
    expect(todays.map((e) => `${e.type} ${e.isSample}`)).toEqual(["slot_proposed false", "slot_skipped false"]);
    expect(dayEvents.filter((e) => dayOf(e.streamId) > today)).toEqual([]);
  });

  it("the history is sample data: tight neck on Wednesday, tight shoulders today", () => {
    const history = plan.events.filter((e) => e.type === "history_entry_recorded");
    expect(history.map((e) => e.payload)).toEqual([
      { ache: "neck", reportedOn: "2026-11-25" },
      { ache: "shoulder", reportedOn: today },
    ]);
    expect(history.every((e) => e.isSample)).toBe(true);
  });

  it("every planned event has a payload that fits the contract, and none is in the future", () => {
    for (const event of plan.events) {
      expect(eventPayloads[event.type].safeParse(event.payload).success, event.type).toBe(true);
      expect(event.occurredAt <= clock.now(), `${event.type} at ${event.occurredAt}`).toBe(true);
    }
  });

  it("the routine has the three real exercises, sent and validated this morning", () => {
    const routine = foldRoutine(plan.events.filter((e) => e.stream === "routine"));
    expect(routine.status).toBe("validated");
    expect(routine.exercises.map((e) => e.exerciseId)).toEqual(["shoulder-band-lateral-raise", "shoulder-band-pull-apart", "neck-side-tilt"]);
    expect(Object.keys(loadExercises()).sort()).toEqual(routine.exercises.map((e) => e.exerciseId).sort());
    expect(timeLabel(routine.decidedAt!)).toBe("09:40");
    expect(plan.validationRequest).toMatchObject({ status: "approved", reviewerId: seed.reviewer.id });
  });

  it("the 10:00 slot was proposed and then skipped as passed, and the trace opt-in is on", () => {
    const day = foldDay(plan.events.filter((e) => e.streamId === dayStreamId(seed.member.id, today)));
    expect(day.state).toBe("slot_skipped");
    expect(day.skippedSlots.map((s) => `${timeLabel(s.start)} ${s.reason}`)).toEqual(["10:00 passed"]);
    expect(foldMember(plan.events.filter((e) => e.stream === "member")).traceOptIn).toBe(true);
  });

  it("the sample days earn what the berry rule gives, and add up to the seed's starting balance", () => {
    const awarded = plan.events.filter((e) => e.type === "berries_awarded").map((e) => (e.payload.breakdown as { total: number }).total);
    expect(awarded).toEqual([53, 61]);
    expect(plan.balance).toBe(seed.startingBalance);
    expect(plan.events.filter((e) => e.type === "berries_awarded").every((e) => e.payload.ruleVersion === loadBerryRules().versionId)).toBe(true);
  });

  it("before 10:10 the missed slot is not seeded, nothing is in the future, and the calendar is not asked", async () => {
    const early = fixedClock("2026-11-28T07:00:00.000Z"); // 08:00 in Paris
    const { calendar, asked } = fakeCalendar([]);
    const earlyPlan = await planDemoSeedFromCalendar(calendar, early);
    expect(earlyPlan.events.filter((e) => dayOf(e.streamId) === today && e.stream === "day")).toEqual([]);
    expect(earlyPlan.events.every((e) => e.occurredAt <= early.now())).toBe(true);
    expect(await readMissedSlot(calendar, fixedClock(paris("10:05")))).toBeNull();
    expect(asked).toEqual([]);
  });

  it("the same seed on the same day, with the same calendar, gives the same plan", async () => {
    expect(await planDemoSeedFromCalendar(fixtureCalendar(clock), clock)).toEqual(plan);
  });

  it("the proposal of the missed slot is written before its start, so it is not a 'now' slot (D-123)", () => {
    const [proposed, skipped] = plan.events.filter((e) => e.stream === "day" && dayOf(e.streamId) === today);
    expect(proposed.type).toBe("slot_proposed");
    expect(proposed.occurredAt < String(proposed.payload.start)).toBe(true);
    expect(timeLabel(proposed.occurredAt)).toBe("09:40");
    expect(skipped.occurredAt).toBe(proposed.payload.end);
    expect(foldDay([proposed]).proposedSlot?.isNow).toBe(false);
  });

  it("three circle members, one link each, expiring at midnight in Paris; tokens depend on the key", () => {
    expect(plan.accounts.map((a) => a.role)).toEqual(["member", "reviewer", "circle", "circle", "circle"]);
    expect(plan.circleLinks.map((l) => l.expiresAt)).toEqual(Array(3).fill("2026-11-28T23:00:00.000Z"));
    const id = seed.circle[0].id;
    expect(demoToken(id, "key-one")).toBe(demoToken(id, "key-one"));
    expect(demoToken(id, "key-one")).not.toBe(demoToken(id, "key-two"));
    expect(demoToken(id, "key-one")).not.toBe(demoToken(seed.circle[1].id, "key-one"));
  });
});

describe("the missed slot comes from the calendar (D-052)", () => {
  const seed = loadSeed();
  const todays = (p: ReturnType<typeof planDemoSeed>) => p.events.filter((e) => e.stream === "day" && e.streamId === dayStreamId(seed.member.id, today));

  it("asks the calendar for the member's busy times from 10:00 until now", async () => {
    const { calendar, asked } = fakeCalendar([]);
    await readMissedSlot(calendar, clock);
    expect(asked).toEqual([{ memberId: seed.member.id, from: paris("10:00"), to: clock.now() }]);
  });

  it("with the calendar busy at 10:00, the missed slot moves to the first free slot after it", async () => {
    const { calendar } = fakeCalendar([{ start: paris("09:30"), end: paris("10:25") }]);
    const moved = await planDemoSeedFromCalendar(calendar, clock);
    expect(todays(moved).map((e) => `${e.type} ${timeLabel(String(e.payload.start))}`)).toEqual(["slot_proposed 10:25", "slot_skipped 10:25"]);
    const day = foldDay(todays(moved));
    expect(day.state).toBe("slot_skipped");
    expect(day.skippedSlots.map((s) => `${timeLabel(s.start)} ${s.reason}`)).toEqual(["10:25 passed"]);
    expect(moved.events.every((e) => e.occurredAt <= clock.now())).toBe(true);
  });

  it("with no free slot from 10:00 that has passed, no slot events are written and the day starts at no_slot", async () => {
    const { calendar } = fakeCalendar([{ start: paris("09:30"), end: paris("17:00") }]);
    const none = await planDemoSeedFromCalendar(calendar, clock);
    expect(todays(none)).toEqual([]);
    expect(foldDay(todays(none)).state).toBe("no_slot");
    // Everything else is as with a free morning.
    expect(none.events.filter((e) => !(e.stream === "day" && dayOf(e.streamId) === today))).toEqual(plan.events.filter((e) => !(e.stream === "day" && dayOf(e.streamId) === today)));
  });

  it("the plan itself takes the slot as data, and refuses one that has not ended or is not today", () => {
    expect(todays(planDemoSeed(clock, null))).toEqual([]);
    expect(todays(planDemoSeed(clock, { start: paris("11:00"), end: paris("11:10") })).map((e) => e.type)).toEqual(["slot_proposed", "slot_skipped"]);
    expect(() => planDemoSeed(clock, { start: paris("16:00"), end: paris("16:10") })).toThrow(/has ended/);
    expect(() => planDemoSeed(clock, { start: "2026-11-27T09:00:00.000Z", end: "2026-11-27T09:10:00.000Z" })).toThrow(/today/);
  });

});

describe.skipIf(!test)("the seed, written to a database", () => {
  const database = test?.database as Database;
  const deps = { database, clock };

  it("every seeded day on the scorecard carries the sample-data label", async () => {
    const seed = freshSeed();
    await applySeed(database, clock, await planDemoSeedFromCalendar(fixtureCalendar(clock), clock, seed));
    const card = await scorecard(deps, seed.member.id);
    expect(card.today).toBeNull();
    expect(card.earlierDays).toEqual([
      { day: "2026-11-25", detected: 18, metForm: 11, target: 18, berries: 53, isSample: true },
      { day: "2026-11-26", detected: 0, metForm: 0, target: 18, berries: 0, isSample: true },
      { day: "2026-11-27", detected: 18, metForm: 13, target: 18, berries: 61, isSample: true },
    ]);
    expect(card.berryBalance).toBe(seed.startingBalance);
    expect((await berryLedger(database, seed.member.id)).entries.every((e) => e.isSample)).toBe(true);

    // Every stored event of an earlier day has the label.
    for (const day of ["2026-11-25", "2026-11-26", "2026-11-27"]) {
      const stored = await readStream(database, { stream: "day", streamId: dayStreamId(seed.member.id, day) });
      expect(stored.length).toBeGreaterThan(0);
      expect(stored.every((e) => e.isSample)).toBe(true);
    }
    expect(parisDay(clock.now())).toBe(today);
    // The replay, with the real exercise files, agrees with what the seed awarded.
    expect((await replayBerries(deps, seed.member.id)).map((l) => [l.awarded.total, l.wouldEarn.total])).toEqual([[53, 53], [61, 61]]);
  });

  it("an account the reset keeps takes the seed's first name (D-067, D-141)", async () => {
    const seed = freshSeed();
    await database.insert(accounts).values({ id: seed.member.id, role: "member", firstName: "Nicolas" });
    await applySeed(database, clock, await planDemoSeedFromCalendar(fixtureCalendar(clock), clock, seed));
    const rows = await database.select().from(accounts).where(eq(accounts.id, seed.member.id));
    expect(rows.map((r) => [r.role, r.firstName])).toEqual([["member", "Jessica"]]);
    expect(seed.circle.map((c) => c.firstName)).toEqual(["Camille", "Sofia", "Fabricio"]);
  });

  it("each circle member's seeded link works", async () => {
    const seed = freshSeed();
    await applySeed(database, clock, await planDemoSeedFromCalendar(fixtureCalendar(clock), clock, seed));
    for (const person of seed.circle) {
      const row = await circleRowForToken(deps, demoToken(person.id));
      expect(row.circleAccountId).toBe(person.id);
      expect(row.memberFirstName).toBe("Jessica");
    }
  });
});
