// The replay of a skeleton trace, as pure functions (task 3.8): when each frame is shown, which
// frame is shown at a given time, what a frame draws, how wide the frame is, and how the player moves.
// The trace is the scorer's (src/scorer/trace.ts, D-323): eleven points per frame, [x, y] in the
// camera's picture, not mirrored, in units of the picture's height; [-1, -1] for a point not seen;
// `t` in ms from the rep's beginning. The order of the points is the scorer's own export, never a
// list kept here. The figure drawn from them is a body (body.ts) with the guidance of guidance.ts (D-219).
import type { Trace } from "@/contract";
import type { FigurePart, FigurePoint } from "@/components";
import { tracePointSeen, type TracePoint } from "@/scorer";
import { bodyOf, lineAlongShoulders, lineAtShoulderHeight, shoulderWidthOf } from "./body";
import { guidanceFor } from "./guidance";

/**
 * When each frame is shown, in ms from the first frame: the trace's own `t`, which is ms (D-323).
 * A guard only: a trace whose `t` does not grow is played at its frame rate.
 */
export function frameTimesMs(trace: Trace): number[] {
  const raw = trace.frames.map((f) => f.t - trace.frames[0].t);
  if (raw.every((t, i) => i === 0 || t > raw[i - 1])) return raw;
  return trace.frames.map((_, i) => (i * 1000) / trace.fps);
}

/** The index of the frame on screen `ms` after the start: the last one whose time has come. */
export function frameIndexAt(times: readonly number[], ms: number): number {
  let index = 0;
  for (let i = 0; i < times.length; i++) if (times[i] <= ms) index = i;
  return index;
}

const numbers = (p: readonly number[] | undefined): p is TracePoint => p !== undefined && Number.isFinite(p[0]) && Number.isFinite(p[1]);

export type Figure = { ghost: FigurePart[]; parts: FigurePart[]; guide: [FigurePoint, FigurePoint] | null };

/**
 * What the frame at `index` draws (D-051, D-219): the body of that frame, the body of the first frame
 * behind it, and, for a checkpoint in the guidance table, the faulty part tinted and a dashed line.
 */
export function figureOf(trace: Trace, index: number, checkpointId?: string, width: number = frameWidth(trace)): Figure {
  const s = shoulderWidthOf(trace);
  const first = trace.frames[0]?.points ?? [];
  const now = trace.frames[index]?.points ?? [];
  const guidance = guidanceFor(checkpointId);
  const tinted = new Set<string>(guidance?.tint ?? []);
  const guide = guidance === null ? null : guidance.line === "shoulders-in-first-frame" ? lineAlongShoulders(first, s) : lineAtShoulderHeight(now, width);
  return {
    ghost: trace.frames.length > 0 ? bodyOf(first, s) : [],
    parts: bodyOf(now, s).map((part) => (tinted.has(part.part) ? { ...part, tinted: true } : part)),
    guide,
  };
}

/** A trace does not say how wide the camera's picture was. 16 by 9 is the session screen's camera view. */
export const DEFAULT_FRAME_WIDTH = 16 / 9;

/**
 * The frame's width in units of its height, one value for the whole trace so the frame does not
 * change while it plays: 16 by 9, or as wide as the trace's rightmost point when that is further.
 * It only places the figure in its frame. The figure's own proportions do not depend on it.
 */
export function frameWidth(trace: Trace): number {
  let width = DEFAULT_FRAME_WIDTH;
  for (const frame of trace.frames) for (const p of frame.points) if (numbers(p) && tracePointSeen(p) && p[0] > width) width = p[0];
  return width;
}

export type Player = { elapsedMs: number; playing: boolean };

/** A replay starts at the first frame, playing. */
export const playerStart: Player = { elapsedMs: 0, playing: true };

/** Time passes: the player moves on, and stops on the last frame. */
export function advance(player: Player, byMs: number, durationMs: number): Player {
  if (!player.playing) return player;
  const elapsedMs = player.elapsedMs + Math.max(0, byMs);
  return elapsedMs >= durationMs ? { elapsedMs: durationMs, playing: false } : { elapsedMs, playing: true };
}

/** The play and pause button. At the end, play starts again from the first frame. */
export function togglePlay(player: Player, durationMs: number): Player {
  if (player.playing) return { ...player, playing: false };
  return player.elapsedMs >= durationMs ? playerStart : { ...player, playing: true };
}
