// A stick figure sitting facing the camera, moved by a few numbers (moved out of testing/, D-327).
// The tests and the harness's "replay" button feed these through the same pipeline as the camera.
// The proportions are rough adult ones; nothing here was measured on a person.
import { POSE, POSE_POINT_COUNT, type Frame, type Landmark } from '../types';

export type PoseParams = {
  /** Both arms, degrees away from hanging. 90 is level with the shoulders. */
  armDeg: number;
  /** Shoulders lifted, as a share of the distance from shoulder to ear. 0 is relaxed. */
  shrug: number;
  /** Elbow bend in degrees. 0 is a straight arm; the forearm then continues the upper arm. */
  elbowBendDeg: number;
  /** Head tilt in degrees, turning the line between the ears. */
  headTiltDeg: number;
  /**
   * Head tilt as the face model reads it, in degrees: positive is towards the person's own right
   * (D-044). It becomes the frame's `head.tilt`, and turns the ears the same way.
   */
  faceTiltDeg: number;
  /** The person's left shoulder alone lifted, in shoulder widths. Negative lowers it. */
  liftLeft: number;
  /** The person's right shoulder alone lifted, in shoulder widths. */
  liftRight: number;
  /**
   * Hands held up in front at chest height, this many shoulder widths apart (the band pull-apart).
   * 0 means the arms hang or lift to the side by `armDeg` instead.
   */
  handSpread: number;
  /**
   * With the hands up in front: how far the wrists are behind the line of the shoulders, in
   * shoulder widths of depth. Negative is in front of it. The elbows are half as far.
   */
  handBack: number;
  /** With the hands up in front: how far the wrists are below the line of the shoulders, in shoulder widths. Negative is above it. */
  handDrop: number;
  /** With the hands up in front: how far the elbows hang below the straight line from shoulder to wrist, in shoulder widths. */
  elbowSag: number;
  /** The whole figure moved sideways, in shoulder widths. A second person is a figure with another shift. */
  shiftX: number;
  /** The head lowered towards the shoulders, in shoulder widths. Negative lifts it. */
  headDrop: number;
  /** Visibility of every point. */
  visibility: number;
  /** Visibility of the wrists, when different (hands out of the picture). */
  wristVisibility: number;
};

export const REST: PoseParams = {
  armDeg: 8,
  shrug: 0,
  elbowBendDeg: 0,
  headTiltDeg: 0,
  faceTiltDeg: 0,
  liftLeft: 0,
  liftRight: 0,
  handSpread: 0,
  handBack: 0,
  handDrop: 0.1,
  elbowSag: 0.05,
  shiftX: 0,
  headDrop: 0,
  visibility: 0.98,
  wristVisibility: 0.98,
};

export const SYNTHETIC_ASPECT = 16 / 9;

// In units of the image height.
const SHOULDER_WIDTH = 0.22;
const SHOULDER_Y = 0.5;
const EAR_GAP = 0.42 * SHOULDER_WIDTH; // shoulder up to ear
const EAR_HALF_WIDTH = 0.2 * SHOULDER_WIDTH;
const UPPER_ARM = 0.75 * SHOULDER_WIDTH;
const FOREARM = 0.65 * SHOULDER_WIDTH;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** The 33 points of the pose model for one posture. */
export function seatedPose(overrides: Partial<PoseParams> = {}, aspect = SYNTHETIC_ASPECT): Landmark[] {
  const p = { ...REST, ...overrides };
  const centre = aspect / 2 + p.shiftX * SHOULDER_WIDTH;
  const point = (x: number, y: number, visibility = p.visibility): Landmark => ({ x: x / aspect, y, z: 0, visibility });

  const headY = SHOULDER_Y - EAR_GAP + p.headDrop * SHOULDER_WIDTH;
  const landmarks: Landmark[] = Array.from({ length: POSE_POINT_COUNT }, () => point(centre, headY));

  // side: +1 is the person's left, which is on the right of an unmirrored image.
  for (const side of [1, -1] as const) {
    const left = side === 1;
    const shoulderX = centre + (side * SHOULDER_WIDTH) / 2;
    const shoulderY = SHOULDER_Y - p.shrug * EAR_GAP - (left ? p.liftLeft : p.liftRight) * SHOULDER_WIDTH;
    let elbowX = shoulderX + side * UPPER_ARM * Math.sin(rad(p.armDeg));
    let elbowY = shoulderY + UPPER_ARM * Math.cos(rad(p.armDeg));
    const forearmDeg = p.armDeg + p.elbowBendDeg;
    let wristX = elbowX + side * FOREARM * Math.sin(rad(forearmDeg));
    let wristY = elbowY + FOREARM * Math.cos(rad(forearmDeg));
    if (p.handSpread > 0) {
      // Arms reaching towards the camera: seen from the front, the wrist is a little under the
      // shoulder line and the elbow lies between shoulder and wrist.
      wristX = centre + (side * p.handSpread * SHOULDER_WIDTH) / 2;
      wristY = shoulderY + p.handDrop * SHOULDER_WIDTH;
      elbowX = (shoulderX + wristX) / 2;
      elbowY = (shoulderY + wristY) / 2 + p.elbowSag * SHOULDER_WIDTH;
    }
    // The ears turn about the middle of the head.
    // A tilt to the person's right brings the right ear down, which is the ear line turning the other way.
    const earDeg = p.headTiltDeg - p.faceTiltDeg;
    const earX = centre + side * EAR_HALF_WIDTH * Math.cos(rad(earDeg));
    const earY = headY + side * EAR_HALF_WIDTH * Math.sin(rad(earDeg));

    landmarks[left ? POSE.leftShoulder : POSE.rightShoulder] = point(shoulderX, shoulderY);
    // Depth is stored on the same scale as x, as the pose model does.
    const depth = p.handSpread > 0 ? (p.handBack * SHOULDER_WIDTH) / aspect : 0;
    landmarks[left ? POSE.leftElbow : POSE.rightElbow] = { ...point(elbowX, elbowY), z: depth / 2 };
    landmarks[left ? POSE.leftWrist : POSE.rightWrist] = { ...point(wristX, wristY, p.wristVisibility), z: depth };
    landmarks[left ? POSE.leftEar : POSE.rightEar] = point(earX, earY);
    landmarks[left ? POSE.leftHip : POSE.rightHip] = point(centre + side * 0.3 * SHOULDER_WIDTH, SHOULDER_Y + 1.3 * SHOULDER_WIDTH);
  }
  landmarks[POSE.nose] = point(centre, headY + 0.02);
  return landmarks;
}

/** The same figure as the pose model's world landmarks would give it: metres, a 0.38 m shoulder width. */
export function toWorld(landmarks: Landmark[], aspect = SYNTHETIC_ASPECT): Landmark[] {
  const metres = 0.38 / SHOULDER_WIDTH;
  return landmarks.map((point) => ({ x: point.x * aspect * metres, y: point.y * metres, z: (point.z ?? 0) * aspect * metres, visibility: point.visibility }));
}

export type Segment = { ms: number; to: Partial<PoseParams> };

/**
 * A movement as frames. The figure starts at `from` and moves through each segment in turn,
 * easing in and out, at `fps` frames a second. `to: {}` holds the posture.
 */
export function movement(segments: Segment[], options: { fps?: number; from?: Partial<PoseParams>; startT?: number } = {}): Frame[] {
  const fps = options.fps ?? 30;
  const step = 1000 / fps;
  const frames: Frame[] = [];
  let current: PoseParams = { ...REST, ...options.from };
  let segmentStart = options.startT ?? 0;
  let t = segmentStart;

  for (const segment of segments) {
    const target: PoseParams = { ...current, ...segment.to };
    const segmentEnd = segmentStart + segment.ms;
    for (; t < segmentEnd; t += step) {
      const linear = (t - segmentStart) / segment.ms;
      const eased = linear * linear * (3 - 2 * linear);
      const pose = { ...target };
      for (const key of ['armDeg', 'shrug', 'elbowBendDeg', 'headTiltDeg', 'faceTiltDeg', 'liftLeft', 'liftRight', 'shiftX', 'headDrop', 'handSpread', 'handBack', 'handDrop', 'elbowSag'] as const) {
        pose[key] = current[key] + (target[key] - current[key]) * eased;
      }
      // Hands go up in front, or come down, at the start of the segment: there is no half-way figure.
      if (current.handSpread === 0 || target.handSpread === 0) pose.handSpread = target.handSpread;
      const landmarks = seatedPose(pose);
      frames.push({ t: Math.round(t * 1000) / 1000, landmarks, world: toWorld(landmarks), head: { tilt: pose.faceTiltDeg, turn: 0, nod: 0 }, aspect: SYNTHETIC_ASPECT });
    }
    current = target;
    segmentStart = segmentEnd;
  }
  return frames;
}

export type RaiseOptions = {
  peakDeg?: number;
  upMs?: number;
  holdMs?: number;
  downMs?: number;
  restMs?: number;
  /** Shoulders lifted at the top of the raise. */
  shrug?: number;
  /** Visibility of every point during the raise. */
  visibility?: number;
};

/** The segments of one arm raise to the side and back, then a short rest. */
export function raise(options: RaiseOptions = {}): Segment[] {
  const { peakDeg = 85, upMs = 1000, holdMs = 400, downMs = 1500, restMs = 700, shrug = 0, visibility = REST.visibility } = options;
  return [
    { ms: upMs, to: { armDeg: peakDeg, shrug, visibility, wristVisibility: visibility } },
    { ms: holdMs, to: {} },
    { ms: downMs, to: { armDeg: REST.armDeg, shrug: 0 } },
    { ms: restMs, to: { visibility: REST.visibility, wristVisibility: REST.visibility } },
  ];
}

export type PullOptions = { peak?: number; outMs?: number; holdMs?: number; backMs?: number; restMs?: number; shrug?: number; back?: number };

/**
 * The segments of one band pull-apart: hands from shoulder width out to `peak` shoulder widths and
 * back, then a short rest. The default peak is what a full stretch read on a person (4.1 to 4.3),
 * and the default hold makes the rep about 2 s between the rep levels, as her unhurried reps
 * read (1.9 to 2.4 s, D-320).
 */
export function pull(options: PullOptions = {}): Segment[] {
  const { peak = 4.2, outMs = 1000, holdMs = 1300, backMs = 1000, restMs = 700, shrug = 0, back = 0 } = options;
  return [
    { ms: outMs, to: { handSpread: peak, shrug, handBack: back } },
    { ms: holdMs, to: {} },
    { ms: backMs, to: { handSpread: 1, shrug: 0, handBack: -1.2 } },
    { ms: restMs, to: {} },
  ];
}

export type TiltOptions = {
  /** The tilt at its furthest, as the face model reads it: positive is towards the person's own right. Default 35. */
  toDeg?: number;
  overMs?: number;
  holdMs?: number;
  backMs?: number;
  restMs?: number;
  /** A shoulder lifted while tilted, in shoulder widths: the one on the side of the tilt, or the other one. */
  lift?: { side: 'same' | 'opposite'; by: number };
};

/** The segments of one side tilt: ear towards shoulder, held, back upright, then a short rest. */
export function tilt(options: TiltOptions = {}): Segment[] {
  const { toDeg = 35, overMs = 1000, holdMs = 5000, backMs = 1000, restMs = 1500, lift } = options;
  // Positive is the person's right, so the same side as a positive tilt is the right shoulder.
  const liftsRight = lift !== undefined && (lift.side === 'same') === toDeg >= 0;
  const lifted: Partial<PoseParams> = lift ? (liftsRight ? { liftRight: lift.by } : { liftLeft: lift.by }) : {};
  return [
    { ms: overMs, to: { faceTiltDeg: toDeg, ...lifted } },
    { ms: holdMs, to: {} },
    { ms: backMs, to: { faceTiltDeg: 0, liftLeft: 0, liftRight: 0 } },
    { ms: restMs, to: {} },
  ];
}

/** The pull-apart's starting posture: hands up in front, shoulder-width apart. */
export const HANDS_FRONT: Partial<PoseParams> = { handSpread: 1, handBack: -1.2 };

/** Sitting still in the starting position. */
export const startHold = (ms = 1500): Segment => ({ ms, to: {} });

/** Frames with nobody in the picture. */
export function nobody(ms: number, options: { fps?: number; startT?: number } = {}): Frame[] {
  const step = 1000 / (options.fps ?? 30);
  const frames: Frame[] = [];
  for (let t = options.startT ?? 0; t < (options.startT ?? 0) + ms; t += step) {
    frames.push({ t, landmarks: null, aspect: SYNTHETIC_ASPECT });
  }
  return frames;
}
