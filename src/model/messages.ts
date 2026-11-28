// Every message of the five beats that carries data, as a template. None needs a model.
// The two sentences a model may later write are in ./templates.ts; the texts the circle
// sees are the contract's `circleTexts`, repeated nowhere; the cue comes from the
// exercise file. Static labels with no data in them live in the screens.
import { circleTexts, type BerryBreakdown, type Exercise, type Fault, type Instant, type RoutineStatus } from "@/contract";
import { timeLabel } from "@/domain/time";

/** Beat 1. The line on the routine card. */
export function routineStatusLine(routine: { status: RoutineStatus; decidedAt: Instant | null; note: string | null }): string {
  const at = routine.decidedAt ? `, ${timeLabel(routine.decidedAt)}` : "";
  switch (routine.status) {
    case "drafted":
      return "Not reviewed";
    case "sent":
      return "Sent to Alan's medical team";
    case "validated":
      return `Validated by Alan's medical team${at}`;
    case "changed":
      return `Changed by Alan's medical team${at}${routine.note ? `: ${routine.note}` : ""}`;
  }
}

/** Beat 2. On the member's screen, once someone joined. */
export const circleJoinedLine = (circleFirstName: string) => `${circleFirstName} is with you.`;

/** Beat 3. One cue, for the fault with the highest priority. Null when the rep has no fault. The text is the exercise file's. */
export function cueFor(exercise: Pick<Exercise, "checkpoints">, faults: readonly Pick<Fault, "checkpointId">[]): { checkpointId: string; text: string } | null {
  const failed = exercise.checkpoints
    .filter((c) => faults.some((f) => f.checkpointId === c.id))
    .sort((a, b) => a.priority - b.priority)[0];
  return failed ? { checkpointId: failed.id, text: failed.cue.text } : null;
}

/** Beat 5. The berries of the session, with the circle's part named when there is one. */
export function berriesLine(berries: BerryBreakdown): string {
  if (!berries.rewarded) return "Not rewarded: one rewarded session a day.";
  const boost = berries.boost > 0 ? `, including ${berries.boost} because someone from your circle joined` : "";
  return `${berries.total} berries${boost}`;
}

/** Beat 5. The physician log card. */
export const physicianLogLine = (sentAt: Instant | null) => (sentAt ? `Log for a physician: sent, ${timeLabel(sentAt)}` : "Log for a physician: ready");

/** The label on every seeded earlier day. */
export const SAMPLE_DATA_LABEL = "sample data";

/** The circle's fixed texts and the cheer line, from the contract. */
export { circleTexts };
