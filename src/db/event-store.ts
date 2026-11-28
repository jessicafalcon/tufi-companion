// The append-only event log. One way in: `withStream`, which locks a stream,
// reads its events, lets the caller append, and checks every append against the
// transition tables (src/domain/transitions.ts) before it inserts.
// Nothing here updates or deletes an event, and the database refuses both.
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { eventStream, type Actor, type Clock, type Event, type EventPayload, type EventType, type Stream } from "@/contract";
import { checkTransition } from "@/domain/transitions";
import { events } from "./schema";

export type Database = PostgresJsDatabase<Record<string, never>>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Executor = Database | Transaction;

export type StreamRef = { stream: Stream; streamId: string };

export type NewEvent<T extends EventType = EventType> = {
  type: T;
  payload: EventPayload<T>;
  actor: Actor;
  actorId: string | null;
  /** Defaults to a random id. The seed gives its own, so that two resets write the same rows. */
  id?: string;
  /** True only for seeded earlier days. */
  isSample?: boolean;
  /** Defaults to the clock. The seed sets it to place sample days in the past. */
  occurredAt?: string;
};

/** A transition that is not in the contract's tables. Routes answer 409 and nothing is written. */
export class InvalidTransitionError extends Error {
  readonly code = "invalid_transition";
  readonly ref: StreamRef;
  readonly eventType: string;
  readonly reason: string;
  // Fields are assigned by hand, not as constructor parameters: the commands in src/db/cli/
  // run this file with Node's type stripping, which does not support parameter properties.
  constructor(ref: StreamRef, eventType: string, reason: string) {
    super(reason);
    this.name = "InvalidTransitionError";
    this.ref = ref;
    this.eventType = eventType;
    this.reason = reason;
  }
}

export type OpenStream = {
  /** The transaction that holds the stream's lock. Other writes of the same request go through it. */
  tx: Transaction;
  /** The stream's events, oldest first, including those appended in this transaction. */
  events: readonly Event[];
  /** Checks the transition, inserts the event and returns it. Throws InvalidTransitionError. */
  append<T extends EventType>(event: NewEvent<T>): Promise<Event>;
};

type Row = typeof events.$inferSelect;

export const toEvent = (row: Row): Event => ({
  seq: row.seq,
  id: row.id,
  stream: row.stream as Stream,
  streamId: row.streamId,
  type: row.type as EventType,
  payload: row.payload,
  actor: row.actor as Actor,
  actorId: row.actorId,
  occurredAt: row.occurredAt.toISOString(),
  isSample: row.isSample,
});

/** A stream's events, oldest first. Takes no lock. */
export async function readStream(executor: Executor, ref: StreamRef): Promise<Event[]> {
  const rows = await executor
    .select()
    .from(events)
    .where(and(eq(events.stream, ref.stream), eq(events.streamId, ref.streamId)))
    .orderBy(asc(events.seq));
  return rows.map(toEvent);
}

const lockStream = (tx: Transaction, ref: StreamRef) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${ref.stream}:${ref.streamId}`}, 0))`);

/**
 * Takes the locks of several streams, in one fixed order, before the transaction touches a table.
 * Every writer locks its stream first and reads the events after, so a transaction that needs a
 * lock on the whole table (the reset's TRUNCATE) takes the streams' locks first too. Taken the
 * other way round, it and a writer would each wait for the other.
 */
export async function lockStreams(tx: Transaction, refs: readonly StreamRef[]): Promise<void> {
  const names = [...new Set(refs.map((ref) => `${ref.stream}:${ref.streamId}`))].sort();
  for (const name of names) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`);
}

/**
 * Runs `work` in one transaction that locks the stream, so two requests cannot both
 * read the same state and both write. If `work` throws, nothing is written.
 */
export async function withStream<T>(
  // Inside a transaction this opens a savepoint, and the lock is held until the outer one ends.
  database: Executor,
  ref: StreamRef,
  clock: Clock,
  work: (stream: OpenStream) => Promise<T>,
): Promise<T> {
  return database.transaction(async (tx) => {
    // A stream may have no row yet, so the lock is on its name, held until the transaction ends.
    await lockStream(tx, ref);
    const history = await readStream(tx, ref);

    const append = async <E extends EventType>(event: NewEvent<E>): Promise<Event> => {
      if (eventStream[event.type] !== ref.stream) {
        throw new InvalidTransitionError(ref, event.type, `${event.type} does not belong to a ${ref.stream} stream`);
      }
      const verdict = checkTransition(ref.stream, history, event);
      if (!verdict.ok) throw new InvalidTransitionError(ref, event.type, verdict.reason);
      const [row] = await tx
        .insert(events)
        .values({
          id: event.id ?? randomUUID(),
          stream: ref.stream,
          streamId: ref.streamId,
          type: event.type,
          payload: event.payload as Record<string, unknown>,
          actor: event.actor,
          actorId: event.actorId,
          occurredAt: new Date(event.occurredAt ?? clock.now()),
          isSample: event.isSample ?? false,
        })
        .returning();
      const stored = toEvent(row);
      history.push(stored);
      return stored;
    };

    return work({ tx, events: history, append });
  });
}

/** Appends one event to its stream: the common case of one tap, one transition, one event. */
export async function appendEvent<T extends EventType>(
  database: Database,
  streamId: string,
  clock: Clock,
  event: NewEvent<T>,
): Promise<Event> {
  return withStream(database, { stream: eventStream[event.type], streamId }, clock, (stream) => stream.append(event));
}
