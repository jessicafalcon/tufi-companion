// The log for a physician. Pure, built by fixed rules from the routine, the days and the
// stored reps. It states what was measured and gives no opinion on a cause. No model writes any of it.
import type { Exercise, PhysicianLog, RoutineExercise, RoutineStatus } from "@/contract";
import { judgeStoredRep } from "./judge";

export type LogRep = { id: string; exerciseId: string; measurements: Record<string, number>; hasTrace: boolean };
export type LogDay = { day: string; isSample: boolean; reps: readonly LogRep[] };

export type PhysicianLogInput = {
  routine: { exercises: readonly RoutineExercise[]; status: RoutineStatus; validatedBy: string | null };
  /** Every day the member had a slot, oldest first, with the reps of that day's sessions. */
  days: readonly LogDay[];
  exercises: Readonly<Record<string, Pick<Exercise, "checkpoints">>>;
  traceOptIn: boolean;
};

export function physicianLog({ routine, days, exercises, traceOptIn }: PhysicianLogInput): PhysicianLog {
  const flagged: string[] = [];
  const logDays = days.map(({ day, isSample, reps }) => {
    const perExercise = routine.exercises.map(({ exerciseId, sets, reps: perSet }) => {
      const exercise = exercises[exerciseId];
      const done = reps.filter((rep) => rep.exerciseId === exerciseId);
      const offBy = new Map<string, number[]>();
      let metForm = 0;
      for (const rep of done) {
        const judgement = exercise ? judgeStoredRep(rep.measurements, exercise) : { faults: [], metForm: true };
        if (judgement.metForm) metForm += 1;
        for (const fault of judgement.faults) offBy.set(fault.checkpointId, [...(offBy.get(fault.checkpointId) ?? []), fault.offBy]);
        if (!judgement.metForm && rep.hasTrace) flagged.push(rep.id);
      }
      return {
        exerciseId,
        detected: done.length,
        metForm,
        target: sets * perSet,
        faults: [...offBy.entries()].map(([checkpointId, values]) => ({
          checkpointId,
          count: values.length,
          meanOffBy: values.reduce((sum, v) => sum + v, 0) / values.length,
        })),
      };
    });
    return { day, isSample, done: perExercise.some((e) => e.detected > 0), exercises: perExercise };
  });

  return {
    routine: { exercises: [...routine.exercises], status: routine.status, validatedBy: routine.validatedBy },
    days: logDays,
    // Only when the member has opted in to traces.
    flaggedRepIds: traceOptIn ? flagged : [],
  };
}
