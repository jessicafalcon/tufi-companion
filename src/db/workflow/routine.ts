// The routine: drafted by a rule, sent by the member's tap to a queue, and validated or
// changed by a reviewer. The queue is the `validation_requests` table, behind the
// contract's ValidationChannel, so another channel could take its place.
// No model is involved, and nothing is queued before the member taps send.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asc, eq } from "drizzle-orm";
import type { Clock, RoutineExercise, ValidationChannel, ValidationRequest } from "@/contract";
import { foldMember, type RoutineView } from "@/domain/fold";
import { checkReviewerChange, draftRoutine, type ExerciseDatabase } from "@/domain/routine";
import { dataDir, loadExercises } from "../data-files";
import { appendEvent, readStream, withStream, type Database } from "../event-store";
import { validationRequests } from "../schema";
import { WorkflowError } from "./errors";
import { findRoutineId, readRoutine } from "./session";

type Deps = { database: Database; clock: Clock };

export const loadExerciseDatabase = (path = join(dataDir(), "exercise-database.json")): ExerciseDatabase =>
  JSON.parse(readFileSync(path, "utf8")) as ExerciseDatabase;

/** Drafts the member's routine from the aches in the history. Writes `routine_drafted` and nothing else. */
export async function draftRoutineFor({ database, clock }: Deps, memberId: string, exerciseDatabase = loadExerciseDatabase()): Promise<string> {
  const member = foldMember(await readStream(database, { stream: "member", streamId: memberId }));
  const exercises = draftRoutine(member.history.map((h) => h.ache), exerciseDatabase);
  if (exercises.length === 0) throw new WorkflowError("refused", "The history has no ache that an exercise is listed for.");
  const routineId = randomUUID();
  await appendEvent(database, routineId, clock, {
    type: "routine_drafted",
    payload: { routineId, exercises, databaseVersion: `exercise-database-${exerciseDatabase.version}` },
    actor: "system",
    actorId: memberId,
  });
  return routineId;
}

/** The member's routine, or a 404. */
export async function memberRoutine(deps: Deps, memberId: string): Promise<RoutineView & { routineId: string }> {
  const routineId = await findRoutineId(deps.database, memberId);
  if (!routineId) throw new WorkflowError("not_found", "This member has no routine.");
  return { ...(await readRoutine(deps.database, routineId)), routineId };
}

const names = (exercises: readonly RoutineExercise[]) => {
  const files = loadExercises();
  return exercises.map((e) => ({ ...e, name: files[e.exerciseId]?.data.name ?? e.exerciseId }));
};

/**
 * The validation channel, with the table as its one driver.
 * `actorId` is whoever acts through it: the member when requesting, the reviewer when deciding.
 */
export function validationChannel({ database, clock }: Deps, actorId: string): ValidationChannel {
  return {
    /** The member's tap: `routine_sent` and one pending row, together or not at all. */
    async requestValidation(routineId) {
      const requestId = randomUUID();
      await withStream(database, { stream: "routine", streamId: routineId }, clock, async (stream) => {
        await stream.append({ type: "routine_sent", payload: { routineId, requestId }, actor: "member", actorId });
        await stream.tx.insert(validationRequests).values({ id: requestId, routineId, status: "pending", requestedAt: new Date(clock.now()) });
      });
      return { requestId };
    },

    async listRequests(): Promise<ValidationRequest[]> {
      const rows = await database.select().from(validationRequests).orderBy(asc(validationRequests.requestedAt));
      return Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          routineId: row.routineId,
          status: row.status as ValidationRequest["status"],
          requestedAt: row.requestedAt.toISOString(),
          decidedAt: row.decidedAt?.toISOString() ?? null,
          reviewerId: row.reviewerId,
          note: row.note,
          // The routine as it is now: the reviewer's list once it was changed.
          exercises: names((await readRoutine(database, row.routineId)).exercises),
        })),
      );
    },

    /** The reviewer's decision: `routine_validated` or `routine_changed`, and the row updated, together. */
    async decide(requestId, decision) {
      const [request] = await database.select().from(validationRequests).where(eq(validationRequests.id, requestId)).limit(1);
      if (!request) throw new WorkflowError("not_found", "There is no such validation request.");
      const routineId = request.routineId;
      await withStream(database, { stream: "routine", streamId: routineId }, clock, async (stream) => {
        if (decision.kind === "approve") {
          await stream.append({ type: "routine_validated", payload: { routineId, requestId, reviewerId: actorId }, actor: "reviewer", actorId });
        } else {
          const verdict = checkReviewerChange((await readRoutine(stream.tx, routineId)).exercises, decision.exercises);
          if (!verdict.ok) throw new WorkflowError("invalid_body", verdict.reason);
          await stream.append({
            type: "routine_changed",
            payload: { routineId, requestId, reviewerId: actorId, exercises: decision.exercises, note: decision.note },
            actor: "reviewer",
            actorId,
          });
        }
        await stream.tx
          .update(validationRequests)
          .set({
            status: decision.kind === "approve" ? "approved" : "changed",
            decidedAt: new Date(clock.now()),
            reviewerId: actorId,
            note: decision.kind === "change" ? decision.note : null,
          })
          .where(eq(validationRequests.id, requestId));
      });
    },
  };
}

/** The member's tap on "send". */
export async function sendRoutine(deps: Deps, memberId: string): Promise<{ requestId: string }> {
  const routine = await memberRoutine(deps, memberId);
  return validationChannel(deps, memberId).requestValidation(routine.routineId);
}

/** The setting on the routine card: keep joint positions of flagged reps, or not. */
export async function setTraceOptIn({ database, clock }: Deps, memberId: string, enabled: boolean): Promise<void> {
  await appendEvent(database, memberId, clock, { type: "trace_opt_in_set", payload: { enabled }, actor: "member", actorId: memberId });
}
