// Three made-up exercise files for the tests of the rules. They are not the real exercises:
// those live in data/exercises/ and belong to the scorer lane. The thresholds here mean nothing.
import type { Exercise } from "@/contract";

const cue = (text: string) => ({ text, sourceName: "Test source", sourceUrl: "https://example.org/source" });

const exercise = (id: string, name: string): Exercise => ({
  id,
  name,
  version: `${id}-test-1`,
  model: "pose",
  facing: "front",
  equipment: null,
  start: { description: "Stand facing the camera.", measure: "armAngle", max: 20, holdMs: 500 },
  repSignal: { measure: "armAngle", enter: 60, exit: 30 },
  checkpoints: [
    // The shoulder must not rise towards the ear by more than 0.15 (+ 0.02 of margin).
    { id: "shrug", measure: "shrugRatio", limit: "max", threshold: 0.15, margin: 0.02, chosenBy: "test", priority: 1, cue: cue("Keep your shoulders down.") },
    // The arm must reach at least 80 degrees (- 5 of margin).
    { id: "range", measure: "peakAngle", limit: "min", threshold: 80, margin: 5, chosenBy: "test", priority: 2, cue: cue("Lift a little higher.") },
    // The rep must take at least 1.5 seconds.
    { id: "tempo", measure: "seconds", limit: "min", threshold: 1.5, margin: 0, chosenBy: "test", priority: 3, cue: cue("Slow down.") },
  ],
  target: { sets: 1, reps: 6 },
});

export const testExercises: Record<string, Exercise> = {
  "lateral-raise": exercise("lateral-raise", "Lateral raise with a band"),
  "band-pull-apart": exercise("band-pull-apart", "Band pull-apart"),
  "side-tilt": exercise("side-tilt", "Side tilt"),
};

/** The demo's routine: three exercises of one set of six reps, a target of 18. */
export const testRoutine = [
  { exerciseId: "lateral-raise", sets: 1, reps: 6 },
  { exerciseId: "band-pull-apart", sets: 1, reps: 6 },
  { exerciseId: "side-tilt", sets: 1, reps: 6 },
];

/** Measurements of a rep with no fault, and of one that shrugs. */
export const goodRep = { shrugRatio: 0.05, peakAngle: 88, seconds: 2.1 };
export const shrugRep = { shrugRatio: 0.3, peakAngle: 88, seconds: 2.1 };
