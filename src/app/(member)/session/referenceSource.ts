// Where the session screen gets each exercise's reference motion: the scorer's (D-071), one loop of
// the exercise done cleanly, in the trace's format (D-323). Null for an exercise with no motion.
import { referenceMotion as scorerMotion, type ReferenceMotion } from "@/scorer";

export type { ReferenceMotion };

// STUB: the fake backend's exercises have ids of their own (src/app/_stub/backend.ts). They are read
// as the exercise files' ids, so the screen on the stub shows the motion too. Remove with the stub.
const STUB_EXERCISE_IDS: Readonly<Record<string, string>> = {
  "lateral-raise-band": "shoulder-band-lateral-raise",
  "band-pull-apart": "shoulder-band-pull-apart",
  "side-tilt": "neck-side-tilt",
};

/** The exercise's reference motion, or null when it has none. */
export function referenceMotion(exerciseId: string): ReferenceMotion | null {
  return scorerMotion(Object.hasOwn(STUB_EXERCISE_IDS, exerciseId) ? STUB_EXERCISE_IDS[exerciseId] : exerciseId);
}
