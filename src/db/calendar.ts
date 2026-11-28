// The calendar adapter (docs/contract.md, section 8). Free and busy times only, never titles.
// Two drivers, chosen by CALENDAR_DRIVER: 'fixture' (here, and the fallback) and 'google' (./google-calendar.ts, task 4.5).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { CalendarReader, Clock, Interval } from "@/contract";
import { addDays, minutesOfDay, parisDay, parisInstant, toMillis } from "@/domain/time";
import { dataDir } from "./data-files";
import type { Database } from "./event-store";
import { googleCalendar, googleConfig, withFixtureFallback } from "./google-calendar";

const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** data/fixtures/calendar.json: busy intervals relative to today in Europe/Paris. */
export const CalendarFixture = z.object({
  version: z.string().min(1),
  timezone: z.literal("Europe/Paris"),
  note: z.string().optional(),
  busy: z.array(z.object({ dayOffset: z.number().int(), start: TimeOfDay, end: TimeOfDay })),
});
export type CalendarFixture = z.infer<typeof CalendarFixture>;

/** The fixture driver. "Today" comes from the clock, so the same file works on any day. */
export function fixtureCalendar(clock: Clock, fixture: CalendarFixture = loadCalendarFixture()): CalendarReader {
  const getBusy = async (_memberId: string, from: string, to: string): Promise<Interval[]> => {
    const today = parisDay(clock.now());
    return fixture.busy
      .map((b) => {
        const day = addDays(today, b.dayOffset);
        return { start: parisInstant(day, minutesOfDay(b.start)), end: parisInstant(day, minutesOfDay(b.end)) };
      })
      .filter((b) => toMillis(b.end) > toMillis(from) && toMillis(b.start) < toMillis(to))
      .sort((a, b) => toMillis(a.start) - toMillis(b.start));
  };
  return {
    getBusy,
    // The fixture is the driver: its answer is sample data (D-051).
    async readBusy(memberId, from, to) {
      return { busy: await getBusy(memberId, from, to), answeredBy: "fixture" };
    },
  };
}

export function loadCalendarFixture(path = join(dataDir(), "fixtures", "calendar.json")): CalendarFixture {
  return CalendarFixture.parse(JSON.parse(readFileSync(path, "utf8")));
}

/**
 * The adapter for this process, chosen by CALENDAR_DRIVER.
 * - `fixture` (the default, and anything unset): data/fixtures/calendar.json.
 * - `google`: the member's Google calendar, with the fixture as the fallback whenever Google
 *   cannot answer. If the three Google variables are not all set, it is the fixture alone.
 */
export function calendarAdapter(clock: Clock, database?: Database, env: Record<string, string | undefined> = process.env): CalendarReader {
  const driver = env.CALENDAR_DRIVER || "fixture";
  const fixture = fixtureCalendar(clock);
  if (driver === "fixture") return fixture;
  if (driver !== "google") throw new Error(`CALENDAR_DRIVER="${driver}" is not a driver. Use "fixture" or "google".`);
  const config = googleConfig(env);
  if (!config || !database) {
    return withFixtureFallback({ getBusy: async () => Promise.reject(new Error("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET or TOKEN_ENCRYPTION_KEY is not set")) }, fixture);
  }
  return withFixtureFallback(googleCalendar({ database, clock, config }), fixture);
}
