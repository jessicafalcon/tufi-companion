// The reset as a polling screen sees it: one step. A read made at any moment during a reset
// finds the state before it or the state after it, and never writes into a half-reset database.
// Needs TEST_DATABASE_URL; skipped without it. Runs in a database of its own (see
// openResetTestDatabase), because the reset empties whole tables.
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId, type CalendarAdapter, type Interval } from "@/contract";
import { parisInstant, timeLabel } from "@/domain/time";
import { fixtureCalendar } from "./calendar";
import { fixedClock } from "./clock";
import { readStream, type Database } from "./event-store";
import { demoToken, fingerprint, loadSeed, planDemoSeedFromCalendar, resetDemo } from "./seed";
import { openResetTestDatabase } from "./testing/database";
import { scorecard } from "./workflow/berries";
import { circleViewForToken } from "./workflow/circle";
import { validationChannel } from "./workflow/routine";
import { memberToday, physicianLogFor } from "./workflow/today";

const test = await openResetTestDatabase();
afterAll(async () => {
  await test?.close();
});

describe.skipIf(!test)("a reset beside a polling screen", () => {
  const database = test?.database as Database;
  // Saturday 28 Nov 2026, 16:05 in Paris.
  const clock = fixedClock("2026-11-28T15:05:00.000Z");
  const deps = { database, clock, calendar: fixtureCalendar(clock) };
  const seed = loadSeed();

  /** The five reads the screens poll, as their routes make them. */
  const reads = {
    "GET /member/today": () => memberToday(deps, seed.member.id),
    "GET /member/scorecard": () => scorecard(deps, seed.member.id),
    "GET /member/physician-log": () => physicianLogFor(deps, seed.member.id),
    "GET /circle/[token]": () => circleViewForToken(deps, demoToken(seed.circle[0].id)),
    "GET /reviewer/queue": () => validationChannel(deps, seed.reviewer.id).listRequests(),
  };
  const readAll = async () => Object.fromEntries(await Promise.all(Object.entries(reads).map(async ([name, read]) => [name, await read()])));
  const draftedRoutines = async () =>
    (test as NonNullable<typeof test>).sql<{ n: number }[]>`select count(*)::int as n from events where type = 'routine_drafted'`.then((rows) => rows[0].n);

  it("a read made while the reset is half-way sees the whole state from before it", async () => {
    const { sql, url } = test as NonNullable<typeof test>;
    const plan = await planDemoSeedFromCalendar(deps.calendar, clock, seed);
    const first = await resetDemo(database, clock, deps.calendar, seed);
    // The state before the second reset: the seed, plus the slot that the member's poll proposed.
    const before = await readAll();
    const printBefore = await fingerprint(database);
    expect(printBefore).not.toBe(first.fingerprint);

    // Another connection holds the lock of one stream the seed writes, so the reset cannot
    // finish. It is the stream whose lock the reset asks for first (an earlier day's), so the
    // reset holds no lock of its own yet and this test does not hold up its own reads.
    // Whatever the reset has done by then is what a reader can catch it at.
    const [held] = plan.events.map((event) => `${event.stream}:${event.streamId}`).sort();
    const blocker = postgres(url, { max: 1, onnotice: () => {} });
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked = () => {};
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const holding = blocker.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${held}, 0))`;
      locked();
      await released;
    });
    await isLocked;

    try {
      let finished = false;
      const reset = resetDemo(database, clock, deps.calendar, seed).finally(() => (finished = true));
      reset.catch(() => {});
      // Wait until the reset is waiting for that lock.
      for (let tries = 0; ; tries++) {
        const [{ waiting }] = await sql<{ waiting: number }[]>`
          select count(*)::int as waiting from pg_locks
          where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())`;
        if (waiting > 0) break;
        if (tries > 200) throw new Error("the reset never reached the held lock");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(finished).toBe(false);

      // Half-way through the reset, every row and every read is as before it.
      expect(await fingerprint(database)).toBe(printBefore);
      expect(await readAll()).toEqual(before);
      expect(await draftedRoutines()).toBe(1);

      release();
      await holding;
      const second = await reset;
      // The reset then gives the same start as the first one, with one routine.
      expect(second.fingerprint).toBe(first.fingerprint);
      expect(await fingerprint(database)).toBe(first.fingerprint);
      expect(await draftedRoutines()).toBe(1);
    } finally {
      release();
      await holding.catch(() => {});
      await blocker.end();
    }
  });

  it("reads that run all through ten resets never fail, and each reset gives the same start", async () => {
    const first = await resetDemo(database, clock, deps.calendar, seed);
    const failures: string[] = [];
    let readsMade = 0;
    let running = true;
    const poll = async (name: keyof typeof reads) => {
      while (running) {
        try {
          await reads[name]();
          readsMade += 1;
        } catch (error) {
          failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    };
    // Two polls of the member's today, since it is the read that can write, and one of each other.
    const polls = [poll("GET /member/today"), ...(Object.keys(reads) as (keyof typeof reads)[]).map(poll)];

    const prints: string[] = [];
    const resetFailures: string[] = [];
    for (let round = 0; round < 10; round++) {
      try {
        prints.push((await resetDemo(database, clock, deps.calendar, seed)).fingerprint);
      } catch (error) {
        resetFailures.push(error instanceof Error ? error.message : String(error));
      }
    }
    running = false;
    await Promise.all(polls);

    expect(resetFailures).toEqual([]);
    expect([...new Set(failures)]).toEqual([]);
    expect(prints).toEqual(Array(10).fill(first.fingerprint));
    expect(readsMade).toBeGreaterThan(20);
    // No read drafted a routine of its own beside the seeded one.
    expect(await draftedRoutines()).toBe(1);
  }, 60_000);
});

describe.skipIf(!test)("the reset places the missed slot from the calendar (D-052)", () => {
  const database = test?.database as Database;
  const clock = fixedClock("2026-11-28T15:05:00.000Z"); // 16:05 in Paris
  const paris = (time: string) => parisInstant("2026-11-28", Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
  const seed = loadSeed();
  const todayStream = { stream: "day" as const, streamId: dayStreamId(seed.member.id, "2026-11-28") };
  const calendarOf = (busy: Interval[]): CalendarAdapter => ({ getBusy: async () => busy });

  it("with the fixture, the missed slot is 10:00, and two resets give the same start", async () => {
    const first = await resetDemo(database, clock, fixtureCalendar(clock), seed);
    const events = await readStream(database, todayStream);
    expect(events.map((e) => `${e.type} ${timeLabel(String((e.payload as { start: string }).start))}`)).toEqual(["slot_proposed 10:00", "slot_skipped 10:00"]);
    expect((await resetDemo(database, clock, fixtureCalendar(clock), seed)).fingerprint).toBe(first.fingerprint);
  });

  it("with a calendar busy at 10:00, the missed slot moves, the member's screen follows the event, and the sentence names neither slot (D-066)", async () => {
    const busyAtTen = calendarOf([{ start: paris("09:30"), end: paris("10:25") }]);
    await resetDemo(database, clock, busyAtTen, seed);
    const events = await readStream(database, todayStream);
    expect(events.map((e) => `${e.type} ${timeLabel(String((e.payload as { start: string }).start))}`)).toEqual(["slot_proposed 10:25", "slot_skipped 10:25"]);
    const today = await memberToday({ database, clock, calendar: busyAtTen }, seed.member.id);
    expect(today.day.skippedSlots).toEqual([{ start: paris("10:25") }]);
    // Since D-066 the sentence never names the missed slot: neither the moved one nor the usual 10:00.
    expect(today.day.slotSentence?.text).not.toMatch(/10:25|10:00|missed/);
  });

  it("with no free slot from 10:00 that has passed, the reset writes no slot events, and the day starts at no_slot", async () => {
    await resetDemo(database, clock, calendarOf([{ start: paris("10:00"), end: paris("17:00") }]), seed);
    expect(await readStream(database, todayStream)).toEqual([]);
  });

  it("the calendar is read before the reset's transaction opens, and a poll is not held up while it answers", async () => {
    const reset = fixtureCalendar(clock);
    await resetDemo(database, clock, reset, seed);
    const deps = { database, clock, calendar: reset };
    await memberToday(deps, seed.member.id); // the poll proposes its slot once
    const before = await memberToday(deps, seed.member.id);

    // The order of things, as the reset does them.
    const order: string[] = [];
    const watched = new Proxy(database, {
      get(target, property) {
        const value = Reflect.get(target, property);
        if (property === "transaction") return (...args: Parameters<Database["transaction"]>) => (order.push("transaction opened"), target.transaction(...args));
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    let asked = () => {};
    const isAsked = new Promise<void>((resolve) => (asked = resolve));
    const slowCalendar: CalendarAdapter = {
      async getBusy(memberId, from, to) {
        order.push("calendar asked");
        asked();
        await answered;
        order.push("calendar answered");
        return reset.getBusy(memberId, from, to);
      },
    };

    const running = resetDemo(watched, clock, slowCalendar, seed);
    await isAsked;
    // While the calendar is slow, the reset holds no lock: the member's poll answers, as before.
    expect(order).toEqual(["calendar asked"]);
    expect(await memberToday(deps, seed.member.id)).toEqual(before);
    answer();
    await running;
    expect(order).toEqual(["calendar asked", "calendar answered", "transaction opened"]);
  });
});
