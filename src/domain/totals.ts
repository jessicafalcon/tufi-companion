// The three counts per exercise: reps detected, reps that met the form, and the target.
// Pure. Computed on every read from the stored reps and the exercise files; never stored.
import type { Exercise, ExerciseTotal, RoutineExercise } from "@/contract";
import { judgeStoredRep } from "./judge";

export type StoredRep = { exerciseId: string; measurements: Record<string, number> };

/**
 * One total per exercise of the routine, in the routine's order.
 * - detected: every rep received for the exercise.
 * - metForm: those the server judges to have no fault, from the stored measurements. A rep with no measurement is not one (D-122).
 * - target: sets × reps from the routine (the reviewer's numbers when the routine was changed).
 * A rep of an exercise that is not in the routine is not counted.
 */
export function exerciseTotals(
  routine: readonly RoutineExercise[],
  reps: readonly StoredRep[],
  exercises: Readonly<Record<string, Pick<Exercise, "checkpoints">>>,
): ExerciseTotal[] {
  return routine.map(({ exerciseId, sets, reps: perSet }) => {
    const exercise = exercises[exerciseId];
    if (!exercise) throw new Error(`No exercise file for "${exerciseId}".`);
    const done = reps.filter((rep) => rep.exerciseId === exerciseId);
    return {
      exerciseId,
      detected: done.length,
      metForm: done.filter((rep) => judgeStoredRep(rep.measurements, exercise).metForm).length,
      target: sets * perSet,
    };
  });
}

/** The whole routine as one line: the sums of the three counts. */
export function sumTotals(totals: readonly ExerciseTotal[]): { detected: number; metForm: number; target: number } {
  return totals.reduce(
    (sum, t) => ({ detected: sum.detected + t.detected, metForm: sum.metForm + t.metForm, target: sum.target + t.target }),
    { detected: 0, metForm: 0, target: 0 },
  );
}
