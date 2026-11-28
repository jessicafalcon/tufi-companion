// One cue at a time: the cue of the faulted checkpoint with the highest priority (1 is first).
// The text is the row in the exercise file. It is a template, never a model call.
import type { Exercise, Fault } from '@/contract';

export type Cue = { checkpointId: string; text: string };

export function chooseCue(faults: readonly Fault[], exercise: Exercise): Cue | null {
  const faulted = exercise.checkpoints
    .filter((checkpoint) => faults.some((fault) => fault.checkpointId === checkpoint.id))
    .sort((a, b) => a.priority - b.priority);
  const first = faulted[0];
  return first ? { checkpointId: first.id, text: first.cue.text } : null;
}
