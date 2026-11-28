// The slot steps against a real database and the calendar fixture in data/fixtures/calendar.json.
// Needs a database (TEST_DATABASE_URL). Skipped when there is none.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId, eventPayloads } from "@/contract";
import { parisInstant, parisParts } from "@/domain/time";
import { fixtureCalendar, loadCalendarFixture } from "../calendar";
import { fixedClock } from "../clock";
import { InvalidTransitionError, readStream, type Database } from "../event-store";
import { closeTestDatabase, openTestDatabase } from "../testing/database";
import { madeUpWearable, testEnergyRules } from "../testing/wearable";
import { noWearable } from "../wearable";
import { acceptSlot, ensureSlot, skipSlot, slotPickFrom, type EnergyDeps } from "./slot";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const day = "2026-11-28";
const at = (time: string) => parisInstant(day, Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
const time = (instant: string) => {
  const { minutes } = parisParts(instant);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

describe("the fixture calendar", () => {
  it("gives today's busy times from the file, relative to the clock's day", async () => {
    const calendar = fixtureCalendar(fixedClock(at("09:00")));
    const busy = await calendar.getBusy("anyone", at("00:00"), at("23:59"));
    expect(busy.map((b) => `${time(b.start)}-${time(b.end)}`)).toEqual(["07:30-08:15", "09:00-09:45"]);
  });

  it("readBusy says the fixture answered (D-051)", async () => {
    const calendar = fixtureCalendar(fixedClock(at("09:00")));
    const read = await calendar.readBusy("anyone", at("00:00"), at("23:59"));
    expect(read.answeredBy).toBe("fixture");
    expect(read.busy).toEqual(await calendar.getBusy("anyone", at("00:00"), at("23:59")));
  });

  it("has busy times on each of the seven days, nothing today after 09:45, and tomorrow as before", async () => {
    const fixture = loadCalendarFixture();
    expect(fixture.version).toBe("calendar-fixture-2");
    expect(new Set(fixture.busy.map((b) => b.dayOffset))).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
    expect(fixture.busy.filter((b) => b.dayOffset === 0).map((b) => `${b.start}-${b.end}`)).toEqual(["07:30-08:15", "09:00-09:45"]);
    expect(fixture.busy.filter((b) => b.dayOffset === 1).map((b) => `${b.start}-${b.end}`)).toEqual(["09:00-10:00"]);
    expect(fixture.busy.filter((b) => b.dayOffset === 0).every((b) => b.end <= "09:45")).toBe(true);
    expect(fixture.busy.every((b) => b.start < b.end)).toBe(true);
  });
});

describe.skipIf(!test)("the slot steps", () => {
  const database = test?.database as Database;
  const deps = (now: string) => ({ database, clock: fixedClock(now), calendar: fixtureCalendar(fixedClock(now)) });
  const types = async (memberId: string) =>
    (await readStream(database, { stream: "day", streamId: dayStreamId(memberId, day) })).map((e) => e.type);

  it("a skipped slot produces the next free slot the same day", async () => {
    const memberId = randomUUID();
    // 09:00: the fixture has a meeting until 09:45, so the first free slot is 09:45.
    const first = await ensureSlot(deps(at("09:00")), memberId);
    expect(first.state).toBe("slot_proposed");
    expect(time(first.proposedSlot!.start)).toBe("09:45");

    // The member declines: slot_skipped, then the next slot_proposed, in the same request.
    const second = await skipSlot(deps(at("09:01")), memberId);
    expect(second.state).toBe("slot_proposed");
    expect(second.skippedSlots.map((s) => time(s.start))).toEqual(["09:45"]);
    expect(time(second.proposedSlot!.start)).toBe("09:55");
    expect(time(second.proposedSlot!.end)).toBe("10:05");
    expect(second.proposedSlot!.ruleVersion).toMatch(/^slot-2@[0-9a-f]{8}$/);
    expect(await types(memberId)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed"]);
  });

  it("proposes 'now' when the calendar is free, and reading again writes nothing", async () => {
    const memberId = randomUUID();
    const first = await ensureSlot(deps("2026-11-28T15:02:30.000Z"), memberId);
    expect(first.proposedSlot!.start).toBe("2026-11-28T15:02:00.000Z");
    await ensureSlot(deps("2026-11-28T15:03:30.000Z"), memberId);
    expect(await types(memberId)).toEqual(["slot_proposed"]);
  });

  it("a slot proposed for a later time that has passed is skipped as 'passed' and replaced", async () => {
    const memberId = randomUUID();
    // 09:00: busy until 09:45, so the slot is the grid's 09:45, not "now".
    const first = await ensureSlot(deps(at("09:00")), memberId);
    expect(first.proposedSlot).toMatchObject({ start: at("09:45"), isNow: false });
    // Still proposed while it runs, and passed once it has ended.
    expect((await ensureSlot(deps(at("09:50")), memberId)).skippedSlots).toEqual([]);
    const later = await ensureSlot(deps(at("10:30")), memberId);
    expect(later.skippedSlots).toEqual([{ start: at("09:45"), reason: "passed" }]);
    expect(later.proposedSlot).toMatchObject({ start: at("10:30"), isNow: true });
    expect(await types(memberId)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed"]);
  });

  it("a slot proposed as 'now' does not pass: it stays proposed until the member accepts or declines (D-123)", async () => {
    const memberId = randomUUID();
    const first = await ensureSlot(deps(at("16:00")), memberId);
    expect(first.proposedSlot).toMatchObject({ start: at("16:00"), end: at("16:10"), isNow: true });
    // Ten minutes later, and hours later: the same slot, nothing skipped, nothing written.
    for (const time of ["16:10", "16:11", "18:30"]) {
      const read = await ensureSlot(deps(at(time)), memberId);
      expect(read.state).toBe("slot_proposed");
      expect(read.proposedSlot).toEqual(first.proposedSlot);
      expect(read.skippedSlots).toEqual([]);
    }
    expect(await types(memberId)).toEqual(["slot_proposed"]);

    // Declining it late proposes the next one, which is "now" again; accepting that one works.
    const declined = await skipSlot(deps(at("18:31")), memberId);
    expect(declined.skippedSlots).toEqual([{ start: at("16:00"), reason: "declined" }]);
    expect(declined.proposedSlot).toMatchObject({ start: at("18:31"), isNow: true });
    expect((await acceptSlot(deps(at("19:00")), memberId)).state).toBe("circle_suggested");
    expect(await types(memberId)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed", "slot_accepted"]);
  });

  it("accepting moves the day to circle_suggested, and a second tap is refused", async () => {
    const memberId = randomUUID();
    await ensureSlot(deps(at("16:00")), memberId);
    expect((await acceptSlot(deps(at("16:01")), memberId)).state).toBe("circle_suggested");
    await expect(acceptSlot(deps(at("16:01")), memberId)).rejects.toThrow(InvalidTransitionError);
    await expect(skipSlot(deps(at("16:01")), memberId)).rejects.toThrow(InvalidTransitionError);
    expect(await types(memberId)).toEqual(["slot_proposed", "slot_accepted"]);
  });

  it("skipping with no slot proposed is refused and writes nothing", async () => {
    const memberId = randomUUID();
    await expect(skipSlot(deps(at("16:00")), memberId)).rejects.toThrow("slot_skipped is not allowed from no_slot");
    expect(await types(memberId)).toEqual([]);
  });
});

// SLOT_PICK=energy (D-053). The made-up wearable gives Saturday the windows 00:00 to 08:20,
// 13:00 to 15:10 and 21:30 to 24:00, and Sunday 00:00 to 08:20, 13:00 to 14:30 and 21:30 to 24:00.
describe.skipIf(!test)("the slot steps, picking by energy (D-053)", () => {
  const database = test?.database as Database;
  const wearable = () => madeUpWearable(day);
  const deps = (now: string, more: Partial<EnergyDeps> = {}) => ({
    database,
    clock: fixedClock(now),
    calendar: fixtureCalendar(fixedClock(now)),
    slotPick: "energy" as const,
    wearable: wearable(),
    ...more,
  });
  const proposals = async (memberId: string) =>
    (await readStream(database, { stream: "day", streamId: dayStreamId(memberId, day) })).filter((e) => e.type === "slot_proposed").map((e) => e.payload as Record<string, unknown>);

  it("with 'now', the default, the wearable is not read and the event carries no reason", async () => {
    for (const slotPick of [undefined, "now" as const]) {
      const memberId = randomUUID();
      const worn = wearable();
      const read = await ensureSlot(deps(at("13:10"), { slotPick, wearable: worn }), memberId);
      expect(read.proposedSlot).toStrictEqual({ start: at("13:10"), end: at("13:20"), ruleVersion: read.proposedSlot!.ruleVersion, isNow: true });
      expect(worn.asked).toEqual([]);
      const [payload] = await proposals(memberId);
      expect(Object.keys(payload).sort()).toEqual(["end", "ruleVersion", "start"]);
    }
  });

  it("free now but in the afternoon window: the slot is still now, with the reason 'free' and the rule's version (D-054)", async () => {
    const memberId = randomUUID();
    const worn = wearable();
    const read = await ensureSlot(deps(at("13:10"), { wearable: worn }), memberId);
    expect(read.proposedSlot).toMatchObject({ start: at("13:10"), end: at("13:20"), isNow: true, reason: "free" });
    expect(read.proposedSlot!.energyRuleVersion).toMatch(/^energy-2@[0-9a-f]{8}$/);
    // The wearable is asked once, for the member, from 28 days before today to today.
    expect(worn.asked).toEqual([[memberId, "2026-10-31", day]]);
    const [payload] = await proposals(memberId);
    expect(payload).toEqual({ start: at("13:10"), end: at("13:20"), ruleVersion: read.proposedSlot!.ruleVersion, reason: "free", energyRuleVersion: read.proposedSlot!.energyRuleVersion });
    expect(eventPayloads.slot_proposed.safeParse(payload).success).toBe(true);
  });

  it("free now and outside every window: now, with 'free_and_energy'; and it does not pass (D-123)", async () => {
    const memberId = randomUUID();
    const first = await ensureSlot(deps(at("16:00")), memberId);
    expect(first.proposedSlot).toMatchObject({ start: at("16:00"), isNow: true, reason: "free_and_energy" });
    const later = await ensureSlot(deps(at("18:30")), memberId);
    expect(later.proposedSlot).toEqual(first.proposedSlot);
    expect(later.skippedSlots).toEqual([]);
  });

  it("not free now: the windows pick the later slot. In a meeting until 08:15, the slot is 08:20, after the first window ends", async () => {
    const memberId = randomUUID();
    const read = await ensureSlot(deps(at("07:40")), memberId);
    expect(read.proposedSlot).toMatchObject({ start: at("08:20"), end: at("08:30"), isNow: false, reason: "free_and_energy" });
    const [payload] = await proposals(memberId);
    expect(payload).toMatchObject({ reason: "free_and_energy", energyRuleVersion: expect.stringMatching(/^energy-2@[0-9a-f]{8}$/) });
    // With 'now' the same moment gives 08:15, inside the window.
    expect((await ensureSlot(deps(at("07:40"), { slotPick: "now" }), randomUUID())).proposedSlot).toMatchObject({ start: at("08:15") });
  });

  it("a slot proposed for later still passes: once 08:30 has gone it is skipped as 'passed' and the next one is proposed (D-123)", async () => {
    const memberId = randomUUID();
    await ensureSlot(deps(at("07:40")), memberId);
    // Reading again before and during the slot writes nothing, and does not ask the wearable.
    const worn = wearable();
    expect((await ensureSlot(deps(at("08:25"), { wearable: worn }), memberId)).skippedSlots).toEqual([]);
    expect(worn.asked).toEqual([]);
    const after = await ensureSlot(deps(at("08:35")), memberId);
    expect(after.skippedSlots).toEqual([{ start: at("08:20"), reason: "passed" }]);
    expect(after.proposedSlot).toMatchObject({ start: at("08:35"), isNow: true, reason: "free_and_energy" });
  });

  it("declining a 'now' slot inside a window proposes the next slot outside the windows", async () => {
    const memberId = randomUUID();
    await ensureSlot(deps(at("13:10")), memberId);
    const second = await skipSlot(deps(at("13:11")), memberId);
    expect(second.skippedSlots).toEqual([{ start: at("13:10"), reason: "declined" }]);
    expect(second.proposedSlot).toMatchObject({ start: at("15:10"), isNow: false, reason: "free_and_energy" });
  });

  it("late in the evening and free: still now. Busy until the day closes: tomorrow's first slot that clears tomorrow's windows, read from the usual night", async () => {
    // 21:45, free: the evening window runs to midnight, and the member is not sent to tomorrow.
    // (Saturday's hours end at 22:00 since slot-2, D-064: before, this was 22:30 with 22:00 to 23:00 busy.)
    const free = await ensureSlot(deps(at("21:45")), randomUUID());
    expect(free.proposedSlot).toMatchObject({ start: at("21:45"), isNow: true, reason: "free" });
    // Busy from 21:00 to 22:00: nothing is left today. Sunday's first window runs from midnight to 08:20, so the slot is 08:20.
    const busyEvening = { getBusy: async () => [{ start: at("21:00"), end: at("22:00") }] };
    const read = await ensureSlot({ ...deps(at("21:45")), calendar: busyEvening }, randomUUID());
    expect(read.proposedSlot).toMatchObject({ start: parisInstant("2026-11-29", 8 * 60 + 20), isNow: false, reason: "free_and_energy" });
  });

  it("with no wearable, or too few nights, the slot is the plain rule's, the reason is 'free' and the rule's version is still written", async () => {
    for (const more of [{ wearable: undefined }, { wearable: noWearable }, { wearable: madeUpWearable(day, 13) }]) {
      const memberId = randomUUID();
      const read = await ensureSlot(deps(at("13:10"), more), memberId);
      expect(read.proposedSlot).toMatchObject({ start: at("13:10"), isNow: true, reason: "free" });
      expect(read.proposedSlot!.energyRuleVersion).toMatch(/^energy-2@/);
    }
  });

  it("the energy rules can be passed in, and their version id is the one stored", async () => {
    const memberId = randomUUID();
    const read = await ensureSlot(deps(at("13:10"), { energyRules: testEnergyRules }), memberId);
    expect(read.proposedSlot).toMatchObject({ start: at("13:10"), reason: "free", energyRuleVersion: "energy-test@testtest" });
  });
});

describe("SLOT_PICK", () => {
  it("is 'now' when unset or empty, 'energy' when asked for, and anything else is refused", () => {
    expect(slotPickFrom({})).toBe("now");
    expect(slotPickFrom({ SLOT_PICK: "" })).toBe("now");
    expect(slotPickFrom({ SLOT_PICK: "now" })).toBe("now");
    expect(slotPickFrom({ SLOT_PICK: "energy" })).toBe("energy");
    expect(() => slotPickFrom({ SLOT_PICK: "mood" })).toThrow(/not a way to pick/);
  });
});
