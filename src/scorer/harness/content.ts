// What the harness offers: the exercises in its picker and the made-up frames of its replay.
import type { Exercise } from '@/contract';
import { CALIBRATING_EXERCISES } from '../calibrating';
import { readsY } from '../detectors/yRaise';
import { EXERCISES } from '../exercises';
import { standingHold, standingMovement, yRaise } from '../testing/standing';
import { HANDS_FRONT, movement, pull, raise, startHold, tilt, type Segment } from '../testing/synthetic';
import type { Frame } from '../types';

/** The exercise files in data/exercises/, then those being calibrated in data/exercises/calibrating/ (D-324). */
export const HARNESS_EXERCISES: Exercise[] = [...EXERCISES, ...CALIBRATING_EXERCISES];

/** Eight standing Y raises: clean, too wide, too narrow, too low, leaning to the left, leaning back, shrugged, lowered fast. */
const ys = () => [standingHold(), ...yRaise(), ...yRaise({ peakDeg: 130 }), ...yRaise({ peakDeg: 177 }), ...yRaise({ peakDeg: 100 }), ...yRaise({ leanDeg: 16 }), ...yRaise({ backDeg: 20 }), ...yRaise({ shrug: 0.6 }), ...yRaise({ downMs: 500 })];

/** Six arm raises after the starting position: clean, clean, shrugged, clean, well above shoulder height, and dropped fast. */
const raises = (): Segment[] => [startHold(), ...raise(), ...raise(), ...raise({ shrug: 0.4 }), ...raise(), ...raise({ peakDeg: 125 }), ...raise({ downMs: 450 })];

/** Six band pull-aparts after the starting position: clean, clean, shrugged, clean, rushed, clean. */
const pulls = (): Segment[] => [startHold(), ...pull(), ...pull(), ...pull({ shrug: 0.4 }), ...pull(), ...pull({ outMs: 400, holdMs: 100, backMs: 400 }), ...pull()];

/**
 * Six side tilts after the starting position, right and left in turn: clean, clean, the shoulder
 * on the side of the tilt lifted, the other shoulder lifted, held for about a second only, clean.
 */
const tilts = (): Segment[] => [
  startHold(),
  ...tilt({ toDeg: 35 }),
  ...tilt({ toDeg: -35 }),
  ...tilt({ toDeg: 35, lift: { side: 'same', by: 0.2 } }),
  ...tilt({ toDeg: -35, lift: { side: 'opposite', by: 0.2 } }),
  ...tilt({ toDeg: 35, holdMs: 1000 }),
  ...tilt({ toDeg: -35 }),
];

/** Made-up frames for an exercise: its own movement where the figure can do it, arm raises otherwise. */
export function replayFrames(exercise: Exercise): Frame[] {
  if (readsY(exercise)) return standingMovement(ys());
  if (exercise.repSignal.measure === 'chestWristSpread') return movement(pulls(), { from: HANDS_FRONT });
  if (exercise.repSignal.measure === 'headTiltAbsDeg') return movement(tilts());
  return movement(raises());
}

/**
 * A whole routine for the "go on to the next exercise" replay: six raises, then picking up the
 * band with some fumbling and one stretch of the arms, then six pull-aparts.
 */
export function routineFrames(): Frame[] {
  const between: Segment[] = [
    { ms: 1500, to: {} },
    { ms: 400, to: { handSpread: 2.8 } },
    { ms: 300, to: { handSpread: 1.2 } },
    { ms: 300, to: { handSpread: 3.0 } },
    { ms: 300, to: { handSpread: 0.8 } },
    { ms: 800, to: { handSpread: 0 } },
    { ms: 700, to: { armDeg: 80 } },
    { ms: 700, to: { armDeg: 8 } },
    { ms: 600, to: {} },
    { ms: 300, to: HANDS_FRONT },
  ];
  const sixRaises = Array.from({ length: 6 }, () => raise()).flat();
  const sixPulls = Array.from({ length: 6 }, () => pull()).flat();
  return movement([startHold(), ...sixRaises, ...between, startHold(), ...sixPulls, { ms: 1500, to: {} }]);
}
