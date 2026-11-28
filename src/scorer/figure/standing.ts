// A stick figure standing facing the camera, for the standing Y raise (D-325; moved out of testing/, D-327).
// Rough adult proportions; nothing here was measured on a person.
import { POSE, POSE_POINT_COUNT, type Frame, type Landmark } from '../types';
import { SYNTHETIC_ASPECT, toWorld } from './seated';

export type StandingParams = {
  /** Each upper arm's angle away from hanging, in the body's own frame: 0 hangs, 90 is level, 180 straight up. */
  armLeftDeg: number;
  armRightDeg: number;
  /** Elbow bend in degrees, 0 straight. */
  elbowBendDeg: number;
  /** The torso leaning to one side about the hips, in degrees. Positive towards the person's own left. */
  leanDeg: number;
  /** The torso leaning back, away from the camera, about the hips, in degrees. */
  backDeg: number;
  /** How much of the upper arm's length shows in the picture: 1 is out to the side, less is raised partly forward. */
  armShowing: number;
  /** Both shoulders lifted, as a share of the height from shoulder to ear. 0 is relaxed. */
  shrug: number;
  visibility: number;
  hipVisibility: number;
  wristVisibility: number;
};

export const STANDING_REST: StandingParams = {
  armLeftDeg: 8,
  armRightDeg: 8,
  elbowBendDeg: 0,
  leanDeg: 0,
  backDeg: 0,
  armShowing: 1,
  shrug: 0,
  visibility: 0.98,
  hipVisibility: 0.98,
  wristVisibility: 0.98,
};

// In units of the picture's height.
const SHOULDER_WIDTH = 0.16;
const HIPS_Y = 0.78;
const TORSO = 1.4 * SHOULDER_WIDTH;
const UPPER_ARM = 0.75 * SHOULDER_WIDTH;
const FOREARM = 0.65 * SHOULDER_WIDTH;
const NOSE_ABOVE = 0.5 * SHOULDER_WIDTH;
const EAR_HALF = 0.2 * SHOULDER_WIDTH;

const rad = (deg: number) => (deg * Math.PI) / 180;

export function standingPose(overrides: Partial<StandingParams> = {}, aspect = SYNTHETIC_ASPECT): Landmark[] {
  const p = { ...STANDING_REST, ...overrides };
  const centre = aspect / 2;
  const point = (x: number, y: number, z = 0, visibility = p.visibility): Landmark => ({ x: x / aspect, y, z: z / aspect, visibility });
  // The torso's up direction and the person's left, in the picture (x to the right, y down).
  const up = { x: Math.sin(rad(p.leanDeg)), y: -Math.cos(rad(p.leanDeg)) };
  const left = { x: Math.cos(rad(p.leanDeg)), y: Math.sin(rad(p.leanDeg)) };
  // Leaning back shortens the torso in the picture and takes the shoulders away from the lens.
  const seen = TORSO * Math.cos(rad(p.backDeg));
  const back = TORSO * Math.sin(rad(p.backDeg));
  const shoulders = { x: centre + up.x * seen, y: HIPS_Y + up.y * seen };

  const landmarks: Landmark[] = Array.from({ length: POSE_POINT_COUNT }, () => point(shoulders.x, shoulders.y, back));
  for (const side of [1, -1] as const) {
    const isLeft = side === 1;
    const sx = shoulders.x + (side * left.x * SHOULDER_WIDTH) / 2;
    const sy = shoulders.y + (side * left.y * SHOULDER_WIDTH) / 2 - p.shrug * (NOSE_ABOVE + 0.01);
    const arm = rad(isLeft ? p.armLeftDeg : p.armRightDeg);
    // From hanging (down the torso) towards outward (the person's own side).
    const dir = (angle: number) => ({ x: -up.x * Math.cos(angle) + side * left.x * Math.sin(angle), y: -up.y * Math.cos(angle) + side * left.y * Math.sin(angle) });
    const upper = dir(arm);
    const ex = sx + upper.x * UPPER_ARM * p.armShowing;
    const ey = sy + upper.y * UPPER_ARM * p.armShowing;
    const fore = dir(arm + rad(p.elbowBendDeg));
    const wx = ex + fore.x * FOREARM * p.armShowing;
    const wy = ey + fore.y * FOREARM * p.armShowing;
    landmarks[isLeft ? POSE.leftShoulder : POSE.rightShoulder] = point(sx, sy, back);
    landmarks[isLeft ? POSE.leftElbow : POSE.rightElbow] = point(ex, ey, back);
    landmarks[isLeft ? POSE.leftWrist : POSE.rightWrist] = point(wx, wy, back, p.wristVisibility);
    landmarks[isLeft ? POSE.leftHip : POSE.rightHip] = point(centre + side * 0.32 * SHOULDER_WIDTH, HIPS_Y, 0, p.hipVisibility);
  }
  const noseX = shoulders.x + up.x * NOSE_ABOVE * Math.cos(rad(p.backDeg));
  const noseY = shoulders.y + up.y * NOSE_ABOVE * Math.cos(rad(p.backDeg));
  const noseBack = back + NOSE_ABOVE * Math.sin(rad(p.backDeg));
  landmarks[POSE.nose] = point(noseX, noseY, noseBack);
  landmarks[POSE.leftEar] = point(noseX + left.x * EAR_HALF, noseY + left.y * EAR_HALF - 0.01, noseBack);
  landmarks[POSE.rightEar] = point(noseX - left.x * EAR_HALF, noseY - left.y * EAR_HALF - 0.01, noseBack);
  return landmarks;
}

export type StandingSegment = { ms: number; to: Partial<StandingParams> };

const EASED = ['armLeftDeg', 'armRightDeg', 'elbowBendDeg', 'leanDeg', 'backDeg', 'armShowing', 'shrug'] as const;

/** A movement as frames, eased in and out, at `fps` frames a second, as `movement` does for the seated figure. */
export function standingMovement(segments: StandingSegment[], options: { fps?: number; from?: Partial<StandingParams> } = {}): Frame[] {
  const step = 1000 / (options.fps ?? 30);
  const frames: Frame[] = [];
  let current: StandingParams = { ...STANDING_REST, ...options.from };
  let segmentStart = 0;
  let t = 0;
  for (const segment of segments) {
    const target: StandingParams = { ...current, ...segment.to };
    const segmentEnd = segmentStart + segment.ms;
    for (; t < segmentEnd; t += step) {
      const linear = (t - segmentStart) / segment.ms;
      const eased = linear * linear * (3 - 2 * linear);
      const pose = { ...target };
      for (const key of EASED) pose[key] = current[key] + (target[key] - current[key]) * eased;
      const landmarks = standingPose(pose);
      frames.push({ t: Math.round(t * 1000) / 1000, landmarks, world: toWorld(landmarks), head: null, aspect: SYNTHETIC_ASPECT });
    }
    current = target;
    segmentStart = segmentEnd;
  }
  return frames;
}

export type YOptions = {
  /** Both arms' angle from hanging at the top; `leftDeg`/`rightDeg` override one side. 155 is a Y, 25 degrees from straight up. */
  peakDeg?: number;
  leftDeg?: number;
  rightDeg?: number;
  leanDeg?: number;
  backDeg?: number;
  elbowBendDeg?: number;
  armShowing?: number;
  shrug?: number;
  /** How long the way down takes. Unhurried by default. */
  downMs?: number;
};

/** One Y raise: up, held, down, rest. */
export function yRaise(options: YOptions = {}): StandingSegment[] {
  const peak = options.peakDeg ?? 155;
  return [
    {
      ms: 1200,
      to: {
        armLeftDeg: options.leftDeg ?? peak,
        armRightDeg: options.rightDeg ?? peak,
        leanDeg: options.leanDeg ?? 0,
        backDeg: options.backDeg ?? 0,
        elbowBendDeg: options.elbowBendDeg ?? 0,
        armShowing: options.armShowing ?? 1,
        shrug: options.shrug ?? 0,
      },
    },
    { ms: 600, to: {} },
    { ms: options.downMs ?? 1800, to: { armLeftDeg: STANDING_REST.armLeftDeg, armRightDeg: STANDING_REST.armRightDeg, leanDeg: 0, backDeg: 0, elbowBendDeg: 0, armShowing: 1, shrug: 0 } },
    { ms: 800, to: {} },
  ];
}

export const standingHold = (ms = 1500): StandingSegment => ({ ms, to: {} });
