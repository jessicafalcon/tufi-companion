// A day's hours (D-064): the weekday from the Paris day, the day's own window, and the fallback.
import { describe, expect, it } from "vitest";
import { SlotRules } from "@/contract";
import slotRulesFile from "../../data/slot-rules.json";
import { dayHours, weekdayOf } from "./hours";
import { nextSlot } from "./slot";
import { parisInstant } from "./time";
import { weekCalendar } from "./week";

const slot2 = SlotRules.parse(slotRulesFile);
const flat: SlotRules = { version: "slot-1", lengthMinutes: 10, earliest: "07:00", latest: "23:00", gridMinutes: 5, timezone: "Europe/Paris" };

describe("the weekday of a Paris day", () => {
  it("is read from the date: Saturday 28 Nov 2026, Sunday 29, Monday 30, Friday 4 Dec", () => {
    expect(["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-04"].map(weekdayOf)).toEqual(["sat", "sun", "mon", "fri"]);
  });

  it("on the days the clocks change it is still the date's own weekday", () => {
    expect(weekdayOf("2026-10-25")).toBe("sun");
    expect(weekdayOf("2027-03-28")).toBe("sun");
    expect(weekdayOf("2027-03-29")).toBe("mon");
  });
});

describe("a day's hours (slot-2)", () => {
  it("the file is slot-2: 09:00 to 17:00 Monday to Friday, 07:00 to 22:00 at the weekend, 07:00 to 23:00 kept as the default", () => {
    expect(slot2).toMatchObject({ version: "slot-2", earliest: "07:00", latest: "23:00" });
    const week = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
    expect(week.map((d) => { const h = dayHours(slot2, d); return `${weekdayOf(d)} ${h.earliest}-${h.latest}`; })).toEqual([
      "mon 09:00-17:00", "tue 09:00-17:00", "wed 09:00-17:00", "thu 09:00-17:00", "fri 09:00-17:00", "sat 07:00-22:00", "sun 07:00-22:00",
    ]);
  });

  it("without `hours` every day is `earliest` to `latest`, as before", () => {
    for (const day of ["2026-11-28", "2026-11-30"]) expect(dayHours(flat, day)).toStrictEqual({ earliest: "07:00", latest: "23:00" });
  });

  it("a day without an entry falls back to `earliest` to `latest`", () => {
    const mondayOnly = SlotRules.parse({ ...flat, hours: { mon: { earliest: "12:00", latest: "14:00" } } });
    expect(dayHours(mondayOnly, "2026-11-30")).toStrictEqual({ earliest: "12:00", latest: "14:00" });
    expect(dayHours(mondayOnly, "2026-12-01")).toStrictEqual({ earliest: "07:00", latest: "23:00" });
  });

  it("on a day the clocks change the window is the day's hours on the Paris clock", () => {
    // Sunday 25 Oct 2026: summer time ends at 03:00. 07:00 and 22:00 are both winter time (UTC+1).
    expect(dayHours(slot2, "2026-10-25")).toStrictEqual({ earliest: "07:00", latest: "22:00" });
    const autumn = weekCalendar({ rules: slot2, now: parisInstant("2026-10-25", 6 * 60), busy: [] })[0];
    expect(autumn.window).toEqual({ start: "2026-10-25T06:00:00.000Z", end: "2026-10-25T21:00:00.000Z" });
    // Sunday 28 Mar 2027: summer time starts at 02:00. 07:00 and 22:00 are both summer time (UTC+2).
    const spring = weekCalendar({ rules: slot2, now: parisInstant("2027-03-28", 6 * 60), busy: [] })[0];
    expect(spring.window).toEqual({ start: "2027-03-28T05:00:00.000Z", end: "2027-03-28T20:00:00.000Z" });
    // The slot rule opens at 07:00 Paris that morning, and the next day, a Monday, at 09:00.
    expect(nextSlot({ rules: slot2, now: parisInstant("2027-03-28", 6 * 60 + 30), busy: [], skipped: [] })!.start).toBe("2027-03-28T05:00:00.000Z");
    expect(nextSlot({ rules: slot2, now: parisInstant("2027-03-28", 21 * 60 + 55), busy: [], skipped: [] })!.start).toBe("2027-03-29T07:00:00.000Z");
  });
});
