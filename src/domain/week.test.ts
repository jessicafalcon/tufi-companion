import { describe, expect, it } from "vitest";
import { MemberCalendar, SlotRules } from "@/contract";
import slotRulesFile from "../../data/slot-rules.json";
import { addDays, parisInstant, parisParts } from "./time";
import { weekCalendar, weekRange } from "./week";

// The real values without the hours of D-064: 07:00 to 23:00 every day in Paris, slots of 10 minutes.
// These tests are the week's rule as it was before slot-2, and stay so without `hours`; the
// day's own hours are tested at the end with the file as it is.
const rules = SlotRules.parse({ ...slotRulesFile, hours: undefined });
const slot2 = SlotRules.parse(slotRulesFile);
const today = "2026-11-28";
const at = (time: string, day = today) => parisInstant(day, Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
const busy = (start: string, end: string, day = today, endDay = day) => ({ start: at(start, day), end: at(end, endDay) });
const clock = (instant: string) => {
  const { minutes } = parisParts(instant);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};
const times = (intervals: { start: string; end: string }[]) => intervals.map((i) => `${clock(i.start)}-${clock(i.end)}`);

describe("the week's busy and free times", () => {
  it("a day with no busy time: seven days from today, each window 07:00 to 23:00 and wholly free", () => {
    const days = weekCalendar({ rules, now: at("06:00"), busy: [] });
    expect(days.map((d) => d.day)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(today, i)));
    for (const d of days) {
      expect(d.window).toEqual({ start: at("07:00", d.day), end: at("23:00", d.day) });
      expect(d.busy).toEqual([]);
      expect(d.free).toEqual([d.window]);
    }
    expect(MemberCalendar.safeParse({ now: at("06:00"), answeredBy: "fixture", days }).success).toBe(true);
  });

  it("overlapping and touching busy times are merged, and a gap shorter than a slot is not free", () => {
    const [day] = weekCalendar({
      rules,
      now: at("06:00"),
      busy: [busy("09:30", "11:00"), busy("09:00", "10:00"), busy("11:00", "11:30"), busy("12:00", "12:05"), busy("12:10", "13:00")],
    });
    expect(times(day.busy)).toEqual(["09:00-11:30", "12:00-12:05", "12:10-13:00"]);
    // 12:05 to 12:10 is five minutes: shorter than the slot's ten.
    expect(times(day.free)).toEqual(["07:00-09:00", "11:30-12:00", "13:00-23:00"]);
  });

  it("busy times are clipped to the window, and those outside it are left out", () => {
    const [day] = weekCalendar({ rules, now: at("06:00"), busy: [busy("05:00", "06:00"), busy("06:30", "07:20"), busy("22:45", "23:30"), busy("23:15", "23:45")] });
    expect(times(day.busy)).toEqual(["07:00-07:20", "22:45-23:00"]);
    expect(times(day.free)).toEqual(["07:20-22:45"]);
  });

  it("now inside a busy interval: the busy time stays whole, and the free time starts when it ends", () => {
    const days = weekCalendar({ rules, now: at("09:20"), busy: [busy("08:00", "08:30"), busy("09:00", "10:00")] });
    expect(times(days[0].busy)).toEqual(["08:00-08:30", "09:00-10:00"]);
    expect(times(days[0].free)).toEqual(["10:00-23:00"]);
    // Tomorrow is not cut by now.
    expect(days[1].free).toEqual([days[1].window]);
  });

  it("now inside a free gap: the free time starts at now itself, not rounded", () => {
    const now = "2026-11-28T09:03:30.000Z"; // 10:03:30 in Paris
    const [day] = weekCalendar({ rules, now, busy: [busy("09:00", "10:00"), busy("10:10", "11:00")] });
    // 10:03:30 to 10:10 is six and a half minutes: not free.
    expect(times(day.free)).toEqual(["11:00-23:00"]);
    const [later] = weekCalendar({ rules, now, busy: [busy("09:00", "10:00"), busy("10:30", "11:00")] });
    expect(later.free[0]).toEqual({ start: now, end: at("10:30") });
  });

  it("now after latest: today keeps its busy times and has no free time; tomorrow is wholly free", () => {
    const days = weekCalendar({ rules, now: at("23:30"), busy: [busy("09:00", "10:00")] });
    expect(days[0].day).toBe(today);
    expect(times(days[0].busy)).toEqual(["09:00-10:00"]);
    expect(days[0].free).toEqual([]);
    expect(days[1].free).toEqual([days[1].window]);
    // Just after midnight the next day is today.
    expect(weekCalendar({ rules, now: at("00:30", addDays(today, 1)), busy: [] })[0].day).toBe(addDays(today, 1));
  });

  it("a busy interval that crosses midnight shows on both days", () => {
    const tomorrow = addDays(today, 1);
    const days = weekCalendar({ rules, now: at("06:00"), busy: [busy("22:30", "07:30", today, tomorrow)] });
    expect(times(days[0].busy)).toEqual(["22:30-23:00"]);
    expect(times(days[0].free)).toEqual(["07:00-22:30"]);
    expect(times(days[1].busy)).toEqual(["07:00-07:30"]);
    expect(times(days[1].free)).toEqual(["07:30-23:00"]);
    expect(days.slice(2).every((d) => d.busy.length === 0)).toBe(true);
  });

  it("an interval carries start and end only, whatever the input carried", () => {
    const withTitle = { ...busy("09:00", "10:00"), summary: "Dentist", attendees: ["someone"] };
    const [day] = weekCalendar({ rules, now: at("06:00"), busy: [withTitle] });
    for (const i of [...day.busy, ...day.free, day.window]) expect(Object.keys(i)).toEqual(["start", "end"]);
  });

  it("the clocks change inside the week: each window is still 07:00 to 23:00 on the Paris clock", () => {
    const days = weekCalendar({ rules, now: at("06:00", "2027-03-26"), busy: [] });
    const sunday = days.find((d) => d.day === "2027-03-28")!;
    expect(sunday.window).toEqual({ start: "2027-03-28T05:00:00.000Z", end: "2027-03-28T21:00:00.000Z" });
    expect(days[0].window).toEqual({ start: "2027-03-26T06:00:00.000Z", end: "2027-03-26T22:00:00.000Z" });
  });

  it("the calendar is asked once, from today's window start to the seventh day's window end", () => {
    expect(weekRange(rules, at("15:00"))).toEqual({ start: at("07:00"), end: at("23:00", addDays(today, 6)) });
  });
});

describe("the week's low-energy windows (SLOT_PICK=energy, D-053)", () => {
  const midnightAfter = (day: string) => parisInstant(addDays(day, 1), 0);

  it("without the windows passed in, no day carries the field at all", () => {
    const days = weekCalendar({ rules, now: at("16:00"), busy: [] });
    expect(days.every((d) => !("lowEnergy" in d))).toBe(true);
  });

  it("each day's windows are clipped to the day's window, and a day without windows has no field", () => {
    const lowEnergy = [
      // Today: awake before the window opens, the afternoon, and the evening until midnight.
      [busy("06:30", "07:30"), busy("13:00", "15:21"), { start: at("22:15"), end: midnightAfter(today) }],
      // Tomorrow: a waking window wholly before 07:00 is dropped.
      [busy("04:42", "05:42", addDays(today, 1)), busy("13:00", "14:30", addDays(today, 1))],
      // The third day has none.
      [],
    ];
    const days = weekCalendar({ rules, now: at("16:00"), busy: [], lowEnergy });
    expect(times(days[0].lowEnergy!)).toEqual(["07:00-07:30", "13:00-15:21", "22:15-23:00"]);
    expect(times(days[1].lowEnergy!)).toEqual(["13:00-14:30"]);
    for (const d of days.slice(2)) expect("lowEnergy" in d).toBe(false);
    // Past windows of today stay, as past busy times do: only the free time is cut at now.
    expect(times(days[0].free)).toEqual(["16:00-23:00"]);
    expect(MemberCalendar.safeParse({ now: at("16:00"), answeredBy: "fixture", days }).success).toBe(true);
  });

  it("overlapping windows are drawn as one, and each carries start and end only", () => {
    const lowEnergy = [[{ ...busy("12:30", "13:30"), label: "waking" }, busy("13:00", "14:30")]];
    const [first] = weekCalendar({ rules, now: at("16:00"), busy: [], lowEnergy });
    expect(times(first.lowEnergy!)).toEqual(["12:30-14:30"]);
    expect(Object.keys(first.lowEnergy![0])).toEqual(["start", "end"]);
  });
});

describe("the week's planned slots (SLOT_PICK=energy, D-054)", () => {
  const midnight = (day: string) => parisInstant(day, 0);
  const windowsOf = (day: string) => [{ start: midnight(day), end: at("08:20", day) }, busy("13:00", "14:30", day), { start: at("21:30", day), end: midnight(addDays(day, 1)) }];

  it("without the windows passed in, no day has a planned slot", () => {
    expect(weekCalendar({ rules, now: at("16:00"), busy: [] }).every((d) => !("plannedSlot" in d))).toBe(true);
  });

  it("each day with windows has its first free slot outside them; today's may lie before now", () => {
    const lowEnergy = [windowsOf(today), windowsOf(addDays(today, 1)), []];
    const days = weekCalendar({ rules, now: at("16:00"), busy: [busy("08:00", "09:00"), busy("08:15", "08:40", addDays(today, 1))], lowEnergy });
    // Today: busy until 09:00, so 09:00, seven hours before now.
    expect(times([days[0].plannedSlot!])).toEqual(["09:00-09:10"]);
    expect(days[0].plannedSlot!.start < at("16:00")).toBe(true);
    // Tomorrow: 08:20 is busy until 08:40.
    expect(times([days[1].plannedSlot!])).toEqual(["08:40-08:50"]);
    // A day without windows has no planned slot.
    for (const d of days.slice(2)) expect("plannedSlot" in d).toBe(false);
    expect(Object.keys(days[0].plannedSlot!)).toEqual(["start", "end"]);
    expect(MemberCalendar.safeParse({ now: at("16:00"), answeredBy: "fixture", days }).success).toBe(true);
  });

  it("a day whose free time is all inside its windows has the windows and no planned slot", () => {
    const all = [[{ start: midnight(today), end: midnight(addDays(today, 1)) }]];
    const [first] = weekCalendar({ rules, now: at("16:00"), busy: [], lowEnergy: all });
    expect(times(first.lowEnergy!)).toEqual(["07:00-23:00"]);
    expect("plannedSlot" in first).toBe(false);
  });
});

describe("each day's own hours (slot-2, D-064)", () => {
  it("the seven windows differ by weekday: Saturday and Sunday 07:00 to 22:00, Monday to Friday 09:00 to 17:00", () => {
    const days = weekCalendar({ rules: slot2, now: at("06:00"), busy: [] });
    expect(days.map((d) => `${d.day} ${times([d.window])[0]}`)).toEqual([
      "2026-11-28 07:00-22:00", "2026-11-29 07:00-22:00", "2026-11-30 09:00-17:00", "2026-12-01 09:00-17:00",
      "2026-12-02 09:00-17:00", "2026-12-03 09:00-17:00", "2026-12-04 09:00-17:00",
    ]);
    for (const d of days) expect(d.free).toEqual([d.window]);
    expect(MemberCalendar.safeParse({ now: at("06:00"), answeredBy: "fixture", days }).success).toBe(true);
  });

  it("the calendar is asked from today's window start to the seventh day's window end", () => {
    // From Saturday: Saturday 07:00 to Friday 17:00.
    expect(weekRange(slot2, at("15:00"))).toEqual({ start: at("07:00"), end: at("17:00", addDays(today, 6)) });
    // From Monday: Monday 09:00 to Sunday 22:00.
    expect(weekRange(slot2, at("08:00", "2026-11-30"))).toEqual({ start: at("09:00", "2026-11-30"), end: at("22:00", "2026-12-06") });
  });

  it("busy times, free times and the windows are clipped to each day's own window", () => {
    const monday = "2026-11-30";
    const days = weekCalendar({
      rules: slot2,
      now: at("06:00"),
      busy: [busy("21:00", "22:30"), busy("08:00", "09:30", monday), busy("16:30", "18:00", monday)],
      lowEnergy: [[busy("13:00", "15:21"), { start: at("22:15"), end: parisInstant(addDays(today, 1), 0) }], [], [{ start: parisInstant(monday, 0), end: at("08:23", monday) }, busy("13:00", "14:30", monday)]],
    });
    expect(times(days[0].busy)).toEqual(["21:00-22:00"]);
    expect(times(days[0].free)).toEqual(["07:00-21:00"]);
    // The evening window starts at 22:15, after Saturday's window ends: it is dropped.
    expect(times(days[0].lowEnergy!)).toEqual(["13:00-15:21"]);
    expect(times(days[2].busy)).toEqual(["09:00-09:30", "16:30-17:00"]);
    expect(times(days[2].free)).toEqual(["09:30-16:30"]);
    // Monday's morning window ends before 09:00: only the afternoon is left.
    expect(times(days[2].lowEnergy!)).toEqual(["13:00-14:30"]);
    // Planned slots inside each day's own window.
    expect(times([days[0].plannedSlot!])).toEqual(["07:00-07:10"]);
    expect(times([days[2].plannedSlot!])).toEqual(["09:30-09:40"]);
  });

  it("the clocks change inside the week: each day's hours stay on the Paris clock", () => {
    const days = weekCalendar({ rules: slot2, now: at("06:00", "2027-03-26"), busy: [] });
    // Friday 26 Mar 2027, winter time: 09:00 to 17:00 is 08:00 to 16:00 UTC.
    expect(days[0].window).toEqual({ start: "2027-03-26T08:00:00.000Z", end: "2027-03-26T16:00:00.000Z" });
    // Sunday 28 Mar, the clocks go forward: 07:00 to 22:00 is 05:00 to 20:00 UTC.
    expect(days.find((d) => d.day === "2027-03-28")!.window).toEqual({ start: "2027-03-28T05:00:00.000Z", end: "2027-03-28T20:00:00.000Z" });
    // Monday 29 Mar, summer time: 09:00 to 17:00 is 07:00 to 15:00 UTC.
    expect(days.find((d) => d.day === "2027-03-29")!.window).toEqual({ start: "2027-03-29T07:00:00.000Z", end: "2027-03-29T15:00:00.000Z" });
  });
});
