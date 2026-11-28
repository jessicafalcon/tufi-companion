// Two rules about the routine. Pure.
// 1. Drafting: the member's history selects the exercises, from the locked list of the exercise database.
// 2. A reviewer's change may only remove an exercise or lower its reps (docs/contract.md, section 12).
import type { Ache, RoutineExercise } from "@/contract";

/** The parts of data/exercise-database.json the drafting rule reads. */
export type ExerciseDatabase = {
  version: string;
  aches: Record<string, { id: string }[]>;
  locked: { routine: RoutineExercise[] };
};

/**
 * The locked exercises that belong to an ache the member reported, in the locked list's order.
 * No model and no judgement: the reviewed database decides which exercise goes with which ache.
 */
export function draftRoutine(reportedAches: readonly Ache[], database: ExerciseDatabase): RoutineExercise[] {
  const acheOf = (exerciseId: string) =>
    Object.entries(database.aches).find(([, exercises]) => exercises.some((e) => e.id === exerciseId))?.[0];
  return database.locked.routine
    .filter((exercise) => (reportedAches as readonly string[]).includes(acheOf(exercise.exerciseId) ?? ""))
    .map(({ exerciseId, sets, reps }) => ({ exerciseId, sets, reps }));
}

export type ChangeVerdict = { ok: true } | { ok: false; reason: string };

/** Is `proposed` the current routine with exercises removed or reps lowered, and nothing else? */
export function checkReviewerChange(current: readonly RoutineExercise[], proposed: readonly RoutineExercise[]): ChangeVerdict {
  const refuse = (reason: string): ChangeVerdict => ({ ok: false, reason });
  if (proposed.length === 0) return refuse("A change must leave at least one exercise.");
  const seen = new Set<string>();
  let changed = proposed.length < current.length;
  for (const exercise of proposed) {
    const before = current.find((c) => c.exerciseId === exercise.exerciseId);
    if (!before) return refuse(`"${exercise.exerciseId}" is not in the routine. A reviewer may remove an exercise or lower its reps, not add one.`);
    if (seen.has(exercise.exerciseId)) return refuse(`"${exercise.exerciseId}" is listed twice.`);
    seen.add(exercise.exerciseId);
    if (exercise.sets !== before.sets) return refuse(`The sets of "${exercise.exerciseId}" cannot be changed, only its reps lowered.`);
    if (exercise.reps > before.reps) return refuse(`The reps of "${exercise.exerciseId}" can be lowered, not raised.`);
    if (exercise.reps < before.reps) changed = true;
  }
  return changed ? { ok: true } : refuse("The change is the same as the routine. Approve it instead.");
}
