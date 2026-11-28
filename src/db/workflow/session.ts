// The session log: start a session, and take in rep results one set at a time.
// Reps are stored as the browser measured them. The three counts are computed on
// every read by judging those measurements with the exercise files (src/domain/totals.ts).
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  dayStreamId,
  type BerryRules,
  type Clock,
  type Exercise,
  type ExerciseTotal,
  type FactsFor,
  type Interpret,
  type MemberSession,
  type ModelTask,
  type Sentence,
  type RoutineExercise,
  type SessionSetBody,
  type SessionStartResponse,
} from "@/contract";
import { nextSessionRewarded } from "@/domain/berries";
import { currentSession, foldDay, foldMember, foldRoutine, type RoutineView } from "@/domain/fold";
import { judgeStoredRep } from "@/domain/judge";
import { parisDay } from "@/domain/time";
import { exerciseTotals } from "@/domain/totals";
import { loadBerryRules, loadExercises, type Versioned } from "../data-files";
import { InvalidTransitionError, readStream, withStream, type Database, type Executor } from "../event-store";
import { events, reps } from "../schema";
import { WorkflowError } from "./errors";

export type SessionDeps = {
  database: Database;
  clock: Clock;
  /** Defaults to the files in data/exercises/. */
  exercises?: Record<string, Versioned<Exercise>>;
  /** Defaults to data/berry-rules.json. */
  berryRules?: Versioned<BerryRules>;
  /** The model layer. Without it every sentence is the template. */
  sentences?: SentenceWriter;
};

/** What the workflow needs of the model layer (src/model/interpret.ts). */
export type SentenceWriter = {
  /** Waits for the model, at most the contract's time limit. */
  interpret: Interpret;
  /** Never waits: the stored sentence, or the template while the model writes in the background. */
  sentenceNow<T extends ModelTask>(task: T, facts: FactsFor<T>): Promise<Sentence>;
};

const dayRef = (memberId: string, now: string) => ({ stream: "day" as const, streamId: dayStreamId(memberId, parisDay(now)) });

/** The exercise files of a routine, without their version ids. Refuses when one is missing. */
export function exerciseFiles(deps: Pick<SessionDeps, "exercises">, routine: readonly RoutineExercise[]): Record<string, Exercise> {
  const all = deps.exercises ?? loadExercises();
  return Object.fromEntries(
    routine.map(({ exerciseId }) => {
      const file = all[exerciseId];
      if (!file) throw new WorkflowError("refused", `There is no exercise file for "${exerciseId}".`);
      return [exerciseId, file.data];
    }),
  );
}

/** A member's routine: the latest `routine_drafted` event written with the member as its actorId (D-103). */
export async function findRoutineId(executor: Executor, memberId: string): Promise<string | null> {
  const [row] = await executor
    .select({ streamId: events.streamId })
    .from(events)
    .where(and(eq(events.stream, "routine"), eq(events.type, "routine_drafted"), eq(events.actorId, memberId)))
    .orderBy(desc(events.seq))
    .limit(1);
  return row?.streamId ?? null;
}

export async function readRoutine(executor: Executor, routineId: string): Promise<RoutineView> {
  return foldRoutine(await readStream(executor, { stream: "routine", streamId: routineId }));
}

/** Every rep received for a session, as the totals rule wants them. */
export async function sessionReps(executor: Executor, sessionId: string) {
  return executor
    .select({ exerciseId: reps.exerciseId, measurements: reps.measurements })
    .from(reps)
    .where(eq(reps.sessionId, sessionId));
}

/**
 * `session_started`. A session can start in any routine state, with or without the circle.
 * It is rewarded while the day has fewer sessions that showed up (scored with at least one rep)
 * than the berry rules allow (D-121).
 * `via: "tufi"` when the member came in through Tufi's message link; any other start is the member
 * opening the app themselves, which the berry rule doubles (D-249).
 */
export async function startSession(
  deps: SessionDeps,
  memberId: string,
  scorer: "camera" | "standin",
  via?: "tufi",
): Promise<SessionStartResponse> {
  const routineId = await findRoutineId(deps.database, memberId);
  if (!routineId) throw new WorkflowError("not_found", "This member has no routine.");
  const routine = await readRoutine(deps.database, routineId);
  const files = exerciseFiles(deps, routine.exercises);
  const rules = deps.berryRules ?? loadBerryRules();
  const sessionId = randomUUID();

  await withStream(deps.database, dayRef(memberId, deps.clock.now()), deps.clock, async (stream) => {
    await stream.append({
      type: "session_started",
      payload: { sessionId, routineId, scorer, openedByMember: via !== "tufi", rewarded: nextSessionRewarded(rules.data, foldDay(stream.events).sessions) },
      actor: "member",
      actorId: memberId,
    });
  });

  return { sessionId, exercises: sessionExercises(routine.exercises, files) };
}

/** The exercise files as a session's screen gets them: the browser counts towards the routine's numbers, which a reviewer may have lowered. */
function sessionExercises(routine: readonly RoutineExercise[], files: Record<string, Exercise>): Exercise[] {
  return routine.map(({ exerciseId, sets, reps: perSet }) => ({ ...files[exerciseId], target: { sets, reps: perSet } }));
}

/**
 * The session running now, or null (D-048). A read: it writes nothing and takes no lock.
 * `exercises` is what `startSession` returned: the routine as it was when the session started,
 * so a reviewer's change made before the start is in it and one made during the session is not.
 */
export async function runningSession(deps: SessionDeps, memberId: string): Promise<MemberSession> {
  const dayEvents = await readStream(deps.database, dayRef(memberId, deps.clock.now()));
  const day = foldDay(dayEvents);
  const session = currentSession(day);
  if (day.state !== "session_active" || !session) return null;

  const started = dayEvents.find((e) => e.type === "session_started" && e.payload.sessionId === session.sessionId);
  const routineEvents = await readStream(deps.database, { stream: "routine", streamId: session.routineId });
  const routine = foldRoutine(routineEvents.filter((e) => started === undefined || e.seq < started.seq));

  const recordedSets: NonNullable<MemberSession>["recordedSets"] = [];
  for (const event of dayEvents) {
    if (event.type !== "set_recorded" || event.payload.sessionId !== session.sessionId) continue;
    const { exerciseId, setIndex } = event.payload as { exerciseId: string; setIndex: number };
    // A set sent again with new reps writes a second event (D-103); the set is listed once.
    if (!recordedSets.some((s) => s.exerciseId === exerciseId && s.setIndex === setIndex)) recordedSets.push({ exerciseId, setIndex });
  }
  return {
    sessionId: session.sessionId,
    scorer: session.scorer,
    exercises: sessionExercises(routine.exercises, exerciseFiles(deps, routine.exercises)),
    recordedSets,
  };
}

/**
 * One set of rep results. Inserts the reps, ignoring ids already stored, and writes `set_recorded`.
 * Safe to retry: sending the same set again stores nothing, writes no second event, and returns the same totals.
 */
export async function recordSet(
  deps: SessionDeps,
  memberId: string,
  body: SessionSetBody,
): Promise<{ totals: ExerciseTotal[]; stored: number; repeated: number }> {
  for (const rep of body.reps) {
    if (rep.exerciseId !== body.exerciseId || rep.setIndex !== body.setIndex) {
      throw new WorkflowError("invalid_body", `Rep ${rep.repId} is not of exercise "${body.exerciseId}", set ${body.setIndex}.`);
    }
  }
  const now = deps.clock.now();
  const ref = dayRef(memberId, now);
  const member = foldMember(await readStream(deps.database, { stream: "member", streamId: memberId }));

  return withStream(deps.database, ref, deps.clock, async (stream) => {
    const day = foldDay(stream.events);
    const session = currentSession(day);
    if (day.state !== "session_active" || session?.sessionId !== body.sessionId) {
      throw new InvalidTransitionError(ref, "set_recorded", `set_recorded needs this session to be active, and the day is ${day.state}`);
    }
    const routine = await readRoutine(stream.tx, session.routineId);
    if (!routine.exercises.some((e) => e.exerciseId === body.exerciseId)) {
      throw new WorkflowError("invalid_body", `Exercise "${body.exerciseId}" is not in the routine.`);
    }
    const files = exerciseFiles(deps, routine.exercises);

    const inserted =
      body.reps.length === 0
        ? []
        : await stream.tx
            .insert(reps)
            .values(
              body.reps.map((rep) => {
                // Joint positions are kept only when the member opted in and the rep has a fault.
                const flagged = rep.faults.length > 0 || !judgeStoredRep(rep.measurements, files[rep.exerciseId]).metForm;
                return {
                  id: rep.repId,
                  sessionId: body.sessionId,
                  exerciseId: rep.exerciseId,
                  setIndex: rep.setIndex,
                  repIndex: rep.repIndex,
                  durationMs: rep.durationMs,
                  measurements: rep.measurements,
                  browserFaults: rep.faults,
                  exerciseVersion: rep.exerciseVersion,
                  trace: member.traceOptIn && flagged && rep.trace ? rep.trace : null,
                  receivedAt: new Date(now),
                };
              }),
            )
            .onConflictDoNothing({ target: reps.id })
            .returning({ id: reps.id });

    const alreadyRecorded = stream.events.some(
      (e) =>
        e.type === "set_recorded" &&
        e.payload.sessionId === body.sessionId &&
        e.payload.exerciseId === body.exerciseId &&
        e.payload.setIndex === body.setIndex,
    );
    if (inserted.length > 0 || !alreadyRecorded) {
      await stream.append({
        type: "set_recorded",
        payload: {
          sessionId: body.sessionId,
          exerciseId: body.exerciseId,
          setIndex: body.setIndex,
          repIds: inserted.map((r) => r.id),
          frameRate: body.frameRate,
        },
        actor: "member",
        actorId: memberId,
      });
    }

    const totals = exerciseTotals(routine.exercises, await sessionReps(stream.tx, body.sessionId), files);
    return { totals, stored: inserted.length, repeated: body.reps.length - inserted.length };
  });
}

