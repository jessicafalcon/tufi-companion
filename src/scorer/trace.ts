// The skeleton trace of a flagged rep (task 3.8, D-323): joint positions per frame, and nothing
// else. It is kept only while the member has opted in, and attached only to a rep with a fault.
//
// Numbers only. A point is two numbers made here from a landmark's x and y; nothing of the frame
// is carried over, so no picture, no video and no address of one can be in a trace.
//
// The points of every frame, always these eleven, in this order (the pose model's upper body;
// "left" is the person's own left, which is on the right of the camera's picture):
//
//    0 nose          3 leftShoulder    5 leftElbow    7 leftWrist    9 leftHip
//    1 leftEar       4 rightShoulder   6 rightElbow   8 rightWrist  10 rightHip
//    2 rightEar
//
// Each point is [x, y] in the camera's picture, not mirrored, in units of the picture's HEIGHT:
// y runs from 0 (top) to 1 (bottom), x from 0 (left) to the picture's width over its height
// (1.778 for a 16:9 camera). Both axes have the same scale, so a replay draws x and y with one
// factor and the figure keeps its proportions without knowing the camera's shape. A point the
// model did not see on a frame is [-1, -1]: draw no dot for it and no line to it.
//
// For the side tilt too, these are the pose points only: the line between the ears and the nose
// show the head tilting, and the shoulders show the lift. No face points are added.
import type { Trace } from '@/contract';
import { POSE, type Landmark } from './types';

/** The names of the points of a trace frame, in order. */
export const TRACE_POINTS = ['nose', 'leftEar', 'rightEar', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip'] as const;
export type TracePointName = (typeof TRACE_POINTS)[number];
export type TracePoint = [number, number];

const at = (name: TracePointName) => TRACE_POINTS.indexOf(name);

/** The lines of the stick figure: pairs of positions in a frame's `points`. */
export const TRACE_BONES: readonly (readonly [number, number])[] = [
  [at('leftEar'), at('nose')],
  [at('nose'), at('rightEar')],
  [at('leftShoulder'), at('rightShoulder')],
  [at('leftShoulder'), at('leftElbow')],
  [at('leftElbow'), at('leftWrist')],
  [at('rightShoulder'), at('rightElbow')],
  [at('rightElbow'), at('rightWrist')],
  [at('leftShoulder'), at('leftHip')],
  [at('rightShoulder'), at('rightHip')],
  [at('leftHip'), at('rightHip')],
];

/** False for a point the model did not see on that frame, written as [-1, -1]. */
export function tracePointSeen(point: readonly [number, number] | undefined): boolean {
  return point !== undefined && point[0] >= 0 && point[1] >= 0;
}

/** The lines to draw for one frame: each bone whose two ends were seen, as [from, to]. */
export function traceLines(points: readonly (readonly [number, number])[]): [TracePoint, TracePoint][] {
  return TRACE_BONES.filter(([a, b]) => tracePointSeen(points[a]) && tracePointSeen(points[b])).map(([a, b]) => [
    [points[a][0], points[a][1]],
    [points[b][0], points[b][1]],
  ]);
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** One frame's eleven points, from the pose model's landmarks. Whatever else a landmark carries is not read. */
export function tracePoints(landmarks: readonly Landmark[], aspect: number, minVisibility: number): TracePoint[] {
  const width = finite(aspect) && aspect > 0 ? aspect : 1;
  return TRACE_POINTS.map((name): TracePoint => {
    const p = landmarks[POSE[name]] as Landmark | undefined;
    if (!p || !finite(p.x) || !finite(p.y)) return [-1, -1];
    if (p.visibility !== undefined && !(finite(p.visibility) && p.visibility >= minVisibility)) return [-1, -1];
    // A seen point just outside the picture is put on its edge, so that only an unseen point is negative.
    return [round3(Math.min(Math.max(p.x, 0), 1) * width), round3(Math.min(Math.max(p.y, 0), 1))];
  });
}

export type TraceSettings = {
  /** A frame is kept only when it is at least this long after the last kept one. */
  traceMinFrameGapMs: number;
  /** Never more frames than this for one rep. */
  traceMaxFrames: number;
};

/**
 * Keeps the frames of one rep, in memory, bounded: at most one frame per `traceMinFrameGapMs`,
 * and when `traceMaxFrames` is passed every second frame is dropped and the gap doubled, so a
 * very long rep is still covered from its beginning to its end, more coarsely.
 */
export function createTraceRecorder(startT: number, settings: TraceSettings) {
  let frames: Trace['frames'] = [];
  let gap = settings.traceMinFrameGapMs;
  let lastKept = -Infinity;

  return {
    add(t: number, landmarks: readonly Landmark[], aspect: number, minVisibility: number) {
      // Half a millisecond of slack: at 30 frames a second every second frame is 66.67 ms on.
      if (!finite(t) || t < startT || t - lastKept < gap - 0.5) return;
      lastKept = t;
      frames.push({ t: Math.round(t - startT), points: tracePoints(landmarks, aspect, minVisibility) });
      if (frames.length > settings.traceMaxFrames) {
        frames = frames.filter((_, index) => index % 2 === 0);
        gap *= 2;
        lastKept = startT + frames[frames.length - 1].t;
      }
    },
    /** How many frames are held now. */
    count: () => frames.length,
    /** The trace, with the rate of the frames that were kept. Null when there is too little to replay. */
    finish(): Trace | null {
      if (frames.length < 2) return null;
      const spanMs = frames[frames.length - 1].t - frames[0].t;
      if (!(spanMs > 0)) return null;
      return { fps: round3(((frames.length - 1) * 1000) / spanMs), frames };
    },
  };
}

export type TraceRecorder = ReturnType<typeof createTraceRecorder>;
