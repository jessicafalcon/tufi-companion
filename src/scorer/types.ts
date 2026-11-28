// What the pure part of the scorer works on. Everything after the model takes these plain
// objects, so tests feed it synthetic frames and recorded clips with nobody at the camera.

/** One point from a model, in image coordinates normalised to 0..1 (x left to right, y top to bottom). */
export type Landmark = { x: number; y: number; z?: number; visibility?: number };

/**
 * The head's angles in degrees, from the face model's transformation matrix (see
 * headAnglesFromMatrix). `tilt` is ear towards shoulder, positive to the person's own right
 * (D-044); `turn` is looking left or right; `nod` is chin up or down.
 */
export type HeadAngles = { tilt: number; turn: number; nod: number };

export type Frame = {
  /** Milliseconds since the source started. Strictly increasing. */
  t: number;
  /** The pose model's 33 points, or null when no person was found. */
  landmarks: Landmark[] | null;
  /**
   * The same 33 points as the model's "world" landmarks: metres, with the hips' midpoint as the
   * origin and z as depth (smaller is nearer the camera). Only the depth measures read them.
   */
  world?: Landmark[] | null;
  /**
   * The head's angles from the face model, or null when no face was found. Left out by a source
   * that does not run the face model: an exercise that reads the head then has no usable frame.
   */
  head?: HeadAngles | null;
  /** Image width divided by height. Angles and distances are computed in true proportions. Defaults to 1. */
  aspect?: number;
};

/** Indices of the pose model's points that the scorer uses. "Left" is the person's own left. */
export const POSE = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
} as const;

export const POSE_POINT_COUNT = 33;
