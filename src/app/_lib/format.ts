// How times and days are written on screen. Presentation only: no rule lives here.
import { TIMEZONE } from "@/contract";

/** The day in Paris at this instant, as YYYY-MM-DD. */
export function parisDay(instant: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date(instant));
}

/** 16:10, on the clock in Paris. */
export function timeLabel(instant: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant));
}

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/**
 * The clock in Paris at this instant, as minutes from the midnight of `day` (also a Paris day): 10:00 that
 * day is 600, 00:00 the next day 1440. Wall-clock minutes, so on the day of a clock change 10:00 is still 600 (D-242).
 */
export function parisClockMinutes(instant: string, day: string): number {
  const parts = Object.fromEntries(CLOCK.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  const days = Math.round((Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
  return days * 1440 + Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60;
}

/** "today", "yesterday", "Wednesday" for the six days before, otherwise "25 Nov". */
export function dayLabel(day: string, today: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const daysAgo = Math.round((Date.parse(`${today}T00:00:00Z`) - date.getTime()) / 86_400_000);
  if (daysAgo === 0) return "today";
  if (daysAgo === 1) return "yesterday";
  if (daysAgo > 1 && daysAgo < 7) return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long" }).format(date);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(date);
}

/** "Sun 29": the short weekday and the date of a day, for the week grid's headings (D-220). */
export function shortDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}

/** "Saturday, November 28": a day as the header of Today writes it (D-059). */
export function headerDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}

/** "Today, November 28": the date under Today's greeting (D-075). */
export function todayDateLabel(day: string): string {
  return `Today, ${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(`${day}T12:00:00Z`))}`;
}

/** "Saturday 28 November": a day as the calendar's header writes the week's ends (D-232). */
export function fullDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${day}T12:00:00Z`));
}

/** "Wednesday" for "wednesday", "Today" for "today": a label that starts a line. */
export const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
