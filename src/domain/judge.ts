// Judges one rep from its measurements and an exercise file. Pure, and shared:
// the browser uses it to choose the cue, and the server uses it on the stored
// measurements, which is the judgement that counts (docs/contract.md, section 5).
// Because it reads the thresholds from the exercise it is given, a changed
// threshold re-judges stored reps with no change here.
import type { Checkpoint, Exercise, Fault } from "@/contract";

export type Judgement = {
  /** One per checkpoint that the rep failed, most important first (priority 1 first). */
  faults: Fault[];
  /** A rep met the form when it has no fault. */
  metForm: boolean;
  /** Checkpoints whose measure was not in the measurements. They are not judged, and are not faults. */
  notMeasured: string[];
};

/**
 * A rep has a fault when a checkpoint's measure passes its threshold by more than the margin.
 * `limit: 'max'`: the measure must stay at or below the threshold. `limit: 'min'`: at or above.
 * `offBy` is how far past the threshold the measure went, always positive for a fault.
 */
export function judgeRep(measurements: Readonly<Record<string, number>>, exercise: Pick<Exercise, "checkpoints">): Judgement {
  const failed: { checkpoint: Checkpoint; fault: Fault }[] = [];
  const notMeasured: string[] = [];

  for (const checkpoint of exercise.checkpoints) {
    const value = measurements[checkpoint.measure];
    if (typeof value !== "number" || Number.isNaN(value)) {
      notMeasured.push(checkpoint.id);
      continue;
    }
    const offBy = checkpoint.limit === "max" ? value - checkpoint.threshold : checkpoint.threshold - value;
    if (offBy > checkpoint.margin) {
      failed.push({ checkpoint, fault: { checkpointId: checkpoint.id, value, threshold: checkpoint.threshold, offBy } });
    }
  }

  failed.sort((a, b) => a.checkpoint.priority - b.checkpoint.priority);
  return { faults: failed.map((f) => f.fault), metForm: failed.length === 0, notMeasured };
}

/**
 * The judgement that counts: the server's, of a rep's stored measurements (D-122).
 * As `judgeRep`, with one more rule: a rep with no measurement at all did not meet the form.
 * A rep that has measurements but lacks a checkpoint's measure is still not judged on that
 * checkpoint (D-103): `notMeasured` lists it, and it is not a fault.
 */
export function judgeStoredRep(measurements: Readonly<Record<string, number>>, exercise: Pick<Exercise, "checkpoints">): Judgement {
  const judgement = judgeRep(measurements, exercise);
  return Object.keys(measurements).length === 0 ? { ...judgement, metForm: false } : judgement;
}

/**
 * The cue of a checkpoint, from the exercise file in hand (D-051, `FlaggedRep.cue`): its `cue.text`,
 * or undefined when there is no file or the file no longer has that checkpoint.
 */
export function checkpointCue(exercise: Pick<Exercise, "checkpoints"> | undefined, checkpointId: string): string | undefined {
  return exercise?.checkpoints.find((c) => c.id === checkpointId)?.cue.text;
}
