// The reference motion of each exercise (D-071, D-327): one loop of made-up frames that the
// session screen draws, so the member sees the movement before and while doing it. The loop is
// the starting position held, one clean rep, and the starting position again, so it repeats
// without a jump. A test runs every loop through the real pipeline with the exercise's own file:
// each rep is counted and meets the form, with no fault and no cue. So the reference never shows
// what the scorer would flag.
//
// The points are in the trace's format (D-323): the eleven TRACE_POINTS in order, [x, y] in units
// of the picture's height, x from 0 to 16/9, not mirrored. Numbers only.
import { HANDS_FRONT, movement, pull, raise, SYNTHETIC_ASPECT, tilt, type Segment } from './figure/seated';
import { standingMovement, yRaise, type StandingSegment } from './figure/standing';
import { tracePoints, type TracePoint } from './trace';
import type { Frame } from './types';

export type ReferenceMotion = {
  exerciseId: string;
  /** Frames a second. */
  fps: number;
  /** The loop's length: the last frame is followed by the first, one frame later. */
  durationMs: number;
  /** `t` in whole milliseconds from 0. */
  frames: { t: number; points: TracePoint[] }[];
};

const FPS = 30;
/** The starting position, held before the rep. */
const START_MS = 1200;

const seated = (segments: Segment[], from?: Parameters<typeof movement>[1]) => movement([{ ms: START_MS, to: {} }, ...segments], { fps: FPS, ...from });
const standing = (segments: StandingSegment[]) => standingMovement([{ ms: START_MS, to: {} }, ...segments], { fps: FPS });

const BUILDERS: Record<string, () => Frame[]> = {
  'shoulder-band-lateral-raise': () => seated(raise()),
  'shoulder-band-pull-apart': () => seated(pull(), { from: HANDS_FRONT }),
  // One tilt to the person's right, then one to the left, each held for the programme's 5 s.
  'neck-side-tilt': () => seated([...tilt({ toDeg: 35, restMs: 1000 }), ...tilt({ toDeg: -35, restMs: 1000 })]),
  'standing-y-raise': () => standing(yRaise()),
};

const built = new Map<string, ReferenceMotion>();

/** One loop of the exercise done cleanly, or null for an exercise with no motion. */
export function referenceMotion(exerciseId: string): ReferenceMotion | null {
  const build = Object.hasOwn(BUILDERS, exerciseId) ? BUILDERS[exerciseId] : undefined;
  if (!build) return null;
  let motion = built.get(exerciseId);
  if (!motion) {
    const frames = build().map((frame) => ({
      t: Math.round(frame.t),
      points: tracePoints(frame.landmarks ?? [], frame.aspect ?? SYNTHETIC_ASPECT, 0),
    }));
    motion = { exerciseId, fps: FPS, durationMs: Math.round((frames.length * 1000) / FPS), frames };
    built.set(exerciseId, motion);
  }
  // A copy, so a caller that changes it changes nothing for the next one.
  return { ...motion, frames: motion.frames.map((frame) => ({ t: frame.t, points: frame.points.map(([x, y]): TracePoint => [x, y]) })) };
}
