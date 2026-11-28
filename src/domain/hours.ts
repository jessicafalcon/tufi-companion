// A day's hours for exercise (docs/contract.md, section 5, "A day's hours"; D-064).
// Pure: the slot rules and a Paris day in, that day's window out, as Paris clock times.
import type { Day, Hours, SlotRules, Weekday } from "@/contract";

const WEEKDAYS: readonly Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** The weekday of a Paris day ('YYYY-MM-DD'). Read from the date alone, so a clock change cannot move it. */
export function weekdayOf(day: Day): Weekday {
  const weekday = WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
  if (weekday === undefined) throw new Error(`not a day: ${day}`);
  return weekday;
}

/**
 * The day's window: its weekday's `hours` entry when there is one, else `earliest` to `latest`.
 * Without `hours` every day is `earliest` to `latest`, as before slot-2.
 */
export function dayHours(rules: Pick<SlotRules, "earliest" | "latest" | "hours">, day: Day): Hours {
  const own = rules.hours?.[weekdayOf(day)];
  return own ? { earliest: own.earliest, latest: own.latest } : { earliest: rules.earliest, latest: rules.latest };
}
