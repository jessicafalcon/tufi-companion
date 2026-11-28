// The week's low-energy windows on GET /member/calendar (D-053). No database: the workflow reads
// the clock, the calendar and, with SLOT_PICK=energy, the wearable.
import { describe, expect, it } from "vitest";
import { MemberCalendar } from "@/contract";
import { parisInstant, parisParts } from "@/domain/time";
import { fixtureCalendar } from "../calendar";
import { fixedClock } from "../clock";
import { madeUpWearable } from "../testing/wearable";
import { noWearable } from "../wearable";
import { memberCalendar } from "./calendar";

// Saturday 28 Nov 2026, 16:00 in Paris.
const today = "2026-11-28";
const clock = fixedClock(parisInstant(today, 16 * 60));
const calendar = fixtureCalendar(clock);
const times = (intervals: { start: string; end: string }[]) =>
  intervals.map((i) => [i.start, i.end].map((t) => { const m = parisParts(t).minutes; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }).join("-"));

describe("the member's week, with SLOT_PICK=energy (D-053)", () => {
  it("with 'now', the default, no day has lowEnergy and the wearable is not read", async () => {
    const worn = madeUpWearable(today);
    const plain = await memberCalendar({ clock, calendar }, "m1");
    for (const deps of [{ clock, calendar, wearable: worn }, { clock, calendar, wearable: worn, slotPick: "now" as const }]) {
      const week = await memberCalendar(deps, "m1");
      expect(week).toStrictEqual(plain);
      expect(week.days.every((d) => !("lowEnergy" in d))).toBe(true);
    }
    expect(worn.asked).toEqual([]);
  });

  it("with 'energy', each day has its windows clipped to the day's window (D-064): today from last night, later days from the usual night", async () => {
    const worn = madeUpWearable(today);
    const week = MemberCalendar.parse(await memberCalendar({ clock, calendar, wearable: worn, slotPick: "energy" }, "m1"));
    // Saturday and Sunday run 07:00 to 22:00; Monday to Friday 09:00 to 17:00, which leaves only the afternoon window.
    expect(times(week.days[0].lowEnergy!)).toEqual(["07:00-08:20", "13:00-15:10", "21:30-22:00"]);
    expect(times(week.days[1].lowEnergy!)).toEqual(["07:00-08:20", "13:00-14:30", "21:30-22:00"]);
    for (const d of week.days.slice(2)) expect(times(d.lowEnergy!)).toEqual(["13:00-14:30"]);
    // One read of the wearable: the 28 days before today, and today.
    expect(worn.asked).toEqual([["m1", "2026-10-31", today]]);
    // Nothing else changes.
    const plain = await memberCalendar({ clock, calendar }, "m1");
    expect(week.days.map((d) => ({ day: d.day, window: d.window, busy: d.busy, free: d.free }))).toEqual(plain.days);
    // Start and end only: no sleep time, minutes or debt reaches the screen.
    expect(week.days.flatMap((d) => d.lowEnergy!).every((i) => Object.keys(i).join() === "start,end")).toBe(true);
    expect(JSON.stringify(week)).not.toMatch(/minutesAsleep|debt|usual|bedtime/);
  });

  it("with 'energy' and no nights, no day has the field", async () => {
    for (const wearable of [undefined, noWearable]) {
      const week = await memberCalendar({ clock, calendar, wearable, slotPick: "energy" }, "m1");
      expect(week.days.every((d) => !("lowEnergy" in d))).toBe(true);
    }
  });

  it("only a day with windows has the field: 13 nights before today are too few for today, and with today's night enough for the days after", async () => {
    const week = await memberCalendar({ clock, calendar, wearable: madeUpWearable(today, 13), slotPick: "energy" }, "m1");
    expect(week.days.map((d) => "lowEnergy" in d)).toEqual([false, true, true, true, true, true, true]);
  });

  it("with 'energy', each day with windows has its planned slot, today's computed over the whole day (D-054)", async () => {
    // 16:00. The made-up first window ends at 08:20, and the fixture is busy until 08:15: today's planned slot is 08:20, in the past.
    const week = MemberCalendar.parse(await memberCalendar({ clock, calendar, wearable: madeUpWearable(today), slotPick: "energy" }, "m1"));
    expect(times([week.days[0].plannedSlot!])).toEqual(["08:20-08:30"]);
    expect(week.days[0].plannedSlot!.start < clock.now()).toBe(true);
    // Every later day has one too, outside its windows and its busy times.
    for (const d of week.days) {
      const slot = d.plannedSlot!;
      expect(d.lowEnergy!.every((w) => slot.end <= w.start || slot.start >= w.end)).toBe(true);
      expect(d.busy.every((b) => slot.end <= b.start || slot.start >= b.end)).toBe(true);
      expect(slot.start >= d.window.start && slot.end <= d.window.end).toBe(true);
    }
    // Reading the week writes nothing: there is no database in these deps at all.
  });

  it("no planned slot with 'now', with no nights, or on a day without windows", async () => {
    expect((await memberCalendar({ clock, calendar, wearable: madeUpWearable(today) }, "m1")).days.every((d) => !("plannedSlot" in d))).toBe(true);
    expect((await memberCalendar({ clock, calendar, wearable: noWearable, slotPick: "energy" }, "m1")).days.every((d) => !("plannedSlot" in d))).toBe(true);
    const thin = await memberCalendar({ clock, calendar, wearable: madeUpWearable(today, 13), slotPick: "energy" }, "m1");
    expect(thin.days.map((d) => "plannedSlot" in d)).toEqual([false, true, true, true, true, true, true]);
  });
});
