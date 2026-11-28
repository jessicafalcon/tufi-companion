// Measures of one frame, by name. An exercise file names the measure that is its starting
// position and the one that rises and falls once per rep. All are pure functions of the points.
//
// Distances are in shoulder widths and angles in degrees, both computed in true proportions
// (x is multiplied by the image's aspect ratio), so they do not depend on how far the person sits.
import { SETTINGS } from './settings';
import type { Exercise } from '@/contract';
import { POSE, type HeadAngles, type Landmark } from './types';

type Point = { x: number; y: number };

const at = (landmarks: Landmark[], index: number, aspect: number): Point => ({
  x: landmarks[index].x * aspect,
  y: landmarks[index].y,
});

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Angle in degrees between the line from `from` to `to` and straight down. 0 hangs down, 90 is level, above 90 is higher than `from`. */
function angleFromDown(from: Point, to: Point): number {
  const length = distance(from, to);
  if (length === 0) return 0;
  return (Math.acos(Math.min(1, Math.max(-1, (to.y - from.y) / length))) * 180) / Math.PI;
}

export function shoulderWidth(landmarks: Landmark[], aspect: number): number {
  return distance(at(landmarks, POSE.leftShoulder, aspect), at(landmarks, POSE.rightShoulder, aspect));
}

export type FrameMeasure = {
  /** The points that must be seen for this measure to mean anything. */
  needs: readonly number[];
  /**
   * True for a measure read from the face model's head angles and not from the pose points. A
   * frame without them is not usable for it, and the camera runs the face model for an exercise
   * that names it.
   */
  needsHead?: boolean;
  compute(landmarks: Landmark[], aspect: number, head?: HeadAngles | null): number;
  /**
   * True for a measure that reads larger the nearer the person sits to the lens, because part of
   * the body is held out towards the camera. A start refused as over its maximum then most
   * likely means "too near", and only then.
   */
  widensWhenNear?: boolean;
  /** For a measure that reads 0 when a condition is not met: which condition, in words. Null when all are met. */
  explain?(landmarks: Landmark[], aspect: number): string | null;
};

/** How far the lower of the two wrists is below the line of the shoulders, in shoulder widths. Negative: above it. */
export function wristDrop(landmarks: Landmark[], aspect: number): number {
  const width = shoulderWidth(landmarks, aspect);
  if (width === 0) return 0;
  const shoulderY = (landmarks[POSE.leftShoulder].y + landmarks[POSE.rightShoulder].y) / 2;
  return (Math.max(landmarks[POSE.leftWrist].y, landmarks[POSE.rightWrist].y) - shoulderY) / width;
}

const mean2 = (a: number, b: number) => (a + b) / 2;
const WRISTS = [POSE.leftWrist, POSE.rightWrist] as const;

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const SHOULDERS_HIPS = [POSE.leftShoulder, POSE.rightShoulder, POSE.leftHip, POSE.rightHip] as const;

/**
 * The torso's lean to one side, in degrees: the angle between straight up and the line from the
 * hips' midpoint to the shoulders' midpoint. 0 is upright. Positive is the shoulders towards the
 * person's own left (image right in an unmirrored frame); not checked at a camera (D-325).
 */
export function torsoLeanSigned(landmarks: Landmark[], aspect: number): number {
  const hips = midpoint(at(landmarks, POSE.leftHip, aspect), at(landmarks, POSE.rightHip, aspect));
  const shoulders = midpoint(at(landmarks, POSE.leftShoulder, aspect), at(landmarks, POSE.rightShoulder, aspect));
  if (hips.x === shoulders.x && hips.y === shoulders.y) return 0;
  return (Math.atan2(shoulders.x - hips.x, hips.y - shoulders.y) * 180) / Math.PI;
}

/** The line through the shoulders against level, in degrees. Positive is the person's left shoulder higher. */
export function shoulderTiltSigned(landmarks: Landmark[], aspect: number): number {
  const left = at(landmarks, POSE.leftShoulder, aspect);
  const right = at(landmarks, POSE.rightShoulder, aspect);
  const dx = Math.abs(left.x - right.x);
  return (Math.atan2(right.y - left.y, dx) * 180) / Math.PI;
}

export const FRAME_MEASURES: Record<string, FrameMeasure> = {
  /** How far the upper arms are lifted away from hanging, mean of both sides. Uses the elbows, which stay in the picture when the hands do not. */
  armRaiseDeg: {
    needs: [POSE.leftShoulder, POSE.rightShoulder, POSE.leftElbow, POSE.rightElbow],
    compute: (l, aspect) =>
      mean2(
        angleFromDown(at(l, POSE.leftShoulder, aspect), at(l, POSE.leftElbow, aspect)),
        angleFromDown(at(l, POSE.rightShoulder, aspect), at(l, POSE.rightElbow, aspect)),
      ),
  },

  /** Wrist height against the shoulder, as an angle: 90 is the wrist level with the shoulder, more is above it. The higher of the two sides. */
  wristRaiseDeg: {
    needs: [POSE.leftShoulder, POSE.rightShoulder, POSE.leftWrist, POSE.rightWrist],
    compute: (l, aspect) =>
      Math.max(
        angleFromDown(at(l, POSE.leftShoulder, aspect), at(l, POSE.leftWrist, aspect)),
        angleFromDown(at(l, POSE.rightShoulder, aspect), at(l, POSE.rightWrist, aspect)),
      ),
  },

  /** Distance between the wrists, in shoulder widths. */
  wristSpread: {
    needs: [POSE.leftShoulder, POSE.rightShoulder, POSE.leftWrist, POSE.rightWrist],
    compute: (l, aspect) => {
      const width = shoulderWidth(l, aspect);
      return width === 0 ? 0 : distance(at(l, POSE.leftWrist, aspect), at(l, POSE.rightWrist, aspect)) / width;
    },
  },

  /**
   * Distance between the wrists, in shoulder widths, while both hands are held up in front:
   * both wrists seen, and neither lower than `chestHeightDrop` below the shoulders. 0 otherwise.
   * So hands resting in the lap or hanging by the sides read 0, whatever their distance, and
   * only hands brought up and together can be a starting position. It needs only the shoulders
   * to be seen: hands out of the picture are hands that are not up.
   */
  chestWristSpread: {
    needs: [POSE.leftShoulder, POSE.rightShoulder],
    // The hands are held out towards the lens, so they look further apart the nearer the person sits (D-313).
    widensWhenNear: true,
    compute: (l, aspect) => {
      const width = shoulderWidth(l, aspect);
      if (width === 0 || !allVisible(l, WRISTS, SETTINGS.minVisibility)) return 0;
      if (wristDrop(l, aspect) > SETTINGS.chestHeightDrop) return 0;
      return distance(at(l, POSE.leftWrist, aspect), at(l, POSE.rightWrist, aspect)) / width;
    },
    explain: (l, aspect) => {
      const unseen = WRISTS.filter((i) => (l[i]?.visibility ?? 1) < SETTINGS.minVisibility);
      if (unseen.length > 0) return `${unseen.length === 2 ? 'both wrists are' : unseen[0] === POSE.leftWrist ? 'the left wrist is' : 'the right wrist is'} not seen`;
      const drop = wristDrop(l, aspect);
      if (drop > SETTINGS.chestHeightDrop) return `hands too low: ${drop.toFixed(2)} shoulder widths below the shoulders, the limit is ${SETTINGS.chestHeightDrop}`;
      return null;
    },
  },

  /** How far the torso leans to either side, in degrees from upright (D-325). */
  torsoLeanDeg: {
    needs: SHOULDERS_HIPS,
    compute: (l, aspect) => Math.abs(torsoLeanSigned(l, aspect)),
  },

  /** How far the line through the shoulders is from level, either way, in degrees (D-325). */
  shoulderTiltDeg: {
    needs: [POSE.leftShoulder, POSE.rightShoulder],
    compute: (l, aspect) => Math.abs(shoulderTiltSigned(l, aspect)),
  },

  /** Head tilt read from the line between the ears, in degrees. 0 is level. The sign is the side; which side is positive has not been checked at a camera. */
  earLineTiltDeg: {
    needs: [POSE.leftEar, POSE.rightEar],
    compute: (l, aspect) => {
      const left = at(l, POSE.leftEar, aspect);
      const right = at(l, POSE.rightEar, aspect);
      return (Math.atan2(left.y - right.y, left.x - right.x) * 180) / Math.PI;
    },
  },

  /** Head tilt, ear towards shoulder, from the face model. 0 is upright, positive is towards the person's own right (D-044). */
  headTiltDeg: {
    needs: [],
    needsHead: true,
    compute: (_l, _aspect, head) => head?.tilt ?? 0,
  },

  /** The same tilt without its side: how far the head is from upright, to the left or to the right. */
  headTiltAbsDeg: {
    needs: [],
    needsHead: true,
    compute: (_l, _aspect, head) => Math.abs(head?.tilt ?? 0),
  },
};

/**
 * True when the exercise's starting position or rep signal is read from the head's angles: the
 * face model then runs beside the pose model. Otherwise the pose model runs alone.
 */
export function readsHead(exercise: Pick<Exercise, 'start' | 'repSignal'>): boolean {
  return [exercise.start.measure, exercise.repSignal.measure].some((name) => FRAME_MEASURES[name]?.needsHead === true);
}

export class UnknownMeasureError extends Error {
  constructor(
    public readonly measure: string,
    where: string,
  ) {
    super(`The exercise file names the measure "${measure}" as its ${where}, and the scorer has no such measure.`);
    this.name = 'UnknownMeasureError';
  }
}

export function frameMeasure(name: string, where: string): FrameMeasure {
  const measure = FRAME_MEASURES[name];
  if (!measure) throw new UnknownMeasureError(name, where);
  return measure;
}

export function allVisible(landmarks: Landmark[], indices: readonly number[], minVisibility: number): boolean {
  return indices.every((i) => landmarks[i] !== undefined && (landmarks[i].visibility ?? 1) >= minVisibility);
}

/**
 * Head angles in degrees from the Face Landmarker's transformation matrix (4x4, column by column).
 * `tilt` is ear towards shoulder, `turn` is looking left or right, `nod` is chin up or down.
 * The matrix is taken as tilt, then turn, then nod. A positive tilt is towards the person's own
 * right: Jessica's spike read 38.4 for a full tilt to her right and -37.1 to her left (D-044).
 * The direction of turn and nod has not been checked at a camera.
 */
export function headAnglesFromMatrix(data: readonly number[]): HeadAngles {
  const deg = (rad: number) => (rad * 180) / Math.PI;
  const r00 = data[0];
  const r10 = data[1];
  const r20 = data[2];
  const r21 = data[6];
  const r22 = data[10];
  return {
    tilt: deg(Math.atan2(r10, r00)),
    // atan2 against the length of the first column, so a scale in the matrix does not matter.
    turn: deg(Math.atan2(-r20, Math.hypot(r00, r10))),
    nod: deg(Math.atan2(r21, r22)),
  };
}
