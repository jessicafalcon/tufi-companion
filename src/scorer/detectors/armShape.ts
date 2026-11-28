// The shape of the arms in the flat picture while a band pull-apart is held stretched:
// candidate measurements, judged by nothing (D-312). Depth could not tell arms in line with the
// shoulders from arms pulled back past the body (build log, first trial of the pull-apart).
// What was seen in the picture on those reps is that the "T" of the arms against the body was
// no longer square. These numbers describe that T, so that labelled reps can show which of
// them, if any, changes. No checkpoint, threshold or cue reads them.
//
// "The stretched part" of a rep is from the first to the last moment the wrists' separation was
// in the top band of the rep (see tempo.ts), including whatever happened in between.
import type { Exercise } from '@/contract';
import { shoulderWidth } from '../measures';
import { createSmoother } from '../smooth';
import { POSE, type Landmark } from '../types';
import { median } from './handsBack';
import { topBand } from './tempo';
import type { Detector } from './types';

type Point = { x: number; y: number };
const at = (landmarks: Landmark[], index: number, aspect: number): Point => ({ x: landmarks[index].x * aspect, y: landmarks[index].y });
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const deg = (rad: number) => (rad * 180) / Math.PI;
const clamp = (value: number) => Math.min(1, Math.max(-1, value));

/** Angle between the line from `from` to `to` and straight down: 0 hangs, 90 is level, more is above level. */
const fromDown = (from: Point, to: Point) => (length(from, to) === 0 ? 0 : deg(Math.acos(clamp((to.y - from.y) / length(from, to)))));

export type ArmShape = {
  /** Shoulder to elbow against straight down. 90 is a level T. */
  upperArmDeg: number;
  /** Shoulder to wrist against straight down. 90 is a level T. */
  armDeg: number;
  /** The angle at the elbow between the upper arm and the forearm, in the picture. 180 is straight. */
  elbowBendDeg: number;
  /** Shoulder to wrist in the picture, in shoulder widths. An arm pointing towards or away from the camera looks shorter. */
  armLength: number;
};

/** The shape of one arm in the picture. */
export function armShape(landmarks: Landmark[], aspect: number, side: 'left' | 'right'): ArmShape {
  const left = side === 'left';
  const shoulder = at(landmarks, left ? POSE.leftShoulder : POSE.rightShoulder, aspect);
  const elbow = at(landmarks, left ? POSE.leftElbow : POSE.rightElbow, aspect);
  const wrist = at(landmarks, left ? POSE.leftWrist : POSE.rightWrist, aspect);
  const upper = length(elbow, shoulder);
  const fore = length(elbow, wrist);
  const cos = upper === 0 || fore === 0 ? -1 : ((shoulder.x - elbow.x) * (wrist.x - elbow.x) + (shoulder.y - elbow.y) * (wrist.y - elbow.y)) / (upper * fore);
  const width = shoulderWidth(landmarks, aspect);
  return {
    upperArmDeg: fromDown(shoulder, elbow),
    armDeg: fromDown(shoulder, wrist),
    elbowBendDeg: deg(Math.acos(clamp(cos))),
    armLength: width === 0 ? 0 : length(shoulder, wrist) / width,
  };
}

export const ARM_NEEDS = [POSE.leftShoulder, POSE.rightShoulder, POSE.leftElbow, POSE.rightElbow, POSE.leftWrist, POSE.rightWrist] as const;

/** The measurements this detector reports. */
export const ARM_SHAPE_MEASURES = [
  'stretchUpperArmDegLeft',
  'stretchUpperArmDegRight',
  'stretchUpperArmDeg',
  'stretchUpperArmDegOff',
  'stretchUpperArmDegDiff',
  'stretchArmDegLeft',
  'stretchArmDegRight',
  'stretchArmDeg',
  'stretchArmDegOff',
  'stretchArmDegDiff',
  'stretchElbowBendDegLeft',
  'stretchElbowBendDegRight',
  'stretchElbowBendDeg',
  'stretchElbowBendDegMin',
  'stretchElbowBendDegDiff',
  'stretchSpreadShare',
  'stretchSpreadShareOfSet',
  'stretchArmLength',
  'stretchArmLengthShareOfSet',
  'stretchShoulderWidthShare',
] as const;

type Reading = { t: number; left: ArmShape; right: ArmShape; width: number };

export const armShapeDetector: Detector = {
  // No checkpoint may ask for these yet: they are not judged.
  provides: () => false,
  reportsFor: (exercise: Exercise) => exercise.repSignal.measure === 'chestWristSpread',

  create(_exercise, settings) {
    let readings: Reading[] = [];
    // Over the set so far, since the starting position was last held.
    let widestSpread = 0;
    let longestArm = 0;
    const armSmoother = createSmoother(settings.smoothingMs);
    let startWidth = { sum: 0, frames: 0 };
    let baselineWidth: number | null = null;

    return {
      required: [],
      startFrame(sample) {
        startWidth.sum += shoulderWidth(sample.landmarks, sample.aspect);
        startWidth.frames += 1;
      },
      startReset() {
        startWidth = { sum: 0, frames: 0 };
        baselineWidth = null;
        widestSpread = 0;
        longestArm = 0;
      },
      startConfirmed() {
        baselineWidth = startWidth.frames > 0 ? startWidth.sum / startWidth.frames : null;
      },
      repBegin() {
        readings = [];
        armSmoother.reset();
      },
      frame(sample, inRep) {
        if (!inRep || !sample.visible(ARM_NEEDS)) return;
        const reading: Reading = {
          t: sample.t,
          left: armShape(sample.landmarks, sample.aspect, 'left'),
          right: armShape(sample.landmarks, sample.aspect, 'right'),
          width: shoulderWidth(sample.landmarks, sample.aspect),
        };
        readings.push(reading);
        longestArm = Math.max(longestArm, armSmoother.push(sample.t, (reading.left.armLength + reading.right.armLength) / 2));
      },
      repEnd(rep) {
        const out: Record<string, number> = {};
        const band = topBand(rep, settings.topBandFraction);
        if (!band) return out;
        widestSpread = Math.max(widestSpread, band.peak);

        // The wrists' separation as it was held, against its widest moment in this rep and in the set.
        const held = median(rep.samples.filter((s) => s.t >= band.first && s.t <= band.last).map((s) => s.signal));
        if (held !== null && band.peak > 0) {
          out.stretchSpreadShare = held / band.peak;
          out.stretchSpreadShareOfSet = held / widestSpread;
        }

        const stretched = readings.filter((reading) => reading.t >= band.first && reading.t <= band.last);
        if (stretched.length === 0) return out;
        const mid = (pick: (reading: Reading) => number) => median(stretched.map(pick)) as number;

        for (const [name, key] of [
          ['stretchUpperArmDeg', 'upperArmDeg'],
          ['stretchArmDeg', 'armDeg'],
          ['stretchElbowBendDeg', 'elbowBendDeg'],
        ] as const) {
          const left = mid((r) => r.left[key]);
          const right = mid((r) => r.right[key]);
          out[`${name}Left`] = left;
          out[`${name}Right`] = right;
          out[name] = (left + right) / 2;
          out[`${name}Diff`] = left - right;
          const every = stretched.flatMap((r) => [r.left[key], r.right[key]]);
          // The extreme: for the two arm angles, the furthest any frame of either arm was from a level T;
          // for the elbow, the most bent it was.
          if (key === 'elbowBendDeg') out[`${name}Min`] = Math.min(...every);
          else out[`${name}Off`] = Math.max(...every.map((value) => Math.abs(value - 90)));
        }

        const arm = mid((r) => (r.left.armLength + r.right.armLength) / 2);
        out.stretchArmLength = arm;
        if (longestArm > 0) out.stretchArmLengthShareOfSet = arm / longestArm;
        if (baselineWidth !== null && baselineWidth > 0) out.stretchShoulderWidthShare = mid((r) => r.width) / baselineWidth;
        return out;
      },
    };
  },
};
