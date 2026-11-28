// "What Tufi looked at" on Today (D-059, D-232): three figures read off what the server sent. They are
// presentation only: a count of the history's entries, and two clock times taken from the calendar's answer.
import type { MemberCalendar, MemberToday } from "@/contract";
import { timeLabel } from "../_lib/format";

/** The Monday and the Sunday of the week (Monday to Sunday) that holds `day`, as YYYY-MM-DD. */
export function weekOf(day: string): { monday: string; sunday: string } {
  const date = new Date(`${day}T12:00:00Z`);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  const at = (offset: number) => new Date(date.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  return { monday: at(-sinceMonday), sunday: at(6 - sinceMonday) };
}

/** How many aches of the history were reported in this week in Paris, Monday to Sunday. */
export function achesThisWeek(history: MemberToday["history"], todayDay: string): number {
  const { monday, sunday } = weekOf(todayDay);
  return history.filter((h) => h.reportedOn >= monday && h.reportedOn <= sunday).length;
}

/** The start of today's first free interval as the calendar answered, or null when today has none. */
export function firstFreeToday(calendar: MemberCalendar): string | null {
  const first = calendar.days[0]?.free[0];
  return first ? timeLabel(first.start) : null;
}

/**
 * The start of the next interval of lower energy today that begins after the screen's clock. Null when
 * today has none, or none still to begin. `hasDips` says whether today has any at all.
 */
export function nextEnergyDip(calendar: MemberCalendar, now: string): { hasDips: boolean; next: string | null } {
  const dips = calendar.days[0]?.lowEnergy ?? [];
  const next = dips.find((d) => Date.parse(d.start) > Date.parse(now));
  return { hasDips: dips.length > 0, next: next ? timeLabel(next.start) : null };
}
