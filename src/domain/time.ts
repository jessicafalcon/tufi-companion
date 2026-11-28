// Time helpers for the rules. Pure: every function takes the instant it works on.
// A day runs midnight to midnight in Europe/Paris.
import { TIMEZONE, type Day, type Instant } from "@/contract";

const partsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIMEZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const MINUTE = 60_000;

export function toMillis(instant: Instant): number {
  return new Date(instant).getTime();
}

export function toInstant(millis: number): Instant {
  return new Date(millis).toISOString();
}

/** The Paris date and the minutes since Paris midnight of an instant. */
export function parisParts(instant: Instant): { day: Day; minutes: number } {
  const parts = Object.fromEntries(partsFormat.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function parisDay(instant: Instant): Day {
  return parisParts(instant).day;
}

/** The instant at which the Paris clock shows `minutes` after midnight on `day`. */
export function parisInstant(day: Day, minutes: number): Instant {
  const wanted = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) + minutes * MINUTE;
  let guess = wanted;
  // Two passes settle the offset, including on the days the clocks change.
  for (let pass = 0; pass < 2; pass += 1) {
    const shown = parisParts(toInstant(guess));
    const shownAsUtc =
      Date.UTC(Number(shown.day.slice(0, 4)), Number(shown.day.slice(5, 7)) - 1, Number(shown.day.slice(8, 10))) +
      shown.minutes * MINUTE;
    guess += wanted - shownAsUtc;
  }
  return toInstant(guess);
}

/** The Paris date `days` after `day`. */
export function addDays(day: Day, days: number): Day {
  const utc = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + days);
  return new Date(utc).toISOString().slice(0, 10);
}

/** 'HH:MM' to minutes after midnight. */
export function minutesOfDay(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** Midnight at the end of the instant's Paris day. A circle link expires then. */
export function endOfParisDay(instant: Instant): Instant {
  return parisInstant(addDays(parisDay(instant), 1), 0);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** '16:10' on the Paris clock. */
export function timeLabel(instant: Instant): string {
  const { minutes } = parisParts(instant);
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** 'today', 'yesterday', 'Wednesday' for the five days before that, otherwise '25 Nov'. The same words as the screens use. */
export function dayLabel(day: Day, today: Day): string {
  const date = new Date(`${day}T00:00:00Z`);
  const daysAgo = Math.round((Date.parse(`${today}T00:00:00Z`) - date.getTime()) / 86_400_000);
  if (daysAgo === 0) return "today";
  if (daysAgo === 1) return "yesterday";
  if (daysAgo > 1 && daysAgo < 7) return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long" }).format(date);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(date);
}

/** 'this morning at 10:00', 'this afternoon at 16:10', 'this evening at 20:05', or 'on Wednesday at 10:00' for another day. */
export function slotLabel(instant: Instant, today: Day): string {
  const { day, minutes } = parisParts(instant);
  const time = timeLabel(instant);
  if (day !== today) return `${day > today && addDays(today, 1) === day ? "tomorrow" : `on ${dayLabel(day, today)}`} at ${time}`;
  return `this ${minutes < 12 * 60 ? "morning" : minutes < 18 * 60 ? "afternoon" : "evening"} at ${time}`;
}
