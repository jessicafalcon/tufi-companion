// Drizzle tables and the one view, from docs/contract.md, section 4.
// Statuses, totals and berries are not stored: they are folded from events in src/domain/.
// The trigger that makes `events` append-only is written by hand in the migration,
// because drizzle-kit does not generate triggers.
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  pgView,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey(),
  /** 'member' | 'circle' | 'reviewer' */
  role: text("role").notNull(),
  firstName: text("first_name").notNull(),
});

/** One link per circle member. Only the SHA-256 of the token is stored. */
export const circleLinks = pgTable("circle_links", {
  id: uuid("id").primaryKey(),
  memberId: uuid("member_id")
    .notNull()
    .references(() => accounts.id),
  circleAccountId: uuid("circle_account_id")
    .notNull()
    .references(() => accounts.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: instant("expires_at").notNull(),
});

/** Append-only: a trigger refuses UPDATE and DELETE. */
export const events = pgTable(
  "events",
  {
    seq: bigserial("seq", { mode: "number" }).primaryKey(),
    id: uuid("id").notNull().unique(),
    /** 'day' | 'routine' | 'member' */
    stream: text("stream").notNull(),
    /** day: `${memberId}:${Day}`; routine: the routine's id; member: the member's id. */
    streamId: text("stream_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    /** 'member' | 'circle' | 'reviewer' | 'system' | 'seed' */
    actor: text("actor").notNull(),
    actorId: uuid("actor_id"),
    occurredAt: instant("occurred_at").notNull(),
    isSample: boolean("is_sample").notNull().default(false),
  },
  (table) => [index("events_stream_idx").on(table.stream, table.streamId, table.seq)],
);

/** Insert-only. The id comes from the browser, and a repeated id is ignored. */
export const reps = pgTable(
  "reps",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id").notNull(),
    exerciseId: text("exercise_id").notNull(),
    setIndex: integer("set_index").notNull(),
    repIndex: integer("rep_index").notNull(),
    durationMs: integer("duration_ms").notNull(),
    measurements: jsonb("measurements").$type<Record<string, number>>().notNull(),
    browserFaults: jsonb("browser_faults").$type<unknown[]>().notNull(),
    exerciseVersion: text("exercise_version").notNull(),
    /** Joint positions. Null unless the member opted in and the rep has a fault. */
    trace: jsonb("trace"),
    receivedAt: instant("received_at").notNull(),
  },
  (table) => [index("reps_session_idx").on(table.sessionId)],
);

/** The queue behind the validation adapter. Nothing is inserted before the member taps send. */
export const validationRequests = pgTable("validation_requests", {
  id: uuid("id").primaryKey(),
  routineId: uuid("routine_id").notNull(),
  /** 'pending' | 'approved' | 'changed' */
  status: text("status").notNull(),
  requestedAt: instant("requested_at").notNull(),
  decidedAt: instant("decided_at"),
  reviewerId: uuid("reviewer_id").references(() => accounts.id),
  note: text("note"),
});

/** Every model call, including rejected ones. */
export const modelCalls = pgTable(
  "model_calls",
  {
    id: uuid("id").primaryKey(),
    task: text("task").notNull(),
    factsHash: text("facts_hash").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    facts: jsonb("facts").notNull(),
    output: text("output"),
    checkPassed: boolean("check_passed").notNull(),
    checkReason: text("check_reason"),
    usedTemplate: boolean("used_template").notNull(),
    latencyMs: integer("latency_ms"),
    createdAt: instant("created_at").notNull(),
  },
  (table) => [index("model_calls_task_facts_idx").on(table.task, table.factsHash)],
);

/** Only for the Google calendar driver. */
export const calendarTokens = pgTable("calendar_tokens", {
  id: uuid("id").primaryKey(),
  memberId: uuid("member_id")
    .notNull()
    .references(() => accounts.id),
  encryptedToken: text("encrypted_token").notNull(),
});

/**
 * What a circle member may know, one row per circle link, for today in Europe/Paris.
 * It reads the type, the time and the actor of eight event types and never a payload.
 * It does not touch `reps`. The circle's routes read this view and nothing else.
 * No column holds an ache, an exercise, a count or a berry number.
 */
export const circleView = pgView("circle_view", {
  tokenHash: text("token_hash").notNull(),
  expiresAt: instant("expires_at").notNull(),
  memberId: uuid("member_id").notNull(),
  circleAccountId: uuid("circle_account_id").notNull(),
  memberFirstName: text("member_first_name").notNull(),
  /** 'none' | 'invited' | 'joined' | 'declined' | 'expired' */
  invitation: text("invitation").notNull(),
  sessionStarted: boolean("session_started").notNull(),
  sessionFinished: boolean("session_finished").notNull(),
  showedUp: boolean("showed_up").notNull(),
  lastCheerAt: instant("last_cheer_at"),
}).as(sql`
  select
    l.token_hash,
    l.expires_at,
    l.member_id,
    l.circle_account_id,
    m.first_name as member_first_name,
    coalesce(
      (select case e.type
                when 'circle_joined' then 'joined'
                when 'circle_declined' then 'declined'
                else 'expired'
              end
         from events e
        where e.stream = 'day' and e.stream_id = d.stream_id
          and e.type in ('circle_joined', 'circle_declined', 'circle_expired')
          and e.actor_id = l.circle_account_id
        order by e.seq desc
        limit 1),
      case when exists (select 1 from events e
                         where e.stream = 'day' and e.stream_id = d.stream_id
                           and e.type = 'circle_invited')
           then 'invited' else 'none' end
    ) as invitation,
    exists (select 1 from events e
             where e.stream = 'day' and e.stream_id = d.stream_id
               and e.type = 'session_started') as session_started,
    coalesce(
      (select e.type = 'session_scored'
         from events e
        where e.stream = 'day' and e.stream_id = d.stream_id
          and e.type in ('session_started', 'session_scored')
        order by e.seq desc
        limit 1),
      false
    ) as session_finished,
    exists (select 1 from events e
             where e.stream = 'day' and e.stream_id = d.stream_id
               and e.type = 'showed_up') as showed_up,
    (select max(e.occurred_at) from events e
      where e.stream = 'day' and e.stream_id = d.stream_id
        and e.type = 'cheer_sent'
        and e.actor_id = l.circle_account_id) as last_cheer_at
  from circle_links l
  join accounts m on m.id = l.member_id
  cross join lateral (
    select l.member_id::text || ':' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD') as stream_id
  ) d
`);
