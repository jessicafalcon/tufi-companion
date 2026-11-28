// The stand-in scorer: reps come from button presses, not from a camera (task 2.4).
// It implements the contract's Scorer, so the camera scorer of phase 3 can take its place.
import type { Exercise, RepResult, Scorer, ScorerStatus } from "@/contract";
import { standinTrace } from "./standinTrace";

type Callbacks = Parameters<Scorer["start"]>[1];

function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // crypto.randomUUID needs a secure context. This gives the same shape without one.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The checkpoint "Rep with a shrug" breaks: `shrug`, otherwise the smallest priority, the first in the file on a tie (D-218). */
export function faultyCheckpoint(exercise: Exercise): Exercise["checkpoints"][number] | null {
  const shrug = exercise.checkpoints.find((c) => c.id === "shrug");
  if (shrug) return shrug;
  return exercise.checkpoints.reduce<Exercise["checkpoints"][number] | null>((first, c) => (first === null || c.priority < first.priority ? c : first), null);
}

export class StandinScorer implements Scorer {
  private exercise: Exercise | null = null;
  private on: Callbacks | null = null;
  private keepsTrace = false;

  /** The member's trace setting (task 3.8). Off until told otherwise: with it off, no rep carries a trace. */
  setTraceOptIn(enabled: boolean): void {
    this.keepsTrace = enabled;
  }

  async start(exercise: Exercise, on: Callbacks): Promise<void> {
    this.exercise = exercise;
    this.on = on;
    const status: ScorerStatus = "counting"; // No camera to load and no starting position to wait for.
    on.status(status);
    on.cue(null);
  }

  stop(): void {
    this.on = null;
    this.exercise = null;
  }

  /**
   * A button press. "shrug" reports the exercise's shrug checkpoint as passed, with that checkpoint's
   * cue; on an exercise with no `shrug`, its first checkpoint by priority (D-218). A "shrug" rep never
   * met the form, so it never moves the counter (D-051).
   */
  press(kind: "good" | "shrug"): void {
    const { exercise, on } = this;
    if (!exercise || !on) return;

    // A good rep sits exactly on every threshold, which is within the form.
    const measurements: Record<string, number> = Object.fromEntries(exercise.checkpoints.map((c) => [c.measure, c.threshold]));
    const faulty = kind === "shrug" ? faultyCheckpoint(exercise) : null;
    const faults: RepResult["faults"] = [];
    if (faulty) {
      const beyond = faulty.margin + Math.max(faulty.margin, Math.abs(faulty.threshold) * 0.25, 0.01);
      const value = faulty.limit === "max" ? faulty.threshold + beyond : faulty.threshold - beyond;
      measurements[faulty.measure] = value;
      faults.push({ checkpointId: faulty.id, value, threshold: faulty.threshold, offBy: Math.abs(value - faulty.threshold) });
    }

    on.rep({
      repId: newId(),
      exerciseId: exercise.id,
      setIndex: 0, // The session screen numbers the reps (D-203).
      repIndex: 0,
      durationMs: 2000,
      measurements,
      faults,
      metForm: kind === "good",
      exerciseVersion: exercise.version,
      // A made-up figure, only for a flagged rep and only when the member opted in (D-215).
      ...(faulty && this.keepsTrace ? { trace: standinTrace() } : {}),
    });
    on.cue(faulty ? { checkpointId: faulty.id, text: faulty.cue.text } : null);
  }
}
