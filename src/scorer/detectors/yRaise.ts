// The standing Y raise (D-068, D-325): the Y's width at the top of the rep, judged, and every
// other number Jessica's labelled runs need, reported and judged by nothing.
//
//   each upper arm's angle from the torso's axis (hips' midpoint to shoulders' midpoint), signed,
//   so a sideways lean reads as lean and not as a wider or narrower Y (D-328):
//
//          -  0  +            0     the upper arm points straight up (an "I")
//           \ | /             +30   a Y, the elbow away from the body's midline
//            \|/              +90   level, a "T"
//       ──────●──────         -     the elbow crossed past straight up, towards the head
//
// "The top of the rep" is its top band: from the first to the last moment the rep signal was
// within `topBandFraction` of its peak (see tempo.ts). The Y width is each side's median there;
// too wide is judged on the wider side, too narrow on the narrower one.
//
// The back arch happens towards the camera, so it is a depth reading (D-068 (3)). The candidates
// are each a change from the starting position, so the person's own posture is the zero.
import type { Exercise } from '@/contract';
import { shoulderWidth, shoulderTiltSigned, torsoLeanSigned } from '../measures';
import { POSE, type Landmark } from '../types';
import { armShape } from './armShape';
import { median } from './handsBack';
import { topBand } from './tempo';
import type { Detector } from './types';

/** The measurements a checkpoint may judge. */
export const Y_JUDGED_MEASURES = ['yArmFromUpDegWidest', 'yArmFromUpDegNarrowest'] as const;

/** True for an exercise that judges the Y's width: the Y raise. Its other numbers are then reported too. */
export const readsY = (exercise: Pick<Exercise, 'checkpoints'>) =>
  exercise.checkpoints.some((checkpoint) => (Y_JUDGED_MEASURES as readonly string[]).includes(checkpoint.measure));

type Point = { x: number; y: number };
const at = (landmarks: Landmark[], index: number, aspect: number): Point => ({ x: landmarks[index].x * aspect, y: landmarks[index].y });
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const deg = (rad: number) => (rad * 180) / Math.PI;
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Signed angle in degrees from the direction `axis` to the direction `v`, in the picture: positive turns towards image right. */
const signedAngle = (axis: Point, v: Point) => deg(Math.atan2(axis.x * v.y - axis.y * v.x, axis.x * v.x + axis.y * v.y));

/** The torso's axis in the picture: from the hips' midpoint to the shoulders' midpoint. */
const torsoAxis = (l: Landmark[], aspect: number): Point => {
  const shoulders = mid(at(l, POSE.leftShoulder, aspect), at(l, POSE.rightShoulder, aspect));
  const hips = mid(at(l, POSE.leftHip, aspect), at(l, POSE.rightHip, aspect));
  return { x: shoulders.x - hips.x, y: shoulders.y - hips.y };
};

/** True when the person's left shoulder is on the right of the picture, as when facing an unmirrored camera. */
export const leftShoulderOnRight = (l: Landmark[]) => l[POSE.leftShoulder].x >= l[POSE.rightShoulder].x;

export type ArmAngleOptions = {
  /** What "straight up" is: the torso's axis (judged) or the picture's vertical (reported). Default the torso. */
  against?: 'torso' | 'picture';
  /** Which arm segment: shoulder to elbow (default), or shoulder to wrist. */
  joint?: 'elbow' | 'wrist';
  /** Which side of the picture the person's left shoulder is on; the detector takes it from the starting position. Default: this frame's. */
  leftOnRight?: boolean;
};

/**
 * An arm's angle from straight up, in degrees, signed: positive is away from the body's midline,
 * negative is crossed past straight up towards the head. `side` is the person's own.
 */
export function armAngleFromUp(landmarks: Landmark[], aspect: number, side: 'left' | 'right', options: ArmAngleOptions = {}): number {
  const left = side === 'left';
  const shoulder = at(landmarks, left ? POSE.leftShoulder : POSE.rightShoulder, aspect);
  const joint =
    options.joint === 'wrist' ? at(landmarks, left ? POSE.leftWrist : POSE.rightWrist, aspect) : at(landmarks, left ? POSE.leftElbow : POSE.rightElbow, aspect);
  const axis = options.against === 'picture' ? { x: 0, y: -1 } : torsoAxis(landmarks, aspect);
  const leftOnRight = options.leftOnRight ?? leftShoulderOnRight(landmarks);
  // Outward is towards image right for the shoulder that is on the right of the picture.
  const outward = left === leftOnRight ? 1 : -1;
  return signedAngle(axis, { x: joint.x - shoulder.x, y: joint.y - shoulder.y }) * outward;
}

const upperArmLength = (l: Landmark[], aspect: number, side: 'left' | 'right') =>
  side === 'left'
    ? length(at(l, POSE.leftShoulder, aspect), at(l, POSE.leftElbow, aspect))
    : length(at(l, POSE.rightShoulder, aspect), at(l, POSE.rightElbow, aspect));

const torsoLength = (l: Landmark[], aspect: number) =>
  length(mid(at(l, POSE.leftShoulder, aspect), at(l, POSE.rightShoulder, aspect)), mid(at(l, POSE.leftHip, aspect), at(l, POSE.rightHip, aspect)));

const z = (l: Landmark[], i: number) => l[i]?.z;
/** Shoulders' midpoint depth minus the hips' midpoint depth. Positive: the shoulders are further from the lens. Null without depth. */
function shouldersBehindHips(points: Landmark[] | null): number | null {
  if (!points) return null;
  const values = [z(points, POSE.leftShoulder), z(points, POSE.rightShoulder), z(points, POSE.leftHip), z(points, POSE.rightHip)];
  if (values.some((v) => v === undefined || Number.isNaN(v))) return null;
  const [ls, rs, lh, rh] = values as number[];
  return (ls + rs) / 2 - (lh + rh) / 2;
}
/** The nose's depth minus the shoulders' midpoint depth. Positive: the nose is further from the lens. */
function noseBehindShoulders(points: Landmark[] | null): number | null {
  if (!points) return null;
  const values = [z(points, POSE.nose), z(points, POSE.leftShoulder), z(points, POSE.rightShoulder)];
  if (values.some((v) => v === undefined || Number.isNaN(v))) return null;
  const [n, ls, rs] = values as number[];
  return n - (ls + rs) / 2;
}

export const Y_NEEDS = [POSE.leftShoulder, POSE.rightShoulder, POSE.leftElbow, POSE.rightElbow, POSE.leftHip, POSE.rightHip] as const;
const WRISTS = [POSE.leftWrist, POSE.rightWrist] as const;

type Reading = {
  t: number;
  /** Against the torso's axis. */
  fromUpLeft: number;
  fromUpRight: number;
  /** Against the picture's vertical, reported only. */
  pictureUpLeft: number;
  pictureUpRight: number;
  raiseLeft: number;
  raiseRight: number;
  upperLeft: number;
  upperRight: number;
  wholeLeft: number | null;
  wholeRight: number | null;
  elbowLeft: number | null;
  elbowRight: number | null;
  lean: number;
  tilt: number;
  /** In units of the picture's height, not shoulder widths: shoulder points move as the arms go up. */
  torso: number;
  depthWorld: number | null;
  /** In shoulder widths of the starting position. */
  depthImage: number | null;
  noseWorld: number | null;
  noseImage: number | null;
  /** The nose's height above the shoulders' midpoint, in shoulder widths of the starting position. */
  noseAbove: number | null;
};

type Baseline = { width: number; leftOnRight: boolean; upperLeft: number; upperRight: number; lean: number; torso: number; depthWorld: number | null; depthImage: number | null; noseWorld: number | null; noseImage: number | null; noseAbove: number | null };

const meanOf = (values: number[]) => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);
/** The mean of the values that were read; null when none was. */
const meanOfSeen = (values: (number | null)[]) => meanOf(values.filter((v): v is number => v !== null));
/** Under this share of the starting shoulder width, a torso or shoulder line is too short to give a direction. */
const MIN_LINE_SHARE = 0.1;

export const yRaiseDetector: Detector = {
  provides: (measure) => (Y_JUDGED_MEASURES as readonly string[]).includes(measure),

  create(_exercise, settings) {
    let start: { t: number; landmarks: Landmark[]; world: Landmark[] | null; aspect: number; noseSeen: boolean }[] = [];
    let baseline: Baseline | null = null;
    let readings: Reading[] = [];

    const read = (l: Landmark[], world: Landmark[] | null, aspect: number, width: number, seen: { wrists: boolean; nose: boolean }, leftOnRight: boolean, t: number): Reading => {
      const imageDepth = shouldersBehindHips(l);
      const imageNose = noseBehindShoulders(l);
      const shoulders = mid(at(l, POSE.leftShoulder, aspect), at(l, POSE.rightShoulder, aspect));
      const nose = at(l, POSE.nose, aspect);
      return {
        t,
        fromUpLeft: armAngleFromUp(l, aspect, 'left', { leftOnRight }),
        fromUpRight: armAngleFromUp(l, aspect, 'right', { leftOnRight }),
        pictureUpLeft: armAngleFromUp(l, aspect, 'left', { leftOnRight, against: 'picture' }),
        pictureUpRight: armAngleFromUp(l, aspect, 'right', { leftOnRight, against: 'picture' }),
        raiseLeft: armShape(l, aspect, 'left').upperArmDeg,
        raiseRight: armShape(l, aspect, 'right').upperArmDeg,
        upperLeft: upperArmLength(l, aspect, 'left'),
        upperRight: upperArmLength(l, aspect, 'right'),
        wholeLeft: seen.wrists ? armAngleFromUp(l, aspect, 'left', { leftOnRight, joint: 'wrist' }) : null,
        wholeRight: seen.wrists ? armAngleFromUp(l, aspect, 'right', { leftOnRight, joint: 'wrist' }) : null,
        elbowLeft: seen.wrists ? armShape(l, aspect, 'left').elbowBendDeg : null,
        elbowRight: seen.wrists ? armShape(l, aspect, 'right').elbowBendDeg : null,
        lean: torsoLeanSigned(l, aspect),
        tilt: shoulderTiltSigned(l, aspect),
        torso: torsoLength(l, aspect),
        depthWorld: shouldersBehindHips(world),
        // Image z is on the same scale as x, so it is multiplied by the aspect like x is.
        depthImage: imageDepth === null || width === 0 ? null : (imageDepth * aspect) / width,
        // The nose readings only on frames where the nose is seen (D-328).
        noseWorld: seen.nose ? noseBehindShoulders(world) : null,
        noseImage: !seen.nose || imageNose === null || width === 0 ? null : (imageNose * aspect) / width,
        noseAbove: !seen.nose || width === 0 ? null : (shoulders.y - nose.y) / width,
      };
    };

    return {
      required: Y_NEEDS,
      startFrame(sample) {
        start.push({ t: sample.t, landmarks: sample.landmarks, world: sample.world, aspect: sample.aspect, noseSeen: sample.visible([POSE.nose]) });
      },
      startReset() {
        start = [];
        baseline = null;
      },
      startConfirmed() {
        if (start.length === 0) return;
        const width = meanOf(start.map((s) => shoulderWidth(s.landmarks, s.aspect))) ?? 0;
        // Which side of the picture the person's left shoulder is on, once, from the whole hold.
        const leftOnRight = (meanOf(start.map((s) => s.landmarks[POSE.leftShoulder].x - s.landmarks[POSE.rightShoulder].x)) ?? 0) >= 0;
        const rs = start.map((s) => read(s.landmarks, s.world, s.aspect, width, { wrists: false, nose: s.noseSeen }, leftOnRight, s.t));
        baseline = {
          width,
          leftOnRight,
          upperLeft: meanOf(rs.map((r) => r.upperLeft)) ?? 0,
          upperRight: meanOf(rs.map((r) => r.upperRight)) ?? 0,
          lean: meanOf(rs.map((r) => r.lean)) ?? 0,
          torso: meanOf(rs.map((r) => r.torso)) ?? 0,
          depthWorld: meanOfSeen(rs.map((r) => r.depthWorld)),
          depthImage: meanOfSeen(rs.map((r) => r.depthImage)),
          noseWorld: meanOfSeen(rs.map((r) => r.noseWorld)),
          noseImage: meanOfSeen(rs.map((r) => r.noseImage)),
          noseAbove: meanOfSeen(rs.map((r) => r.noseAbove)),
        };
        start = [];
      },
      repBegin() {
        readings = [];
      },
      frame(sample, inRep) {
        if (!inRep || !sample.visible(Y_NEEDS)) return;
        const l = sample.landmarks;
        const width = baseline?.width ?? shoulderWidth(l, sample.aspect);
        // A torso or shoulder line too short to give a direction: this frame is not read.
        const axis = torsoAxis(l, sample.aspect);
        if (width === 0 || Math.hypot(axis.x, axis.y) < MIN_LINE_SHARE * width || shoulderWidth(l, sample.aspect) < MIN_LINE_SHARE * width) return;
        const seen = { wrists: sample.visible(WRISTS), nose: sample.visible([POSE.nose]) };
        readings.push(read(l, sample.world, sample.aspect, width, seen, baseline?.leftOnRight ?? leftShoulderOnRight(l), sample.t));
      },
      repEnd(rep) {
        const out: Record<string, number> = {};
        if (readings.length === 0) return out;
        const all = readings;
        const peakAbs = (pick: (r: Reading) => number) => all.reduce((best, r) => (Math.abs(pick(r)) > Math.abs(pick(best)) ? r : best), all[0]);

        // Over the whole rep.
        out.yArmRaiseDegPeakLeft = Math.max(...all.map((r) => r.raiseLeft));
        out.yArmRaiseDegPeakRight = Math.max(...all.map((r) => r.raiseRight));
        const leaning = peakAbs((r) => r.lean);
        out.torsoLeanDegSigned = leaning.lean;
        const tilted = peakAbs((r) => r.tilt);
        out.shoulderTiltDegSigned = tilted.tilt;
        out.shoulderTiltDegPeak = Math.abs(tilted.tilt);
        if (baseline) {
          out.torsoLeanDegStart = baseline.lean;
          out.torsoLeanDegChangePeak = Math.max(...all.map((r) => Math.abs(r.lean - (baseline as Baseline).lean)));
          if (baseline.torso > 0) out.archTorsoLengthShareMin = Math.min(...all.map((r) => r.torso)) / baseline.torso;
        }

        // At the top of the rep.
        const band = topBand(rep, settings.topBandFraction);
        const top = band ? all.filter((r) => r.t >= band.first && r.t <= band.last) : [];
        if (top.length === 0) return out;
        const m = (pick: (r: Reading) => number | null) => median(top.map(pick).filter((v): v is number => v !== null));

        const left = m((r) => r.fromUpLeft) as number;
        const right = m((r) => r.fromUpRight) as number;
        out.yArmFromUpDegLeft = left;
        out.yArmFromUpDegRight = right;
        out.yArmFromPictureUpDegLeft = m((r) => r.pictureUpLeft) as number;
        out.yArmFromPictureUpDegRight = m((r) => r.pictureUpRight) as number;
        out.yArmFromUpDeg = (left + right) / 2;
        out.yArmFromUpDegDiff = left - right;
        out.yArmFromUpDegWidest = Math.max(left, right);
        out.yArmFromUpDegNarrowest = Math.min(left, right);
        const every = top.flatMap((r) => [r.fromUpLeft, r.fromUpRight]);
        out.yArmFromUpDegMax = Math.max(...every);
        out.yArmFromUpDegMin = Math.min(...every);

        for (const [name, pick] of [
          ['yWholeArmFromUpDegLeft', (r: Reading) => r.wholeLeft],
          ['yWholeArmFromUpDegRight', (r: Reading) => r.wholeRight],
          ['yElbowBendDegLeft', (r: Reading) => r.elbowLeft],
          ['yElbowBendDegRight', (r: Reading) => r.elbowRight],
        ] as const) {
          const value = m(pick);
          if (value !== null) out[name] = value;
        }
        const elbows = top.flatMap((r) => [r.elbowLeft, r.elbowRight]).filter((v): v is number => v !== null);
        if (elbows.length > 0) out.yElbowBendDegMin = Math.min(...elbows);

        if (!baseline) return out;
        const b = baseline;
        if (b.upperLeft > 0) out.yUpperArmLengthShareLeft = (m((r) => r.upperLeft) as number) / b.upperLeft;
        if (b.upperRight > 0) out.yUpperArmLengthShareRight = (m((r) => r.upperRight) as number) / b.upperRight;
        if (b.torso > 0) out.archTorsoLengthShare = (m((r) => r.torso) as number) / b.torso;
        const change = (name: string, pick: (r: Reading) => number | null, from: number | null) => {
          const value = m(pick);
          if (value !== null && from !== null) out[name] = value - from;
        };
        change('archShoulderDepthWorldChange', (r) => r.depthWorld, b.depthWorld);
        change('archShoulderDepthImageChange', (r) => r.depthImage, b.depthImage);
        change('archNoseDepthWorldChange', (r) => r.noseWorld, b.noseWorld);
        change('archNoseDepthImageChange', (r) => r.noseImage, b.noseImage);
        change('archNoseAboveShouldersChange', (r) => r.noseAbove, b.noseAbove);
        return out;
      },
    };
  },
};
