// The slot rule (docs/contract.md, section 5; D-035). Pure: busy times, rules and "now" in, a slot out.
//
// 1. If the member is free now for the slot's length, the slot starts now.
// 2. Otherwise the first free interval that starts on the grid and ends by `latest`.
// 3. If today has none, the first one tomorrow.
// `earliest` and `latest` are the window of the day concerned (D-064, `dayHours`): today's for
// "now" and today's starts, tomorrow's for tomorrow's.
// A slot the member skipped is not offered again: the next one starts after it ends.
//
// Two ways to pick (D-053). Without `energy` in the input (SLOT_PICK=now, the default) the rule is
// the one above and the result carries no reason. With it (SLOT_PICK=energy) the candidates are the
// same, in the same order. Free now is always the slot (D-054); when the member is not free now,
// a later candidate that touches a low-energy window of its day is refused.
import type { Day, Instant, Interval, SlotReason, SlotRules } from "@/contract";
import { dayHours } from "./hours";
import { addDays, minutesOfDay, parisDay, parisInstant, toInstant, toMillis } from "./time";

const MINUTE = 60_000;

export type SlotInput = {
  rules: SlotRules;
  now: Instant;
  /** Busy intervals covering now until the end of tomorrow. */
  busy: readonly Interval[];
  /** The starts of the slots already skipped. */
  skipped: readonly { start: Instant }[];
  /**
   * Only with SLOT_PICK=energy (D-053): the low-energy windows of today and of tomorrow, from the
   * energy rule. An empty list is a day without windows. Left out, the rule is the plain one.
   */
  energy?: { today: readonly Interval[]; tomorrow: readonly Interval[] };
};

export type Slot = {
  start: Instant;
  end: Instant;
  /** True when the slot starts at the current minute: "you are free now". */
  isNow: boolean;
  /** Only in energy mode: 'free_and_energy' when the slot also touches no low-energy window. */
  reason?: SlotReason;
};

/** A test of whether a slot of `length` starting at a given millisecond touches no busy interval. */
function freeTest(busy: readonly Interval[], length: number): (start: number) => boolean {
  const busyMillis = busy.map((b) => ({ start: toMillis(b.start), end: toMillis(b.end) }));
  return (start) => busyMillis.every((b) => b.end <= start || b.start >= start + length);
}

/** The first grid time at or after `from`. The grid is counted from the day's Paris midnight. */
const firstOnGrid = (midnight: number, from: number, grid: number) => midnight + Math.ceil((from - midnight) / grid) * grid;

/** The day's Paris midnight and its window (D-064), in milliseconds. */
function dayWindow(rules: SlotRules, day: Day): { midnight: number; opens: number; closes: number } {
  const hours = dayHours(rules, day);
  return {
    midnight: toMillis(parisInstant(day, 0)),
    opens: toMillis(parisInstant(day, minutesOfDay(hours.earliest))),
    closes: toMillis(parisInstant(day, minutesOfDay(hours.latest))),
  };
}

type Candidate = { start: number; isNow: boolean; dayIndex: 0 | 1 };

/** Every slot the plain rule could return, in its order: now if free, the free grid starts today, then tomorrow's. */
function* candidates({ rules, now, busy, skipped }: SlotInput): Generator<Candidate> {
  const length = rules.lengthMinutes * MINUTE;
  const grid = rules.gridMinutes * MINUTE;
  const thisMinute = Math.floor(toMillis(now) / MINUTE) * MINUTE;
  const isFree = freeTest(busy, length);

  // Not before now, and not before the end of any slot already skipped.
  const notBefore = Math.max(thisMinute, ...skipped.map((s) => toMillis(s.start) + length));

  const today = parisDay(now);
  for (const dayIndex of [0, 1] as const) {
    // Each day's own window: today's for "now" and today's starts, tomorrow's for tomorrow's.
    const { midnight, opens, closes } = dayWindow(rules, addDays(today, dayIndex));

    // Rule 1: free now.
    if (dayIndex === 0 && notBefore === thisMinute && thisMinute >= opens && thisMinute + length <= closes && isFree(thisMinute)) {
      yield { start: thisMinute, isNow: true, dayIndex };
    }

    // Rules 2 and 3: the free starts on the grid.
    const from = Math.max(opens, notBefore);
    for (let start = firstOnGrid(midnight, from, grid); start + length <= closes; start += grid) {
      if (isFree(start)) yield { start, isNow: false, dayIndex };
    }
  }
}

export function nextSlot(input: SlotInput): Slot | null {
  const length = input.rules.lengthMinutes * MINUTE;
  const slot = (c: Candidate): Slot => ({ start: toInstant(c.start), end: toInstant(c.start + length), isNow: c.isNow });

  // The plain rule: the first candidate.
  const { value: first } = candidates(input).next();
  if (!input.energy) return first ? slot(first) : null;
  if (!first) return null;

  // Energy mode (D-053, as changed by D-054).
  // A slot touches a window when it starts before the window ends and ends after it starts.
  const windows = [input.energy.today, input.energy.tomorrow].map((day) => day.map((w) => ({ start: toMillis(w.start), end: toMillis(w.end) })));
  const clear = (c: Candidate) => windows[c.dayIndex].length > 0 && windows[c.dayIndex].every((w) => c.start >= w.end || c.start + length <= w.start);

  // 1. Free now is the slot, always: a member who opens Tufi is never sent to a later time.
  //    The windows only decide what is said about it.
  if (first.isNow) return { ...slot(first), reason: clear(first) ? "free_and_energy" : "free" };

  // 2. Not free now: the first candidate that touches no window of its day.
  for (const c of candidates(input)) {
    // A day without windows follows the plain rule: nothing later is preferred to it.
    if (windows[c.dayIndex].length === 0) break;
    if (clear(c)) return { ...slot(c), reason: "free_and_energy" };
  }
  // No candidate passed, or the day has no windows: the first candidate.
  return { ...slot(first), reason: "free" };
}

export type PlannedSlotInput = {
  rules: SlotRules;
  day: Day;
  /** Busy intervals covering the day's window (its own hours, D-064). */
  busy: readonly Interval[];
  /** The day's low-energy windows, from the energy rule. Empty: the day has none. */
  lowEnergy: readonly Interval[];
};

/**
 * The planned slot of a day (D-054): the first free start on the grid inside the day's window
 * whose slot touches no low-energy window. It is when Tufi would send the nudge. It does not read
 * "now" or the skipped slots, so today's may lie in the past. Null when the day has no windows
 * or no such slot. Never stored: computed on every read.
 */
export function plannedSlot({ rules, day, busy, lowEnergy }: PlannedSlotInput): Interval | null {
  if (lowEnergy.length === 0) return null;
  const length = rules.lengthMinutes * MINUTE;
  const grid = rules.gridMinutes * MINUTE;
  const isFree = freeTest(busy, length);
  const hasEnergy = freeTest(lowEnergy, length);
  const { midnight, opens, closes } = dayWindow(rules, day);
  for (let start = firstOnGrid(midnight, opens, grid); start + length <= closes; start += grid) {
    if (isFree(start) && hasEnergy(start)) return { start: toInstant(start), end: toInstant(start + length) };
  }
  return null;
}

/** How far ahead the rule may look: the end of tomorrow's window (D-064). The adapter is asked for busy times up to here. */
export function slotHorizon(rules: SlotRules, now: Instant): Instant {
  return toInstant(dayWindow(rules, addDays(parisDay(now), 1)).closes);
}

export type MissedSlotInput = {
  rules: SlotRules;
  now: Instant;
  /** Today's busy intervals, at least from the preferred start until now. */
  busy: readonly Interval[];
  /** The seed's preferred start, 'HH:MM' in Europe/Paris (`missedSlot.start` of data/seed.json). */
  preferredStart: string;
};

/**
 * The seed's missed slot (D-052, D-128): the first free slot of `lengthMinutes` on the slot rule's
 * grid that starts at or after the preferred start today and has ended by now (and by today's `latest`, D-064).
 * Null when there is none: a reset before the preferred slot has passed, or a morning busy until now.
 */
export function seedMissedSlot({ rules, now, busy, preferredStart }: MissedSlotInput): Interval | null {
  const length = rules.lengthMinutes * MINUTE;
  const grid = rules.gridMinutes * MINUTE;
  const isFree = freeTest(busy, length);
  const today = parisDay(now);
  // Today's window (D-064).
  const { midnight, opens, closes } = dayWindow(rules, today);
  const from = Math.max(opens, toMillis(parisInstant(today, minutesOfDay(preferredStart))));
  const until = Math.min(closes, toMillis(now));
  for (let start = firstOnGrid(midnight, from, grid); start + length <= until; start += grid) {
    if (isFree(start)) return { start: toInstant(start), end: toInstant(start + length) };
  }
  return null;
}
