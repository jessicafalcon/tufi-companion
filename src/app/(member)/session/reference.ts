// The reference animation of an exercise on the session screen (D-071), as pure functions: what each
// frame of the scorer's reference motion draws, which frame is shown at a given time in the loop,
// and the loop itself, driven by whatever animation clock it is given.
// The figure is the reviewer's (body.ts, D-219); over it, the camera panel's skeleton; and the dashed
// line of each of the exercise's checkpoints that the reviewer's guidance table knows. Nothing is
// tinted: the reference is done cleanly. The shapes of every frame are worked out once, so a frame
// of the animation only swaps which one is shown.
import type { FigurePart, FigurePoint, FigureSkeleton, FigureView } from "@/components";
import { TRACE_POINTS, tracePointSeen, type TracePointName } from "@/scorer";
import { bodyOf, lineAlongShoulders, lineAtShoulderHeight, shoulderWidthOf } from "../../reviewer/trace/body";
import { guidanceFor, type GuideLine } from "../../reviewer/trace/guidance";
import { frameIndexAt, frameTimesMs, frameWidth } from "../../reviewer/trace/replay";
import type { ReferenceMotion } from "./referenceSource";

/**
 * The camera panel's bones (`BONES` in src/scorer/camera/overlay.ts, which does not export them), by
 * the trace's point names: the ears, the shoulders, the upper arms, the forearms, the shoulders to
 * the hips, the hips. A test reads overlay.ts and checks this list against it.
 */
export const REFERENCE_BONES: readonly (readonly [TracePointName, TracePointName])[] = [
  ["leftEar", "rightEar"],
  ["leftShoulder", "rightShoulder"],
  ["leftShoulder", "leftElbow"],
  ["leftElbow", "leftWrist"],
  ["rightShoulder", "rightElbow"],
  ["rightElbow", "rightWrist"],
  ["leftShoulder", "leftHip"],
  ["rightShoulder", "rightHip"],
  ["leftHip", "rightHip"],
];

/** The overlay's dots: every point of a bone, once, in the order the bones name them. */
const REFERENCE_JOINTS: readonly TracePointName[] = [...new Set(REFERENCE_BONES.flat())];

type Line = [FigurePoint, FigurePoint];
export type ReferenceFrame = { parts: FigurePart[]; guides: Line[]; skeleton: FigureSkeleton };
export type ReferenceFigure = {
  width: number;
  view: FigureView;
  durationMs: number;
  times: number[];
  frames: ReferenceFrame[];
  /** The frame shown still when the member asks for reduced motion: the rep's top, where the guide lines matter. */
  stillIndex: number;
};

/**
 * The rep's top: the frame furthest from the first one, the points' distances added up. The first
 * frame when nothing moves.
 */
export function topIndexOf(frames: readonly { points: readonly (readonly [number, number])[] }[]): number {
  const first = frames[0]?.points ?? [];
  let best = 0;
  let furthest = 0;
  frames.forEach((frame, i) => {
    let d = 0;
    frame.points.forEach((p, k) => {
      const q = first[k];
      if (q && tracePointSeen([p[0], p[1]]) && tracePointSeen([q[0], q[1]])) d += Math.hypot(p[0] - q[0], p[1] - q[1]);
    });
    if (d > furthest) {
      furthest = d;
      best = i;
    }
  });
  return best;
}

/** Room around the points, as a share of the shoulder width: the head reaches above the ears, the bands and dots past their points. */
const VIEW_MARGIN_OF_SHOULDERS = 0.4;
/** The card's shape (16 by 9, D-072): the view is widened or heightened to it, around the body's middle. */
const VIEW_ASPECT = 16 / 9;

/**
 * The part of the frame the body uses over the whole loop, with a margin, as a 16 by 9 box: one box
 * for the loop, so the body fills the card and does not move in it from frame to frame (D-072).
 */
export function viewOf(frames: readonly { points: readonly (readonly [number, number])[] }[], s: number | null, width: number): FigureView {
  const seen = frames.flatMap((f) => f.points.filter((p) => tracePointSeen([p[0], p[1]])));
  if (seen.length === 0) return { x: 0, y: 0, width, height: 1 };
  const margin = VIEW_MARGIN_OF_SHOULDERS * (s ?? 0.25);
  const left = Math.min(...seen.map((p) => p[0])) - margin;
  const right = Math.max(...seen.map((p) => p[0])) + margin;
  const top = Math.min(...seen.map((p) => p[1])) - margin;
  const bottom = Math.max(...seen.map((p) => p[1])) + margin;
  const w = Math.max(right - left, (bottom - top) * VIEW_ASPECT);
  const h = w / VIEW_ASPECT;
  const round = (n: number) => Math.round(n * 10000) / 10000;
  return { x: round((left + right) / 2 - w / 2), y: round((top + bottom) / 2 - h / 2), width: round(w), height: round(h) };
}

const at = (name: TracePointName) => TRACE_POINTS.indexOf(name);

/** The skeleton of one frame: each bone whose two ends were seen, and each seen point of a bone. */
export function skeletonOf(points: readonly (readonly [number, number])[]): FigureSkeleton {
  const seen = (name: TracePointName) => tracePointSeen(points[at(name)] as [number, number] | undefined);
  const point = (name: TracePointName): FigurePoint => [points[at(name)][0], points[at(name)][1]];
  return {
    bones: REFERENCE_BONES.filter(([a, b]) => seen(a) && seen(b)).map(([a, b]): Line => [point(a), point(b)]),
    joints: REFERENCE_JOINTS.filter(seen).map(point),
  };
}

/** The kinds of guide line of the exercise's checkpoints, each once, in the checkpoints' order. */
export function guideLinesOf(checkpointIds: readonly string[]): GuideLine[] {
  return [...new Set(checkpointIds.flatMap((id) => guidanceFor(id)?.line ?? []))];
}

/** Every frame of the motion as it is drawn, or null when there is no motion or it has no frame. */
export function referenceFigure(motion: ReferenceMotion | null, checkpointIds: readonly string[]): ReferenceFigure | null {
  if (!motion || motion.frames.length === 0) return null;
  const width = frameWidth(motion);
  const s = shoulderWidthOf(motion);
  const first = motion.frames[0].points;
  const lines = guideLinesOf(checkpointIds);
  const times = frameTimesMs(motion);
  const frames = motion.frames.map(
    (frame): ReferenceFrame => ({
      parts: bodyOf(frame.points, s),
      guides: lines.map((line) => (line === "shoulders-in-first-frame" ? lineAlongShoulders(first, s) : lineAtShoulderHeight(frame.points, width))).filter((l): l is Line => l !== null),
      skeleton: skeletonOf(frame.points),
    }),
  );
  // One loop lasts the motion's own duration, and at least until its last frame has been shown.
  const durationMs = Math.max(motion.durationMs, times.at(-1) ?? 0);
  return { width, view: viewOf(motion.frames, s, width), durationMs, times, frames, stillIndex: topIndexOf(motion.frames) };
}

/** The frame on screen `ms` after the loop began: the loop starts again every `durationMs`. */
export function loopIndexAt(figure: Pick<ReferenceFigure, "durationMs" | "times">, ms: number): number {
  const into = figure.durationMs > 0 ? ((ms % figure.durationMs) + figure.durationMs) % figure.durationMs : 0;
  return frameIndexAt(figure.times, into);
}

/** The frame to draw: the loop's, or the rep's top, still, when the member asks for reduced motion. */
export function frameToShow(figure: Pick<ReferenceFigure, "frames" | "stillIndex">, loopIndex: number, reducedMotion: boolean): number {
  const index = reducedMotion ? figure.stillIndex : loopIndex;
  return Math.min(Math.max(index, 0), figure.frames.length - 1);
}

export type AnimationClock = { request: (tick: (now: number) => void) => number; cancel: (id: number) => void };

/**
 * Runs the loop: on each animation frame, works out the frame to show and calls `show` only when it
 * changes. Returns the function that stops it, called when the card leaves the page.
 */
export function runLoop(figure: Pick<ReferenceFigure, "durationMs" | "times">, show: (index: number) => void, clock: AnimationClock): () => void {
  let start: number | null = null;
  let shown = 0;
  let stopped = false;
  let id = clock.request(function tick(now) {
    if (stopped) return;
    if (start === null) start = now;
    const index = loopIndexAt(figure, now - start);
    if (index !== shown) {
      shown = index;
      show(index);
    }
    id = clock.request(tick);
  });
  return () => {
    stopped = true;
    clock.cancel(id);
  };
}
