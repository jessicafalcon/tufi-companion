// Hands behind the body at the end of a band pull-apart: candidate measurements, judged by
// nothing (D-311). They are reported with every pull-apart rep so that real reps can show
// whether one camera facing the person can tell "arms out to the sides" from "arms pulled back
// past the shoulders" at all. No checkpoint, threshold or cue reads them.
//
// The angle, seen from above:
//
//        camera
//          │                 -90  the arm points at the camera
//   ───────●───────  0       0    the arm is out to the side, in line with the shoulders
//      shoulders             +    the hand (or elbow) is behind that line
//
// It is taken in the horizontal plane, against the line through the two shoulders, so a person
// sitting slightly turned reads the same. The two sides are averaged. It needs depth, which the
// pose model gives twice: as `z` of the image landmarks and in its "world" landmarks. Both are
// reported, for the wrists and for the elbows, because nobody has measured which is steadier.
// One number needs no depth: once the hands pass the line of the shoulders they come closer
// together again in the picture, so the wrists' separation dips in the middle of the stretch.
import type { Exercise } from '@/contract';
import { POSE, type Landmark } from '../types';
import { topBand } from './tempo';
import type { Detector } from './types';

export type Joint = 'wrist' | 'elbow';

const JOINTS: Record<Joint, readonly [number, number]> = {
  wrist: [POSE.leftWrist, POSE.rightWrist],
  elbow: [POSE.leftElbow, POSE.rightElbow],
};

/**
 * How far behind the line of the shoulders the two wrists (or elbows) are, in degrees, mean of
 * both sides. 0 is in line with the shoulders, positive is behind, -90 points at the camera.
 * Works on the image landmarks and on the world landmarks alike: x and z only need the same
 * scale, and the smaller z must be the nearer one. Null when a point has no depth.
 */
export function backAngleDeg(points: readonly Landmark[], joint: Joint): number | null {
  const [leftJoint, rightJoint] = JOINTS[joint];
  const needed = [points[POSE.leftShoulder], points[POSE.rightShoulder], points[leftJoint], points[rightJoint]];
  if (needed.some((point) => point === undefined || point.z === undefined || Number.isNaN(point.z))) return null;
  const [leftShoulder, rightShoulder, left, right] = needed as Required<Landmark>[];

  // Along the shoulders, from the person's right to their left, seen from above.
  const along = { x: leftShoulder.x - rightShoulder.x, z: leftShoulder.z - rightShoulder.z };
  const length = Math.hypot(along.x, along.z);
  if (length === 0) return null;
  along.x /= length;
  along.z /= length;
  // Square to the shoulders, pointing away from the camera.
  const away = along.x >= 0 ? { x: -along.z, z: along.x } : { x: along.z, z: -along.x };

  const side = (joint: Required<Landmark>, shoulder: Required<Landmark>, outward: 1 | -1) => {
    const v = { x: joint.x - shoulder.x, z: joint.z - shoulder.z };
    const back = v.x * away.x + v.z * away.z;
    const out = outward * (v.x * along.x + v.z * along.z);
    return (Math.atan2(back, out) * 180) / Math.PI;
  };
  return (side(left, leftShoulder, 1) + side(right, rightShoulder, -1)) / 2;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The measurements this detector reports. Each angle has a robust value (the median) and a "Peak". */
export const HANDS_BACK_MEASURES = [
  'handsBackDegWorld',
  'handsBackDegWorldPeak',
  'handsBackDegImage',
  'handsBackDegImagePeak',
  'elbowsBackDegWorld',
  'elbowsBackDegWorldPeak',
  'elbowsBackDegImage',
  'elbowsBackDegImagePeak',
  'spreadDipAtStretch',
] as const;

type Reading = { t: number; values: Record<string, number | null> };

export const handsBackDetector: Detector = {
  // No checkpoint may ask for these yet: they are not judged.
  provides: () => false,
  reportsFor: (exercise: Exercise) => exercise.repSignal.measure === 'chestWristSpread',

  create(_exercise, settings) {
    let readings: Reading[] = [];
    let now: Record<string, number | null> = {};
    return {
      required: [],
      repBegin() {
        readings = [];
      },
      frame(sample, inRep) {
        const seen = (joint: Joint) => sample.visible([POSE.leftShoulder, POSE.rightShoulder, ...JOINTS[joint]]);
        const angle = (points: Landmark[] | null, joint: Joint) => (points && seen(joint) ? backAngleDeg(points, joint) : null);
        now = {
          handsBackDegWorld: angle(sample.world, 'wrist'),
          handsBackDegImage: angle(sample.landmarks, 'wrist'),
          elbowsBackDegWorld: angle(sample.world, 'elbow'),
          elbowsBackDegImage: angle(sample.landmarks, 'elbow'),
        };
        if (inRep) readings.push({ t: sample.t, values: now });
      },
      // The two wrist angles as they are on this frame, for the line under the picture.
      live(): Record<string, number> {
        const out: Record<string, number> = {};
        for (const name of ['handsBackDegWorld', 'handsBackDegImage']) if (now[name] !== null && now[name] !== undefined) out[name] = now[name] as number;
        return out;
      },
      repEnd(rep) {
        const out: Record<string, number> = {};
        // The stretched part of the rep: from first reaching the top band of the rep signal to last leaving it.
        const band = topBand(rep, settings.topBandFraction);
        if (!band) return out;
        const stretched = readings.filter((reading) => reading.t >= band.first && reading.t <= band.last);
        for (const name of ['handsBackDegWorld', 'handsBackDegImage', 'elbowsBackDegWorld', 'elbowsBackDegImage']) {
          const values = stretched.flatMap((reading) => (reading.values[name] === null ? [] : [reading.values[name] as number]));
          const middle = median(values);
          if (middle === null) continue;
          out[name] = middle;
          out[`${name}Peak`] = Math.max(...values);
        }
        // The dip: between the first and the last time the wrists were at (nearly) their widest,
        // how far their separation fell back, as a share of the widest. Hands that go out and
        // come straight back read about 0.
        const widest = rep.samples.filter((s) => s.signal >= settings.dipPeakFraction * band.peak);
        if (widest.length > 0 && band.peak > 0) {
          const between = rep.samples.filter((s) => s.t >= widest[0].t && s.t <= widest[widest.length - 1].t).map((s) => s.signal);
          out.spreadDipAtStretch = 1 - Math.min(...between) / band.peak;
        }
        return out;
      },
    };
  },
};
