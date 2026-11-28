// GET /api/member/calendar (D-051, D-127) through the route function, against a real database.
// Needs TEST_DATABASE_URL; skipped without it. The sign-in check is the real one, reading a replaced, signed cookie.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { MemberCalendar, type CalendarReader, type Interval } from "@/contract";
import { fixtureCalendar } from "@/db/calendar";
import { fixedClock } from "@/db/clock";
import type { Database } from "@/db/event-store";
import { withFixtureFallback } from "@/db/google-calendar";
import { accounts } from "@/db/schema";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { addDays, parisInstant } from "@/domain/time";
import { signedAccount } from "../../_lib/sign-in";
import { GET } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

// Saturday 28 Nov 2026, 16:00 in Paris.
const clock = fixedClock("2026-11-28T15:00:00.000Z");
const today = "2026-11-28";
const fixture = fixtureCalendar(clock);
const testDeps: { database: Database; clock: typeof clock; calendar: CalendarReader } = { database: test?.database as Database, clock, calendar: fixture };
let cookie: string | undefined;
const TEST_KEY = "a key for the calendar route test";
vi.stubEnv("DEMO_KEY", TEST_KEY);

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => testDeps.database }));

const account = async (role: "member" | "reviewer") => {
  const id = randomUUID();
  await testDeps.database.insert(accounts).values({ id, role, firstName: role === "member" ? "Nicolas" : "Alan" });
  return id;
};
const signInAs = async (role: "member" | "reviewer") => {
  cookie = signedAccount(await account(role), TEST_KEY);
};
const read = async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  return { body, calendar: MemberCalendar.parse(body) };
};
// Each day's hours from data/slot-rules.json (slot-2, D-064): 07:00 to 22:00 at the weekend, 09:00 to 17:00 on a weekday.
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
const dayWindow = (day: string) =>
  weekend(day) ? { start: parisInstant(day, 7 * 60), end: parisInstant(day, 22 * 60) } : { start: parisInstant(day, 9 * 60), end: parisInstant(day, 17 * 60) };
const quiet = { log: () => {} };

describe.skipIf(!test)("GET /api/member/calendar", () => {
  it("answers 401 without a cookie, and with the reviewer's cookie", async () => {
    testDeps.calendar = fixture;
    cookie = undefined;
    const none = await GET();
    expect(none.status).toBe(401);
    expect((await none.json()).error.code).toBe("not_signed_in");

    await signInAs("reviewer");
    const reviewer = await GET();
    expect(reviewer.status).toBe(401);
    expect((await reviewer.json()).error.code).toBe("not_signed_in");
  });

  it("answers seven days, today in Paris first, each with its window, and the clock's now", async () => {
    testDeps.calendar = fixture;
    await signInAs("member");
    const { calendar } = await read();
    expect(calendar.now).toBe(clock.now());
    expect(calendar.days).toHaveLength(7);
    expect(calendar.days.map((d) => d.day)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(today, i)));
    for (const d of calendar.days) expect(d.window).toEqual(dayWindow(d.day));
  });

  it("with the fixture driver, today's busy times are the fixture's, and the answer says so", async () => {
    testDeps.calendar = fixture;
    await signInAs("member");
    const { calendar } = await read();
    expect(calendar.answeredBy).toBe("fixture");
    const { start, end } = dayWindow(today);
    expect(calendar.days[0].busy).toEqual(await fixture.getBusy("anyone", start, end));
    expect(calendar.days[0].busy.length).toBeGreaterThan(0);
    // The free time today starts at now, 16:00, and runs to the end of the window: nothing is busy after 09:45.
    expect(calendar.days[0].free).toEqual([{ start: clock.now(), end }]);
    // Every one of the seven days has busy times in the fixture.
    expect(calendar.days.every((d) => d.busy.length > 0)).toBe(true);
  });

  it("asks the calendar once, from today's window start to the seventh day's window end", async () => {
    const asked: [string, string][] = [];
    testDeps.calendar = { ...fixture, readBusy: async (memberId, from, to) => (asked.push([from, to]), fixture.readBusy(memberId, from, to)) };
    await signInAs("member");
    await read();
    expect(asked).toEqual([[dayWindow(today).start, dayWindow(addDays(today, 6)).end]]);
  });

  it("a Google answer that carries extra fields comes out with start and end only", async () => {
    const answer = [
      { start: parisInstant(today, 17 * 60), end: parisInstant(today, 18 * 60), summary: "Dentist", attendees: ["someone@example.com"], location: "Rue de Rivoli" },
      { start: parisInstant(addDays(today, 2), 9 * 60), end: parisInstant(addDays(today, 2), 10 * 60), calendarName: "Work" },
    ];
    const google = { getBusy: async (): Promise<Interval[]> => answer };
    testDeps.calendar = withFixtureFallback(google, fixture, quiet);
    await signInAs("member");
    const { body, calendar } = await read();
    expect(calendar.answeredBy).toBe("google");
    expect(calendar.days[0].busy).toEqual([{ start: answer[0].start, end: answer[0].end }]);
    expect(calendar.days[2].busy).toEqual([{ start: answer[1].start, end: answer[1].end }]);
    const text = JSON.stringify(body);
    for (const word of ["Dentist", "someone", "Rivoli", "Work", "summary", "attendees", "location", "calendarName"]) expect(text).not.toContain(word);
    const intervals = calendar.days.flatMap((d) => [d.window, ...d.busy, ...d.free]);
    expect(intervals.every((i) => Object.keys(i).join() === "start,end")).toBe(true);
  });

  it("answeredBy is 'fixture' when Google fails, and the busy times are the fixture's", async () => {
    testDeps.calendar = withFixtureFallback({ getBusy: async () => Promise.reject(new Error("Google's free/busy query answered 503.")) }, fixture, quiet);
    await signInAs("member");
    const { calendar } = await read();
    expect(calendar.answeredBy).toBe("fixture");
    const { start, end } = dayWindow(today);
    expect(calendar.days[0].busy).toEqual(await fixture.getBusy("anyone", start, end));
  });
});
