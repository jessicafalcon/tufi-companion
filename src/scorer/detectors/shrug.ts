// Shrug: how much the distance from shoulder to ear has shortened, against the person's own
// baseline. The baseline is captured while the starting position is held, so a person who sits
// with high shoulders is not flagged for it. Shared by every exercise that names 'shrugRatio'.
//
//   shrugRatio = 1 - (distance now / distance at the start), the larger of the two sides
//   0 is the starting posture, 0.25 is a quarter shorter. The rep's value is its peak.
//
// The distance is from each shoulder up to the midpoint between the ears, so a head that tilts
// (one ear down, the other up) does not read as a shoulder coming up. Three guards (D-306):
//   - a baseline too small to judge refuses the starting position;
//   - frames where the head is tilted well away from its starting angle are not read;
//   - between reps, shoulders seen clearly lower than the baseline, with the ears where they
//     were, move the baseline down: the start was taken with the shoulders already up.
import { FRAME_MEASURES, shoulderWidth } from '../measures';
import { createSmoother } from '../smooth';
import { POSE, type Landmark } from '../types';
import type { Detector } from './types';

export const SHRUG_MEASURE = 'shrugRatio';
export const EAR_SHOULDER_NEEDS = [POSE.leftEar, POSE.rightEar, POSE.leftShoulder, POSE.rightShoulder] as const;

export type ShoulderReading = {
  /** Vertical distance from each shoulder up to the midpoint between the ears, in shoulder widths. */
  left: number;
  right: number;
  /** Height of the ears' midpoint in the picture, in shoulder widths. */
  earY: number;
  /** Tilt of the line between the ears, in degrees. */
  tilt: number;
};

export function readShoulders(landmarks: Landmark[], aspect: number): ShoulderReading | null {
  const width = shoulderWidth(landmarks, aspect);
  if (width === 0) return null;
  const earY = (landmarks[POSE.leftEar].y + landmarks[POSE.rightEar].y) / 2;
  return {
    left: (landmarks[POSE.leftShoulder].y - earY) / width,
    right: (landmarks[POSE.rightShoulder].y - earY) / width,
    earY: earY / width,
    tilt: FRAME_MEASURES.earLineTiltDeg.compute(landmarks, aspect),
  };
}

type Sum = { left: number; right: number; earY: number; tilt: number; frames: number; since: number | null };
const emptySum = (): Sum => ({ left: 0, right: 0, earY: 0, tilt: 0, frames: 0, since: null });
const add = (sum: Sum, reading: ShoulderReading, t: number) => {
  sum.left += reading.left;
  sum.right += reading.right;
  sum.earY += reading.earY;
  sum.tilt += reading.tilt;
  sum.frames += 1;
  sum.since ??= t;
};
const meanOf = (sum: Sum) => ({ left: sum.left / sum.frames, right: sum.right / sum.frames, earY: sum.earY / sum.frames, tilt: sum.tilt / sum.frames });

export const shrugDetector: Detector = {
  provides: (measure) => measure === SHRUG_MEASURE,

  create(_exercise, settings) {
    let start = emptySum();
    let lower = emptySum();
    let baseline: ReturnType<typeof meanOf> | null = null;
    let current: number | null = null;
    let peak: number | null = null;
    const smoothLeft = createSmoother(settings.smoothingMs);
    const smoothRight = createSmoother(settings.smoothingMs);

    const clearStart = () => {
      start = emptySum();
      lower = emptySum();
      baseline = null;
      current = null;
      smoothLeft.reset();
      smoothRight.reset();
    };

    return {
      required: EAR_SHOULDER_NEEDS,

      startFrame(sample) {
        const reading = readShoulders(sample.landmarks, sample.aspect);
        if (reading) add(start, reading, sample.t);
      },
      startReset: clearStart,
      startConfirmed() {
        if (start.frames === 0) return false;
        const mean = meanOf(start);
        // Ears level with the shoulders or below them: not a seated person seen from the front.
        if (mean.left < settings.minShrugBaseline || mean.right < settings.minShrugBaseline) return false;
        baseline = mean;
        return true;
      },

      repBegin() {
        peak = null;
        lower = emptySum();
      },
      frame(sample, inRep) {
        if (!baseline) return;
        const reading = readShoulders(sample.landmarks, sample.aspect);
        if (!reading || Math.abs(reading.tilt - baseline.tilt) > settings.shrugMaxHeadTiltDeg) {
          // Head tilted: the ears are no longer a fixed point. This frame is not read.
          current = null;
          lower = emptySum();
          smoothLeft.reset();
          smoothRight.reset();
          return;
        }
        const left = smoothLeft.push(sample.t, reading.left);
        const right = smoothRight.push(sample.t, reading.right);
        current = Math.max(1 - left / baseline.left, 1 - right / baseline.right);
        if (inRep) {
          peak = peak === null ? current : Math.max(peak, current);
          return;
        }

        // Between reps: are the shoulders resting clearly lower than at the start, ears unmoved?
        const drop = 1 + settings.shrugRebaselineDrop;
        const bothLower = reading.left > baseline.left * drop && reading.right > baseline.right * drop;
        const earsStayed = Math.abs(reading.earY - baseline.earY) <= settings.shrugRebaselineEarTolerance;
        if (!bothLower || !earsStayed) {
          lower = emptySum();
          return;
        }
        add(lower, reading, sample.t);
        if (lower.since !== null && sample.t - lower.since >= settings.shrugRebaselineMs) {
          baseline = meanOf(lower);
          lower = emptySum();
        }
      },
      repEnd(): Record<string, number> {
        return peak === null ? {} : { [SHRUG_MEASURE]: peak };
      },
      live(): Record<string, number> {
        return current === null ? {} : { [SHRUG_MEASURE]: current };
      },
      peakingNow(): Record<string, number> {
        return current === null ? {} : { [SHRUG_MEASURE]: current };
      },
    };
  },
};
