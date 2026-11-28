import { describe, expect, it } from "vitest";
import { EnergyRules, WearableFixture, type Night } from "@/contract";
import energyRulesFile from "../../data/energy-rules.json";
import { energyAhead, energyDay, energyReadsFrom, lowEnergyWindows, lowerMedian, shiftedFixtureNights } from "./energy";
import { addDays, minutesOfDay, parisInstant, parisParts } from "./time";

const rules = EnergyRules.parse(energyRulesFile);
const D = "2026-11-28";

/** A made-up night ending on `day`. A start clock time from noon on belongs to the evening before. */
const night = (day: string, start: string, end: string, minutesAsleep: number): Night => ({
  day,
  start: parisInstant(minutesOfDay(start) >= 12 * 60 ? addDays(day, -1) : day, minutesOfDay(start)),
  end: parisInstant(day, minutesOfDay(end)),
  minutesAsleep,
});

/** `count` nights on the days just before D, the same every night unless `each` says otherwise. */
const baseline = (count: number, each: (i: number) => [string, string, number] = () => ["23:00", "07:00", 420]): Night[] =>
  Array.from({ length: count }, (_, i) => night(addDays(D, -(i + 1)), ...each(i)));

const shown = (instant: string) => {
  const { day, minutes } = parisParts(instant);
  return `${day} ${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};
const shownWindows = (windows: { start: string; end: string }[]) => windows.map((w) => `${shown(w.start)} to ${shown(w.end)}`);

describe("the lower median", () => {
  it("is the middle value of an odd count and the lower middle value of an even count", () => {
    expect(lowerMedian([5, 1, 3])).toBe(3);
    expect(lowerMedian([4, 1, 3, 2])).toBe(2);
    expect(lowerMedian([7])).toBe(7);
    expect(lowerMedian([10, 20])).toBe(10);
  });
});

describe("the energy rule (D-053)", () => {
  it("the data file is energy-2 with the contract's values", () => {
    expect(rules).toEqual({
      version: "energy-2",
      baselineNights: 28,
      minValidNights: 14,
      wakeLowMinutes: 60,
      dipStart: "13:00",
      dipMinutes: 90,
      dipMaxExtraMinutes: 90,
      eveningLowMinutesBeforeBedtime: 120,
      fixtureShiftWeeks: 52,
    });
  });

  it("three windows in time order: from midnight until after waking, the afternoon with the debt, before bedtime until midnight", () => {
    const result = energyDay({ nights: [...baseline(14), night(D, "23:40", "07:30", 400)], rules, day: D });
    expect(result.baselineNights).toBe(14);
    expect(result.usual).toEqual({ sleepMinutes: 420, bedtime: "23:00", wakeTime: "07:00" });
    expect(result.lastNight).toEqual({ end: parisInstant(D, 7 * 60 + 30), minutesAsleep: 400, estimated: false });
    expect(result.debtMinutes).toBe(20);
    expect(shownWindows(result.windows)).toEqual([
      "2026-11-28 00:00 to 2026-11-28 08:30",
      "2026-11-28 13:00 to 2026-11-28 14:50",
      "2026-11-28 21:00 to 2026-11-29 00:00",
    ]);
    expect(lowEnergyWindows({ nights: [...baseline(14), night(D, "23:40", "07:30", 400)], rules, day: D })).toEqual(result.windows);
  });

  it("step 1: the baseline is the 28 days before D, without the night of D and without older nights", () => {
    const nights = [...baseline(28), night(D, "23:00", "07:00", 420), night(addDays(D, -29), "23:00", "07:00", 420), night(addDays(D, 1), "23:00", "07:00", 420)];
    expect(energyDay({ nights, rules, day: D }).baselineNights).toBe(28);
  });

  it("step 1: with fewer than minValidNights the day has no windows, and nothing is worked out", () => {
    // 13 baseline nights and the night of D: 14 nights in all, but the night of D does not count.
    const result = energyDay({ nights: [...baseline(13), night(D, "23:00", "07:00", 420)], rules, day: D });
    expect(result).toEqual({ day: D, windows: [], baselineNights: 13, usual: null, lastNight: null, debtMinutes: 0 });
    expect(energyDay({ nights: [], rules, day: D }).windows).toEqual([]);
    expect(energyDay({ nights: baseline(14), rules, day: D }).windows).toHaveLength(3);
  });

  it("step 2: the median of an even count is the lower middle value, for sleep, bedtime and wake time", () => {
    // 14 nights: seven short and early, seven long and late. The two middle values differ.
    const nights = baseline(14, (i) => (i < 7 ? ["22:00", "06:00", 400] : ["23:00", "07:00", 440]));
    expect(energyDay({ nights, rules, day: D }).usual).toEqual({ sleepMinutes: 400, bedtime: "22:00", wakeTime: "06:00" });
  });

  it("step 2: bedtimes are counted from noon, so a usual bedtime after midnight is found", () => {
    // Five at 23:30, five at 00:30, five at 00:45. From noon the middle one is 00:30;
    // counted from midnight it would be 00:45, and the evening window would be wrong.
    const nights = baseline(15, (i) => [i < 5 ? "23:30" : i < 10 ? "00:30" : "00:45", "08:00", 420]);
    const result = energyDay({ nights, rules, day: D });
    expect(result.usual?.bedtime).toBe("00:30");
    expect(shownWindows(result.windows).at(-1)).toBe("2026-11-28 22:30 to 2026-11-29 00:00");
  });

  it("step 3: a missing last night is taken as the usual night, and marked as estimated", () => {
    const result = energyDay({ nights: baseline(20, (i) => ["23:00", i % 2 ? "07:10" : "06:50", 420]), rules, day: D });
    expect(result.lastNight).toEqual({ end: parisInstant(D, 6 * 60 + 50), minutesAsleep: 420, estimated: true });
    expect(result.debtMinutes).toBe(0);
    expect(shownWindows(result.windows)).toEqual([
      "2026-11-28 00:00 to 2026-11-28 07:50",
      "2026-11-28 13:00 to 2026-11-28 14:30",
      "2026-11-28 21:00 to 2026-11-29 00:00",
    ]);
  });

  it("step 3: nothing else is filled in: a gap in the baseline only makes it smaller", () => {
    const nights = baseline(28).filter((_, i) => i % 2 === 0);
    expect(energyDay({ nights, rules, day: D }).baselineNights).toBe(14);
  });

  it("step 4: the debt is 0 after a night longer than usual", () => {
    const result = energyDay({ nights: [...baseline(14), night(D, "22:00", "07:00", 500)], rules, day: D });
    expect(result.debtMinutes).toBe(0);
    expect(shownWindows(result.windows)[1]).toBe("2026-11-28 13:00 to 2026-11-28 14:30");
  });

  it("step 5: the debt lengthens the afternoon window by at most dipMaxExtraMinutes", () => {
    const result = energyDay({ nights: [...baseline(14), night(D, "03:00", "07:00", 200)], rules, day: D });
    expect(result.debtMinutes).toBe(220);
    expect(shownWindows(result.windows)[1]).toBe("2026-11-28 13:00 to 2026-11-28 16:00");
    // Exactly at the cap.
    const atCap = energyDay({ nights: [...baseline(14), night(D, "01:00", "07:00", 330)], rules, day: D });
    expect(atCap.debtMinutes).toBe(90);
    expect(shownWindows(atCap.windows)[1]).toBe("2026-11-28 13:00 to 2026-11-28 16:00");
  });

  it("step 5: the evening window is left out when its start is at or past midnight", () => {
    const withBedtime = (bedtime: string) => energyDay({ nights: baseline(14, () => [bedtime, "09:00", 420]), rules, day: D });
    expect(shownWindows(withBedtime("01:59").windows).at(-1)).toBe("2026-11-28 23:59 to 2026-11-29 00:00");
    expect(withBedtime("02:00").windows).toHaveLength(2);
    expect(withBedtime("03:30").windows).toHaveLength(2);
    expect(withBedtime("03:30").usual?.bedtime).toBe("03:30");
    // A bedtime before midnight: the window starts two hours before it.
    expect(shownWindows(withBedtime("22:15").windows).at(-1)).toBe("2026-11-28 20:15 to 2026-11-29 00:00");
  });

  it("the windows are in time order, and overlap unmerged when the member woke after the afternoon window began", () => {
    const result = energyDay({ nights: [...baseline(14), night(D, "06:00", "14:00", 420)], rules, day: D });
    expect(shownWindows(result.windows)).toEqual([
      "2026-11-28 00:00 to 2026-11-28 15:00",
      "2026-11-28 13:00 to 2026-11-28 14:30",
      "2026-11-28 21:00 to 2026-11-29 00:00",
    ]);
  });

  it("the same input gives the same output, and the input is not changed", () => {
    const nights = [...baseline(20), night(D, "23:40", "07:30", 400)];
    const copy = structuredClone(nights);
    expect(energyDay({ nights, rules, day: D })).toEqual(energyDay({ nights: [...nights].reverse(), rules, day: D }));
    expect(nights).toEqual(copy);
  });
});

describe("the fixture's nights, moved to today (D-053)", () => {
  it("reads the clock times as Europe/Paris and moves each night forward by whole weeks", () => {
    const fixture = WearableFixture.parse({
      version: "made-up-1",
      nights: [
        { day: "2025-11-29", start: "2025-11-28T23:05", end: "2025-11-29T06:50", minutesAsleep: 402 },
        // A summer night: Paris is two hours ahead of UTC.
        { day: "2025-07-05", start: "2025-07-05T00:10", end: "2025-07-05T08:00", minutesAsleep: 430 },
      ],
    });
    expect(shiftedFixtureNights(fixture, 52)).toEqual([
      { day: "2026-11-28", start: "2026-11-27T22:05:00.000Z", end: "2026-11-28T05:50:00.000Z", minutesAsleep: 402 },
      { day: "2026-07-04", start: "2026-07-03T22:10:00.000Z", end: "2026-07-04T06:00:00.000Z", minutesAsleep: 430 },
    ]);
    expect(shiftedFixtureNights(fixture, 0)[0]).toEqual({ day: "2025-11-29", start: "2025-11-28T22:05:00.000Z", end: "2025-11-29T05:50:00.000Z", minutesAsleep: 402 });
  });
});


describe("the windows of today and the days after it (D-053)", () => {
  it("today reads last night; a later day has the usual night, and nights dated after today are not read", () => {
    const nights = [
      ...baseline(20, () => ["23:30", "07:20", 420]),
      night(D, "23:40", "07:45", 380),
      // A night dated tomorrow, as the shifted fixture holds one: it has not happened yet.
      night(addDays(D, 1), "02:00", "11:00", 100),
    ];
    const [today, tomorrow, third] = energyAhead({ nights, rules, today: D, days: 3 });
    expect(today.lastNight?.estimated).toBe(false);
    expect(shownWindows(today.windows)).toEqual(["2026-11-28 00:00 to 2026-11-28 08:45", "2026-11-28 13:00 to 2026-11-28 15:10", "2026-11-28 21:30 to 2026-11-29 00:00"]);
    // Tomorrow: the baseline now holds today's night, and last night is the usual one.
    expect(tomorrow).toMatchObject({ day: "2026-11-29", baselineNights: 21, debtMinutes: 0, lastNight: { estimated: true, minutesAsleep: 420 } });
    expect(shownWindows(tomorrow.windows)).toEqual(["2026-11-29 00:00 to 2026-11-29 08:20", "2026-11-29 13:00 to 2026-11-29 14:30", "2026-11-29 21:30 to 2026-11-30 00:00"]);
    expect(third).toMatchObject({ day: "2026-11-30", baselineNights: 21, lastNight: { estimated: true } });
    expect(energyReadsFrom(rules, D)).toBe("2026-10-31");
  });

  it("a later day whose baseline has become too small has no windows", () => {
    // 14 nights, on the days 15 to 28 before today: each day ahead, the oldest falls out of the 28 days.
    const nights = Array.from({ length: 14 }, (_, i) => night(addDays(D, -(15 + i)), "23:30", "07:20", 420));
    const days = energyAhead({ nights, rules, today: D, days: 7 });
    expect(days.map((d) => d.baselineNights)).toEqual([14, 13, 12, 11, 10, 9, 8]);
    expect(days.map((d) => d.windows.length)).toEqual([3, 0, 0, 0, 0, 0, 0]);
  });
});
