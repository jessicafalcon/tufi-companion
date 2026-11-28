// What the reviewer's figure points at, by checkpoint id (task 3.8, D-051, D-219): the part tinted
// and the dashed reference line. The one table of it. A checkpoint not in it (`tempo`, `hold`, or an
// id this table does not know) gets no tint and no line.
import { ARM_PARTS, type BodyPartName } from "./body";

export type GuideLine =
  /** Through the shoulders as they were in the first frame: they should not rise above it. */
  | "shoulders-in-first-frame"
  /** Across the frame at the shoulders' height in the frame shown: the wrists should not pass it. */
  | "shoulder-height-now";

export type Guidance = { tint: readonly BodyPartName[]; line: GuideLine };

const SHOULDERS_RISING: Guidance = { tint: ["shoulders", "neck"], line: "shoulders-in-first-frame" };

export const GUIDANCE: ReadonlyMap<string, Guidance> = new Map<string, Guidance>([
  ["shrug", SHOULDERS_RISING],
  ["shoulder-lift-opposite-side", SHOULDERS_RISING],
  ["shoulder-lift-same-side", SHOULDERS_RISING],
  ["range", { tint: ARM_PARTS, line: "shoulder-height-now" }],
]);

/** The guidance for a checkpoint, or null: no tint and no line. */
export function guidanceFor(checkpointId: string | undefined): Guidance | null {
  return (checkpointId !== undefined && GUIDANCE.get(checkpointId)) || null;
}
