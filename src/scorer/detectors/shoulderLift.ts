// Shoulder lift during a head tilt: how far a shoulder rises against its own starting height,
// in shoulder widths. For the neck side tilt, where only the head should move (D-315).
//
//   lift of one shoulder = (its height while upright - its height now) / shoulder width while upright
//   0 is where it was, 0.1 is a tenth of a shoulder width higher, negative is lower.
//
//   shoulderLiftOppositeSide   the highest the shoulder away from the tilt came during the rep
//   shoulderLiftSameSide       the highest the shoulder the ear goes towards came
//   shoulderLiftRatio          the higher of the two
//
// A file may judge any of the three. The side tilt judges each shoulder against its own line
// (D-318): on a clean tilt the opposite shoulder already reads 0.02 to 0.07, the tilt itself
// moves that reading, while the same-side one stays near zero, so one line cannot serve both.
//
// The starting height is taken while the starting position is held. Between reps it follows the
// person: while the head is upright it is the mean over a window as long as the starting
// position's hold, ending `shoulderBaselineGuardMs` before now. So a person who shifts on the
// chair between two tilts is not flagged for it on every tilt after, and a shoulder that starts
// to rise just before the head tilts is not taken into the height it is judged against.
//
// Reported beside them and judged by nothing:
//   shoulderLiftSameSideHeld, shoulderLiftOppositeSideHeld  each shoulder as held: the median over
//                                                           the frames at or past the enter level
//   headTiltSignedPeakDeg   the tilt at its furthest, with its sign: positive is the person's right
//   tiltSide                1 for a tilt to the person's right, -1 to the left
//   tiltedMs                from the first to the last frame at or past the enter level: a second
//                           reading of the hold, beside the tempo detector's `holdMs`
import { shoulderWidth } from '../measures';
import { createSmoother } from '../smooth';
import { POSE } from '../types';
import type { Detector, FrameSample } from './types';

export const SHOULDER_LIFT_MEASURE = 'shoulderLiftRatio';
export const SHOULDER_LIFT_SAME_SIDE = 'shoulderLiftSameSide';
export const SHOULDER_LIFT_OPPOSITE_SIDE = 'shoulderLiftOppositeSide';
const JUDGEABLE: readonly string[] = [SHOULDER_LIFT_MEASURE, SHOULDER_LIFT_SAME_SIDE, SHOULDER_LIFT_OPPOSITE_SIDE];
const SHOULDERS = [POSE.leftShoulder, POSE.rightShoulder] as const;

type Heights = { left: number; right: number; width: number };
type Sum = Heights & { frames: number };
const emptySum = (): Sum => ({ left: 0, right: 0, width: 0, frames: 0 });

function read(sample: FrameSample): Heights {
  return {
    left: sample.landmarks[POSE.leftShoulder].y,
    right: sample.landmarks[POSE.rightShoulder].y,
    width: shoulderWidth(sample.landmarks, sample.aspect),
  };
}

function add(sum: Sum, heights: Heights) {
  sum.left += heights.left;
  sum.right += heights.right;
  sum.width += heights.width;
  sum.frames += 1;
}

const meanOf = (sum: Sum): Heights => ({ left: sum.left / sum.frames, right: sum.right / sum.frames, width: sum.width / sum.frames });

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export const shoulderLiftDetector: Detector = {
  provides: (measure) => JUDGEABLE.includes(measure),

  create(exercise, settings) {
    const { enter, exit } = exercise.repSignal;
    const rising = enter >= exit;
    // "Upright" between reps is the starting position's own range when the start and the rep are
    // read from the same measure, and otherwise the level a rep comes back under.
    const uprightMax = exercise.start.measure === exercise.repSignal.measure && exercise.start.max !== undefined ? exercise.start.max : exit;
    const uprightMs = exercise.start.holdMs;

    let start = emptySum();
    let upright: (Heights & { t: number })[] = [];
    let baseline: Heights | null = null;
    let current: { left: number; right: number; tilt: number } | null = null;
    let frames: { left: number; right: number; tilt: number; t: number; past: boolean }[] = [];
    /** The tilt at its furthest so far in the rep: its sign is the side the head is tilted to. */
    let furthestTilt: number | null = null;
    const smoothLeft = createSmoother(settings.smoothingMs);
    const smoothRight = createSmoother(settings.smoothingMs);

    return {
      required: SHOULDERS,
      needsHead: true,

      startFrame(sample) {
        add(start, read(sample));
      },
      startReset() {
        start = emptySum();
        upright = [];
        baseline = null;
        current = null;
        frames = [];
        smoothLeft.reset();
        smoothRight.reset();
      },
      startConfirmed() {
        if (start.frames === 0) return false;
        const mean = meanOf(start);
        // Shoulders on top of each other: nothing to measure a lift in.
        if (!(mean.width > 0)) return false;
        baseline = mean;
        return true;
      },

      repBegin() {
        frames = [];
        upright = [];
        furthestTilt = null;
      },
      frame(sample, inRep) {
        if (!baseline || !sample.head) return;
        const now = read(sample);
        const left = smoothLeft.push(sample.t, (baseline.left - now.left) / baseline.width);
        const right = smoothRight.push(sample.t, (baseline.right - now.right) / baseline.width);
        current = { left, right, tilt: sample.head.tilt };
        if (inRep) {
          frames.push({ left, right, tilt: sample.head.tilt, t: sample.t, past: rising ? sample.signal >= enter : sample.signal <= enter });
          // Kept as repEnd finds it: the first frame to go that far wins.
          if (furthestTilt === null || Math.abs(sample.head.tilt) > Math.abs(furthestTilt)) furthestTilt = sample.head.tilt;
          return;
        }

        // Between reps, head upright: this is where the shoulders rest now.
        if (rising ? sample.signal > uprightMax : sample.signal < uprightMax) {
          upright = [];
          return;
        }
        const guard = settings.shoulderBaselineGuardMs;
        upright.push({ ...now, t: sample.t });
        upright = upright.filter((frame) => sample.t - frame.t <= uprightMs + guard);
        // Upright for the whole window and the guard after it: the window is where the shoulders rest.
        if (sample.t - upright[0].t >= uprightMs + guard - 1e-6) {
          const window = emptySum();
          for (const frame of upright) if (sample.t - frame.t >= guard) add(window, frame);
          const mean = meanOf(window);
          if (window.frames > 0 && mean.width > 0) baseline = mean;
        }
      },
      repEnd(): Record<string, number> {
        if (frames.length === 0) return {};
        // The frame where the head was furthest from upright gives the side.
        const furthest = frames.reduce((best, frame) => (Math.abs(frame.tilt) > Math.abs(best.tilt) ? frame : best));
        const toRight = furthest.tilt >= 0;
        const same = (frame: { left: number; right: number }) => (toRight ? frame.right : frame.left);
        const opposite = (frame: { left: number; right: number }) => (toRight ? frame.left : frame.right);
        const peakSame = Math.max(...frames.map(same));
        const peakOpposite = Math.max(...frames.map(opposite));
        const past = frames.filter((frame) => frame.past);
        const held = past.length > 0 ? past : frames;
        return {
          [SHOULDER_LIFT_MEASURE]: Math.max(peakSame, peakOpposite),
          [SHOULDER_LIFT_SAME_SIDE]: peakSame,
          [SHOULDER_LIFT_OPPOSITE_SIDE]: peakOpposite,
          shoulderLiftSameSideHeld: median(held.map(same)),
          shoulderLiftOppositeSideHeld: median(held.map(opposite)),
          headTiltSignedPeakDeg: furthest.tilt,
          tiltSide: toRight ? 1 : -1,
          tiltedMs: past.length > 0 ? Math.round(past[past.length - 1].t - past[0].t) : 0,
        };
      },
      live(): Record<string, number> {
        return current === null ? {} : { headTiltDeg: current.tilt, shoulderLiftLeft: current.left, shoulderLiftRight: current.right };
      },
      peakingNow(): Record<string, number> {
        if (current === null) return {};
        const both = { [SHOULDER_LIFT_MEASURE]: Math.max(current.left, current.right) };
        // Which shoulder is which is known once the head has gone to a side: the same rule as repEnd.
        if (furthestTilt === null) return both;
        const toRight = furthestTilt >= 0;
        return {
          ...both,
          [SHOULDER_LIFT_SAME_SIDE]: toRight ? current.right : current.left,
          [SHOULDER_LIFT_OPPOSITE_SIDE]: toRight ? current.left : current.right,
        };
      },
    };
  },
};
