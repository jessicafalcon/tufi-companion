// The week's busy and free times (docs/contract.md, section 7, `MemberCalendar`; D-051, D-127).
// Pure: the slot rules, the busy intervals and "now" in, seven days out. Beside the slot rule,
// whose window (earliest to latest, Europe/Paris) and length it reads.
//
// 1. Seven days, today in Europe/Paris first.
// 2. Each day's window is its own hours (D-064, `dayHours`): its weekday's entry, else `earliest` to `latest`.
// 3. Busy: each interval clipped to the window, overlapping or touching intervals merged.
// 4. Free: the window minus the busy times, starting no earlier than now, in gaps of at least `lengthMinutes`.
// 5. Low energy (D-053), only when the day's windows are passed in and the day has some: each
//    window clipped to the day's window, overlapping or touching ones merged.
// 6. The planned slot (D-054), for such a day: the first free grid start in the window that touches
//    no low-energy window. Today's is computed over the whole day, so it may lie in the past.
import type { Day, Instant, Interval, SlotRules } from "@/contract";
import { dayHours } from "./hours";
import { plannedSlot } from "./slot";
import { addDays, minutesOfDay, parisDay, parisInstant, toInstant, toMillis } from "./time";

const MINUTE = 60_000;
export const WEEK_DAYS = 7;

export type WeekDay = { day: Day; window: Interval; busy: Interval[]; free: Interval[]; lowEnergy?: Interval[]; plannedSlot?: Interval };

type Span = { start: number; end: number };

const windowOf = (rules: Pick<SlotRules, "earliest" | "latest" | "hours">, day: Day): Span => {
  const hours = dayHours(rules, day);
  return { start: toMillis(parisInstant(day, minutesOfDay(hours.earliest))), end: toMillis(parisInstant(day, minutesOfDay(hours.latest))) };
};

const interval = (span: Span): Interval => ({ start: toInstant(span.start), end: toInstant(span.end) });

/** The range to ask the calendar for: today's window start to the seventh day's window end. */
export function weekRange(rules: Pick<SlotRules, "earliest" | "latest" | "hours">, now: Instant): Interval {
  const today = parisDay(now);
  return { start: interval(windowOf(rules, today)).start, end: interval(windowOf(rules, addDays(today, WEEK_DAYS - 1))).end };
}

/** Clips to the window, drops what is left empty, sorts, and merges intervals that overlap or touch. */
function busyIn(window: Span, busy: readonly Span[]): Span[] {
  const clipped = busy
    .map((b) => ({ start: Math.max(b.start, window.start), end: Math.min(b.end, window.end) }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const b of clipped) {
    const last = merged.at(-1);
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else merged.push({ ...b });
  }
  return merged;
}

/** The gaps of the window between the merged busy times, from `notBefore`, of at least `minLength`. */
function freeIn(window: Span, busy: readonly Span[], notBefore: number, minLength: number): Span[] {
  const gaps: Span[] = [];
  let cursor = window.start;
  for (const b of [...busy, { start: window.end, end: window.end }]) {
    const start = Math.max(cursor, notBefore);
    if (b.start - start >= minLength) gaps.push({ start, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  return gaps;
}

export function weekCalendar({
  rules,
  now,
  busy,
  lowEnergy,
}: {
  rules: SlotRules;
  now: Instant;
  busy: readonly Interval[];
  /** Only with SLOT_PICK=energy: each of the seven days' low-energy windows, today first. An empty list is a day without windows. */
  lowEnergy?: readonly (readonly Interval[])[];
}): WeekDay[] {
  const nowMillis = toMillis(now);
  const length = rules.lengthMinutes * MINUTE;
  // Start and end only: whatever else an interval carried is not read.
  const spans = busy.map((b) => ({ start: toMillis(b.start), end: toMillis(b.end) }));
  const today = parisDay(now);
  return Array.from({ length: WEEK_DAYS }, (_, offset) => {
    const day = addDays(today, offset);
    const window = windowOf(rules, day);
    const dayBusy = busyIn(window, spans);
    const dayLow = lowEnergy?.[offset] ?? [];
    // Null when the day has no windows, or no free slot outside them.
    const planned = plannedSlot({ rules, day, busy: dayBusy.map(interval), lowEnergy: dayLow.map((w) => ({ start: w.start, end: w.end })) });
    return {
      day,
      window: interval(window),
      busy: dayBusy.map(interval),
      free: freeIn(window, dayBusy, nowMillis, length).map(interval),
      // A day without windows carries no list at all.
      ...(planned && { plannedSlot: planned }),
      ...(dayLow.length > 0 && { lowEnergy: busyIn(window, dayLow.map((w) => ({ start: toMillis(w.start), end: toMillis(w.end) }))).map(interval) }),
    };
  });
}
