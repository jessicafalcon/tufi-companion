// Writes the seeded start of the demo. The plan comes from src/domain/seed.ts; this file
// only writes it, and every event still goes through the transition check of the event store.
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { CalendarAdapter, Clock, Interval } from "@/contract";
import { Seed, seedPlan, type PlannedEvent, type SeedPlan } from "@/domain/seed";
import { dayHours } from "@/domain/hours";
import { seedMissedSlot } from "@/domain/slot";
import { minutesOfDay, parisDay, parisInstant, toMillis } from "@/domain/time";
import { dataDir, loadBerryRules, loadExercises, loadSlotRules } from "./data-files";
import { lockStreams, withStream, type Database, type Executor, type NewEvent, type Transaction } from "./event-store";
import { accounts, circleLinks, reps, validationRequests } from "./schema";
import { hashToken } from "./workflow/circle";

export const loadSeed = (path = join(dataDir(), "seed.json")): Seed => Seed.parse(JSON.parse(readFileSync(path, "utf8")));

const databaseVersion = () =>
  z.object({ version: z.string() }).parse(JSON.parse(readFileSync(join(dataDir(), "exercise-database.json"), "utf8"))).version;

/**
 * Today's missed slot, from the calendar (D-052, D-128): the busy times from the preferred start
 * until now, read through the adapter, and the rule's choice among them. Call it before any
 * transaction opens: with the Google driver it can wait up to 4.5 s. When no slot could have
 * passed yet (a reset before 10:10), the calendar is not asked.
 */
export async function readMissedSlot(calendar: CalendarAdapter, clock: Clock, seed: Seed = loadSeed()): Promise<Interval | null> {
  const now = clock.now();
  const rules = loadSlotRules().data;
  const preferredStart = seed.missedSlot.start;
  if (!seedMissedSlot({ rules, now, busy: [], preferredStart })) return null;
  const today = parisDay(now);
  // Today's hours (D-064): the read starts where the rule's first start can be.
  const from = parisInstant(today, Math.max(minutesOfDay(dayHours(rules, today).earliest), minutesOfDay(preferredStart)));
  const busy = toMillis(from) < toMillis(now) ? await calendar.getBusy(seed.member.id, from, now) : [];
  return seedMissedSlot({ rules, now, busy, preferredStart });
}

/** The plan for the seed file and the real data files, relative to the clock's today, with the missed slot given. */
export function planDemoSeed(clock: Clock, missedSlot: Interval | null, seed: Seed = loadSeed()): SeedPlan {
  return seedPlan({
    seed,
    now: clock.now(),
    exercises: loadExercises(),
    berryRules: loadBerryRules(),
    slotRules: loadSlotRules(),
    databaseVersion: `exercise-database-${databaseVersion()}`,
    missedSlot,
  });
}

/** Reads the calendar, then plans. Outside any transaction. */
export async function planDemoSeedFromCalendar(calendar: CalendarAdapter, clock: Clock, seed: Seed = loadSeed()): Promise<SeedPlan> {
  return planDemoSeed(clock, await readMissedSlot(calendar, clock, seed), seed);
}

/**
 * A circle member's link token, derived from DEMO_KEY and the account id, so the same key gives
 * the same three addresses after every reset and no token is stored anywhere. Without a key the
 * tokens are guessable, which is acceptable only on a developer's machine.
 */
export function demoToken(circleAccountId: string, key = process.env.DEMO_KEY ?? ""): string {
  return createHmac("sha256", key || "tufi-local-demo").update(`circle-link:${circleAccountId}`).digest("base64url");
}

/**
 * Writes a plan into a database that does not hold it yet. Given a database it writes in several
 * transactions, so only the reset, which passes its own transaction, may run it beside readers.
 */
export async function applySeed(database: Executor, clock: Clock, plan: SeedPlan, tokenFor: (circleAccountId: string) => string = demoToken): Promise<void> {
  // An account can already be there: the reset keeps one that owns a calendar token. It takes the seed's names (D-141).
  await database
    .insert(accounts)
    .values(plan.accounts)
    .onConflictDoUpdate({ target: accounts.id, set: { role: sql`excluded.role`, firstName: sql`excluded.first_name` } });
  await database.insert(circleLinks).values(
    plan.circleLinks.map((link) => ({
      id: link.id,
      memberId: link.memberId,
      circleAccountId: link.circleAccountId,
      tokenHash: hashToken(tokenFor(link.circleAccountId)),
      expiresAt: new Date(link.expiresAt),
    })),
  );
  const request = plan.validationRequest;
  await database.insert(validationRequests).values({
    id: request.id,
    routineId: request.routineId,
    status: request.status,
    requestedAt: new Date(request.requestedAt),
    decidedAt: new Date(request.decidedAt),
    reviewerId: request.reviewerId,
    note: null,
  });
  if (plan.reps.length > 0) {
    await database.insert(reps).values(plan.reps.map((rep) => ({ ...rep, trace: null, receivedAt: new Date(rep.receivedAt) })));
  }

  // Events, stream by stream in the plan's order. Each one passes the transition check.
  const streams = new Map<string, PlannedEvent[]>();
  for (const event of plan.events) {
    const key = `${event.stream} ${event.streamId}`;
    streams.set(key, [...(streams.get(key) ?? []), event]);
  }
  for (const planned of streams.values()) {
    const { stream, streamId } = planned[0];
    await withStream(database, { stream, streamId }, clock, async (open) => {
      for (const event of planned) {
        await open.append({ id: event.id, type: event.type, payload: event.payload, actor: event.actor, actorId: event.actorId, isSample: event.isSample, occurredAt: event.occurredAt } as NewEvent);
      }
    });
  }
}

// --- Reset -------------------------------------------------------------------------------------

const resetTables = sql`events, reps, validation_requests, circle_links`;
const lockWaitMs = 100;
const lockTries = 100;

const isLockTimeout = (error: unknown): boolean => {
  for (let e = error as { code?: string; cause?: unknown } | null | undefined, depth = 0; e && depth < 5; e = e.cause as typeof e, depth++) {
    if (e.code === "55P03") return true; // lock_not_available
  }
  return false;
};

/**
 * Locks the tables the reset empties, all of them or none. A read that joins several of them
 * takes its own locks in its own order; if the reset held one table and waited for the next, the
 * two could wait for each other, and Postgres would end one of them, perhaps the read. So the
 * reset waits only a moment, gives back what it took, and tries again: the read never pays.
 */
async function lockTablesForReset(tx: Transaction): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await tx.transaction(async (savepoint) => {
        await savepoint.execute(sql.raw(`set local lock_timeout = '${lockWaitMs}ms'`));
        await savepoint.execute(sql`lock table ${resetTables} in access exclusive mode`);
      });
      await tx.execute(sql`set local lock_timeout to default`);
      return;
    } catch (error) {
      if (!isLockTimeout(error) || attempt >= lockTries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 + 5 * (attempt % 7)));
    }
  }
}

/**
 * Returns the database to the seeded start of the demo, in one transaction: a read made at any
 * moment sees the state before the reset or the state after it, never an emptied or half-written
 * one. (Before, the seed was written after the emptying had been committed; a screen's poll in
 * between found a member with no history, and could draft a routine or propose a slot there.)
 * Empties the events, the reps, the validation queue and the circle links (TRUNCATE is the one
 * way to remove events; the append-only trigger refuses DELETE), removes the accounts,
 * and writes the seed again. Two things are kept on purpose: `calendar_tokens`, so
 * a Google sign-in survives a reset, and `model_calls`, so a sentence already written is not
 * asked of the model again on stage.
 * TRUNCATE locks its tables until the transaction ends, so a read that arrives meanwhile waits
 * for the new state. The fingerprint is taken inside the transaction, before any poll can write.
 * The calendar is read first, before the transaction opens and never while it holds its locks
 * (D-052, D-119): a slow Google answer must not hold up every poll.
 */
export async function resetDemo(database: Database, clock: Clock, calendar: CalendarAdapter, seed: Seed = loadSeed()): Promise<{ fingerprint: string; plan: SeedPlan }> {
  const plan = await planDemoSeedFromCalendar(calendar, clock, seed);
  const print = await database.transaction(async (tx) => {
    // The locks of the streams the seed writes come before the tables' lock: see lockStreams.
    await lockStreams(tx, plan.events);
    await lockTablesForReset(tx);
    await tx.execute(sql`truncate table events, reps, validation_requests, circle_links restart identity`);
    // Every account goes, except one that owns a calendar token; the seed's accounts are written again below.
    await tx.execute(sql`delete from accounts where id not in (select member_id from calendar_tokens)`);
    await applySeed(tx, clock, plan);
    return fingerprint(tx);
  });
  return { fingerprint: print, plan };
}

/** A hash of every row the reset writes. Two resets on the same day give the same one. */
export async function fingerprint(database: Executor): Promise<string> {
  const hash = createHash("sha256");
  for (const query of [
    sql`select * from accounts order by id`,
    sql`select * from circle_links order by id`,
    sql`select * from events order by seq`,
    sql`select * from reps order by id`,
    sql`select * from validation_requests order by id`,
  ]) {
    hash.update(JSON.stringify(await database.execute(query)));
  }
  return hash.digest("hex").slice(0, 16);
}
