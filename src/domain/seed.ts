// Turns data/seed.json into the seeded start of the demo. Pure: the seed file, the data
// files and a clock in; accounts, events and reps out. Nothing is written here
// (src/db/seed.ts does that). Everything is relative to today in Europe/Paris.
//
// Earlier days are sample data: every event of an earlier day, and every history entry,
// has `isSample: true`. Their berries come from the real berry rule over seeded reps
// judged by the real exercise files, so the sample days obey the same rules as today.
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  Ache,
  dayStreamId,
  eventStream,
  Id,
  RoutineExercise,
  type Actor,
  type BerryRules,
  type Day,
  type EventPayload,
  type EventType,
  type Exercise,
  type Instant,
  type Interval,
  type SlotRules,
  type Stream,
} from "@/contract";
import { berries } from "./berries";
import { judgeRep } from "./judge";
import { addDays, minutesOfDay, parisDay, parisInstant, toInstant, toMillis } from "./time";
import { exerciseTotals } from "./totals";

const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Person = z.object({ id: Id, firstName: z.string().min(1) });
const SampleDay = z.union([
  z.object({ daysAgo: z.number().int().positive(), at: TimeOfDay, missed: z.literal(true) }),
  z.object({
    daysAgo: z.number().int().positive(),
    at: TimeOfDay,
    /** Per exercise of the routine, in order. */
    detected: z.array(z.number().int().nonnegative()),
    metForm: z.array(z.number().int().nonnegative()),
    circleJoined: z.boolean(),
  }),
]);

/** data/seed.json */
export const Seed = z.object({
  version: z.string().min(1),
  note: z.string().optional(),
  member: Person,
  reviewer: Person,
  circle: z.array(Person).length(3),
  history: z.array(
    z.object({
      ache: Ache,
      /** `lastWeekday`: the most recent such weekday before today (3 is Wednesday). `daysAgo`: 0 is today. */
      reported: z.union([z.object({ lastWeekday: z.number().int().min(0).max(6) }), z.object({ daysAgo: z.number().int().nonnegative() })]),
    }),
  ),
  routine: z.object({
    id: Id,
    requestId: Id,
    exercises: z.array(RoutineExercise).min(1),
    draftedAt: TimeOfDay,
    sentAt: TimeOfDay,
    validatedAt: TimeOfDay,
  }),
  missedSlot: z.object({ start: TimeOfDay }),
  traceOptIn: z.boolean(),
  sampleDays: z.array(SampleDay),
  /** What the sample days add up to under the current berry rules. A test checks it. */
  startingBalance: z.number().int().nonnegative(),
});
export type Seed = z.infer<typeof Seed>;

export type PlannedEvent = {
  id: string;
  stream: Stream;
  streamId: string;
  type: EventType;
  payload: Record<string, unknown>;
  actor: Actor;
  actorId: string | null;
  occurredAt: Instant;
  isSample: boolean;
};

export type PlannedRep = {
  id: string;
  sessionId: string;
  exerciseId: string;
  setIndex: number;
  repIndex: number;
  durationMs: number;
  measurements: Record<string, number>;
  browserFaults: unknown[];
  exerciseVersion: string;
  receivedAt: Instant;
};

export type SeedPlan = {
  accounts: { id: string; role: "member" | "circle" | "reviewer"; firstName: string }[];
  /** One link per circle member, expiring at the end of today. The token is added by the writer. */
  circleLinks: { id: string; memberId: string; circleAccountId: string; expiresAt: Instant }[];
  /** In the order they must be written. */
  events: PlannedEvent[];
  reps: PlannedRep[];
  validationRequest: { id: string; routineId: string; status: "approved"; requestedAt: Instant; decidedAt: Instant; reviewerId: string };
  /** The berries of the sample days, as awarded by the rule. */
  balance: number;
};

export type SeedInputs = {
  seed: Seed;
  now: Instant;
  exercises: Record<string, { data: Exercise; versionId: string }>;
  berryRules: { data: BerryRules; versionId: string };
  slotRules: { data: SlotRules; versionId: string };
  databaseVersion: string;
  /**
   * Today's missed slot, chosen from the calendar by `seedMissedSlot` before the plan is made
   * (D-052, D-128), or null for none. It must be today in Paris and have ended by `now`.
   */
  missedSlot: Interval | null;
};

/** The same id for the same name, every time, so that two resets give the same start. */
export function stableId(...parts: (string | number)[]): string {
  const h = createHash("sha256").update(parts.join("|")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Measurements the exercise file judges as intended: on every threshold, or with the first checkpoint well past it. */
export function measurementsFor(exercise: Pick<Exercise, "checkpoints">, form: "good" | "faulty"): Record<string, number> {
  const measurements = Object.fromEntries(exercise.checkpoints.map((c) => [c.measure, c.threshold]));
  const first = [...exercise.checkpoints].sort((a, b) => a.priority - b.priority)[0];
  if (form === "faulty" && first) {
    const beyond = first.margin + Math.max(first.margin, Math.abs(first.threshold) * 0.25, 0.01);
    measurements[first.measure] = first.limit === "max" ? first.threshold + beyond : first.threshold - beyond;
  }
  return measurements;
}

export function seedPlan({ seed, now, exercises, berryRules, slotRules, databaseVersion, missedSlot }: SeedInputs): SeedPlan {
  const today = parisDay(now);
  const memberId = seed.member.id;
  const events: PlannedEvent[] = [];
  const reps: PlannedRep[] = [];
  const minute = 60_000;
  const length = slotRules.data.lengthMinutes * minute;

  const add = <T extends EventType>(
    streamId: string,
    type: T,
    payload: EventPayload<T>,
    by: { actor: Actor; actorId: string | null },
    occurredAt: Instant,
    isSample: boolean,
  ) =>
    events.push({
      id: stableId(seed.version, "event", events.length),
      stream: eventStream[type],
      streamId,
      type,
      payload: payload as Record<string, unknown>,
      ...by,
      occurredAt,
      isSample,
    });

  const seedActor = { actor: "seed" as const, actorId: memberId };
  const system = { actor: "system" as const, actorId: null };
  const member = { actor: "member" as const, actorId: memberId };
  const at = (day: Day, time: string, plusMinutes = 0) => toInstant(toMillis(parisInstant(day, minutesOfDay(time))) + plusMinutes * minute);

  // Times of this morning. If the seed runs before one of them, that time becomes a minute
  // just after midnight instead, so that no event is in the future and two resets on the same
  // side of that time still write the same rows.
  let early = 0;
  const morning = (time: string): Instant => {
    const wanted = at(today, time);
    early += 1;
    return toMillis(wanted) < toMillis(now) ? wanted : at(today, "00:00", early);
  };

  // --- The member's history (sample data) and the trace opt-in ---------------------------
  for (const entry of seed.history) {
    let reportedOn = today;
    if ("daysAgo" in entry.reported) reportedOn = addDays(today, -entry.reported.daysAgo);
    else {
      for (let n = 1; n <= 7; n += 1) {
        const day = addDays(today, -n);
        if (new Date(`${day}T00:00:00Z`).getUTCDay() === entry.reported.lastWeekday) {
          reportedOn = day;
          break;
        }
      }
    }
    const occurredAt = reportedOn === today ? morning("08:30") : at(reportedOn, "08:30");
    add(memberId, "history_entry_recorded", { ache: entry.ache, reportedOn }, seedActor, occurredAt, true);
  }
  const draftedAt = morning(seed.routine.draftedAt);
  add(memberId, "trace_opt_in_set", { enabled: seed.traceOptIn }, seedActor, draftedAt, false);

  // --- The routine: drafted, sent and validated this morning ------------------------------
  const { routine } = seed;
  const sentAt = morning(routine.sentAt);
  const validatedAt = morning(routine.validatedAt);
  add(routine.id, "routine_drafted", { routineId: routine.id, exercises: routine.exercises, databaseVersion }, seedActor, draftedAt, false);
  add(routine.id, "routine_sent", { routineId: routine.id, requestId: routine.requestId }, { actor: "seed", actorId: memberId }, sentAt, false);
  add(
    routine.id,
    "routine_validated",
    { routineId: routine.id, requestId: routine.requestId, reviewerId: seed.reviewer.id },
    { actor: "seed", actorId: seed.reviewer.id },
    validatedAt,
    false,
  );

  // --- Earlier days, all sample data -------------------------------------------------------
  let balance = 0;
  const files = Object.fromEntries(Object.entries(exercises).map(([id, e]) => [id, e.data]));
  for (const sample of [...seed.sampleDays].sort((a, b) => b.daysAgo - a.daysAgo)) {
    const day = addDays(today, -sample.daysAgo);
    const streamId = dayStreamId(memberId, day);
    const start = at(day, sample.at);
    const end = toInstant(toMillis(start) + length);
    add(streamId, "slot_proposed", { start, end, ruleVersion: slotRules.versionId }, system, at(day, sample.at, -30), true);
    if ("missed" in sample) {
      add(streamId, "slot_skipped", { start, reason: "passed" }, system, end, true);
      continue;
    }
    add(streamId, "slot_accepted", { start }, member, start, true);
    if (sample.circleJoined) {
      const invitationId = stableId(seed.version, "invitation", sample.daysAgo);
      add(streamId, "circle_invited", { invitationId }, member, start, true);
      add(streamId, "circle_joined", { invitationId }, { actor: "circle", actorId: seed.circle[0].id }, at(day, sample.at, 1), true);
    }
    const sessionId = stableId(seed.version, "session", sample.daysAgo);
    add(streamId, "session_started", { sessionId, routineId: routine.id, scorer: "standin", rewarded: true }, member, at(day, sample.at, 2), true);

    const dayReps: PlannedRep[] = [];
    routine.exercises.forEach(({ exerciseId }, index) => {
      const exercise = exercises[exerciseId];
      if (!exercise) throw new Error(`The seed's routine names "${exerciseId}", and there is no such exercise file.`);
      const detected = sample.detected[index] ?? 0;
      const faulty = detected - Math.min(sample.metForm[index] ?? 0, detected);
      const receivedAt = at(day, sample.at, 3 + index);
      const set = Array.from({ length: detected }, (_, repIndex): PlannedRep => {
        const measurements = measurementsFor(exercise.data, repIndex < faulty ? "faulty" : "good");
        return {
          id: stableId(seed.version, "rep", sample.daysAgo, exerciseId, repIndex),
          sessionId,
          exerciseId,
          setIndex: 0,
          repIndex,
          durationMs: 2000,
          measurements,
          browserFaults: judgeRep(measurements, exercise.data).faults,
          exerciseVersion: exercise.versionId,
          receivedAt,
        };
      });
      dayReps.push(...set);
      add(streamId, "set_recorded", { sessionId, exerciseId, setIndex: 0, repIds: set.map((r) => r.id), frameRate: null }, member, receivedAt, true);
    });
    reps.push(...dayReps);

    const finishedAt = at(day, sample.at, 9);
    const totals = exerciseTotals(routine.exercises, dayReps, files);
    add(streamId, "session_scored", { sessionId, reason: "completed" }, member, finishedAt, true);
    if (dayReps.length > 0) add(streamId, "showed_up", { sessionId }, system, finishedAt, true);
    const breakdown = berries(berryRules.data, { totals, circleJoined: sample.circleJoined, rewarded: true });
    add(streamId, "berries_awarded", { sessionId, breakdown, ruleVersion: berryRules.versionId }, system, finishedAt, true);
    balance += breakdown.total;
  }

  // --- Today: the morning slot, proposed and then missed -----------------------------------
  // Its time comes from the calendar (D-052): the slot is an input. With none, the day starts with no slot.
  if (missedSlot) {
    if (parisDay(missedSlot.start) !== today || toMillis(missedSlot.end) > toMillis(now)) {
      throw new Error(`The seed's missed slot ${missedSlot.start} to ${missedSlot.end} is not a slot of today that has ended by ${now}.`);
    }
    // Proposed before its start, so it is not a "now" slot (D-123): when the routine was validated, or a minute before.
    const proposedAt = toMillis(validatedAt) < toMillis(missedSlot.start) ? validatedAt : toInstant(toMillis(missedSlot.start) - minute);
    const todayStream = dayStreamId(memberId, today);
    add(todayStream, "slot_proposed", { start: missedSlot.start, end: missedSlot.end, ruleVersion: slotRules.versionId }, system, proposedAt, false);
    add(todayStream, "slot_skipped", { start: missedSlot.start, reason: "passed" }, system, missedSlot.end, false);
  }

  const expiresAt = parisInstant(addDays(today, 1), 0);
  return {
    accounts: [
      { id: memberId, role: "member", firstName: seed.member.firstName },
      { id: seed.reviewer.id, role: "reviewer", firstName: seed.reviewer.firstName },
      ...seed.circle.map((c) => ({ id: c.id, role: "circle" as const, firstName: c.firstName })),
    ],
    // A link's id starts with its place in the seed, so that ordering links by id gives the seed's
    // order: the first circle member is the juror, whose page the main screen mirrors.
    circleLinks: seed.circle.map((c, index) => ({
      id: `${index.toString(16).padStart(8, "0")}${stableId(seed.version, "link", c.id).slice(8)}`,
      memberId,
      circleAccountId: c.id,
      expiresAt,
    })),
    events,
    reps,
    validationRequest: { id: routine.requestId, routineId: routine.id, status: "approved", requestedAt: sentAt, decidedAt: validatedAt, reviewerId: seed.reviewer.id },
    balance,
  };
}
