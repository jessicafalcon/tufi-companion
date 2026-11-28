// The energy rule (docs/contract.md, section 5, "data/energy-rules.json"; D-053).
// Pure: the member's nights, the rules and a day in; that day's low-energy windows out.
//
// For a day D:
// 1. The baseline is the nights whose `day` is one of the `baselineNights` days before D.
//    With fewer than `minValidNights` of them, the day has no windows.
// 2. Usual sleep, usual bedtime (clock time counted from 12:00 noon) and usual wake time are
//    lower medians over the baseline.
// 3. Last night is the night of D. When there is none, it is the usual night.
// 4. The debt is the usual sleep minus last night's minutes asleep, never below 0.
// 5. Three windows: from midnight until after waking, the early afternoon (longer with debt), before bedtime.
import type { Day, EnergyRules, Instant, Interval, Night, WearableFixture } from "@/contract";
import { addDays, minutesOfDay, parisInstant, parisParts, toInstant, toMillis } from "./time";

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;
const NOON = 12 * 60;

export type EnergyDay = {
  day: Day;
  /** The day's low-energy windows, in time order. Empty when the baseline is too small. */
  windows: Interval[];
  /** How many nights the baseline holds. */
  baselineNights: number;
  /** Null when the baseline is too small: nothing was worked out. */
  usual: {
    sleepMinutes: number;
    /** 'HH:MM' on the Paris clock. */
    bedtime: string;
    wakeTime: string;
  } | null;
  lastNight: {
    end: Instant;
    minutesAsleep: number;
    /** True when the wearable had no night for the day and the usual night stood in. */
    estimated: boolean;
  } | null;
  debtMinutes: number;
};

/** The median; of an even count, the lower of the two middle values. */
export function lowerMedian(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

const clock = (minutes: number) => {
  const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function energyDay({ nights, rules, day }: { nights: readonly Night[]; rules: EnergyRules; day: Day }): EnergyDay {
  // Step 1: the nights of the days before D. The night of D itself is not in the baseline.
  const first = addDays(day, -rules.baselineNights);
  const baseline = nights.filter((n) => n.day >= first && n.day < day);
  if (baseline.length < rules.minValidNights) {
    return { day, windows: [], baselineNights: baseline.length, usual: null, lastNight: null, debtMinutes: 0 };
  }

  // Step 2: lower medians. Bedtimes are counted from noon, so 23:30 and 00:30 sit side by side.
  const sleepMinutes = lowerMedian(baseline.map((n) => n.minutesAsleep));
  const bedtimeFromNoon = lowerMedian(baseline.map((n) => (parisParts(n.start).minutes - NOON + DAY_MINUTES) % DAY_MINUTES));
  const wakeMinutes = lowerMedian(baseline.map((n) => parisParts(n.end).minutes));

  // Step 3: last night, or the usual night in its place.
  const measured = nights.find((n) => n.day === day);
  const lastNight = measured
    ? { end: measured.end, minutesAsleep: measured.minutesAsleep, estimated: false }
    : { end: parisInstant(day, wakeMinutes), minutesAsleep: sleepMinutes, estimated: true };

  // Step 4.
  const debtMinutes = Math.max(0, sleepMinutes - lastNight.minutesAsleep);

  // Step 5.
  const span = (start: number, minutes: number): Interval => ({ start: toInstant(start), end: toInstant(start + minutes * MINUTE) });
  const windows = [
    // From D's first midnight until `wakeLowMinutes` after waking, so nothing is planned before the member wakes (energy-2, D-054).
    { start: parisInstant(day, 0), end: toInstant(toMillis(lastNight.end) + rules.wakeLowMinutes * MINUTE) },
    span(toMillis(parisInstant(day, minutesOfDay(rules.dipStart))), rules.dipMinutes + Math.min(debtMinutes, rules.dipMaxExtraMinutes)),
  ];
  // The usual bedtime of D's evening is `bedtimeFromNoon` minutes after D's noon.
  const eveningStart = NOON + bedtimeFromNoon - rules.eveningLowMinutesBeforeBedtime;
  if (eveningStart < DAY_MINUTES) {
    windows.push({ start: parisInstant(day, eveningStart), end: parisInstant(addDays(day, 1), 0) });
  }
  windows.sort((a, b) => toMillis(a.start) - toMillis(b.start));

  return {
    day,
    windows,
    baselineNights: baseline.length,
    usual: { sleepMinutes, bedtime: clock(NOON + bedtimeFromNoon), wakeTime: clock(wakeMinutes) },
    lastNight,
    debtMinutes,
  };
}

/** The day's windows alone. */
export const lowEnergyWindows = (input: { nights: readonly Night[]; rules: EnergyRules; day: Day }): Interval[] => energyDay(input).windows;

/**
 * The windows of `today` and of the days after it, `days` in all, as known on `today` (D-053).
 * Today's last night is the measured one when there is one. A later day's last night has not
 * happened, so it is the usual night: nights dated after `today` are not read.
 */
export function energyAhead({ nights, rules, today, days }: { nights: readonly Night[]; rules: EnergyRules; today: Day; days: number }): EnergyDay[] {
  const known = nights.filter((n) => n.day <= today);
  return Array.from({ length: days }, (_, offset) => energyDay({ nights: known, rules, day: addDays(today, offset) }));
}

/** The first day whose nights `energyAhead` reads: the start of today's baseline. */
export const energyReadsFrom = (rules: Pick<EnergyRules, "baselineNights">, today: Day): Day => addDays(today, -rules.baselineNights);

/**
 * The fixture's nights as the wearable adapter returns them (D-053): the clock times read as
 * Europe/Paris, and every night moved forward by `shiftWeeks` weeks, so weekdays line up.
 */
export function shiftedFixtureNights(fixture: WearableFixture, shiftWeeks: number): Night[] {
  const days = shiftWeeks * 7;
  const local = (stamp: string) => parisInstant(addDays(stamp.slice(0, 10), days), minutesOfDay(stamp.slice(11, 16)));
  return fixture.nights.map((n) => ({ day: addDays(n.day, days), start: local(n.start), end: local(n.end), minutesAsleep: n.minutesAsleep }));
}
