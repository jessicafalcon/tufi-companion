// The stand-in scorer's skeleton trace (task 3.8, D-215, D-216). The stand-in has no camera and no
// joints, so this figure is made up here, in code: a symmetric figure of straight lines that raises
// both arms to the sides and lifts its shoulders on the way. It has the shape of the camera
// scorer's trace (src/scorer/trace.ts, D-323), so the reviewer page draws both the same way: the
// scorer's eleven points in the scorer's order, [x, y] in units of the picture's height in a
// 16 by 9 picture, not mirrored, 3 decimals, `t` in whole ms, 15 frames a second.
// It exists so that the reviewer's replay can be shown on a laptop with no camera and in the demo
// test. The reviewer page recognises it (`isStandinTrace`) and labels it as sample data.
// It is sent only when the member has opted in, like any trace.
import type { Trace } from "@/contract";
import { TRACE_POINTS, type TracePointName } from "@/scorer";

const FPS = 15;
const FRAMES = 31; // Two seconds, the stand-in's rep duration.
const MIDDLE = 16 / 9 / 2; // The middle of a 16 by 9 picture, in units of its height.

const round = (n: number) => Math.round(n * 1000) / 1000;

function frame(i: number): Trace["frames"][number] {
  const lift = Math.sin((Math.PI * i) / (FRAMES - 1)); // 0, up to 1, back to 0.
  const angle = (lift * Math.PI) / 2; // The arms: from hanging to level.
  const shoulderY = 0.42 - 0.05 * lift; // The shrug.
  const limb = 0.13; // Upper arm, and forearm.
  const dx = Math.sin(angle) * limb;
  const dy = Math.cos(angle) * limb;
  // The person's left is on the right of the camera's picture.
  const pair = (fromMiddle: number, y: number): { left: [number, number]; right: [number, number] } => ({ left: [round(MIDDLE + fromMiddle), round(y)], right: [round(MIDDLE - fromMiddle), round(y)] });
  const ear = pair(0.05, 0.262);
  const shoulder = pair(0.15, shoulderY);
  const elbow = pair(0.15 + dx, shoulderY + dy);
  const wrist = pair(0.15 + 2 * dx, shoulderY + 2 * dy);
  const hip = pair(0.105, 0.74);
  const at: Record<TracePointName, [number, number]> = {
    nose: [round(MIDDLE), 0.27],
    leftEar: ear.left,
    rightEar: ear.right,
    leftShoulder: shoulder.left,
    rightShoulder: shoulder.right,
    leftElbow: elbow.left,
    rightElbow: elbow.right,
    leftWrist: wrist.left,
    rightWrist: wrist.right,
    leftHip: hip.left,
    rightHip: hip.right,
  };
  return { t: Math.round((i * 1000) / FPS), points: TRACE_POINTS.map((name) => at[name]) };
}

/** The same trace every time: there is nothing to measure. */
export function standinTrace(): Trace {
  return { fps: FPS, frames: Array.from({ length: FRAMES }, (_, i) => frame(i)) };
}

/** True for exactly the trace above, number for number. */
export function isStandinTrace(trace: Trace): boolean {
  const made = standinTrace();
  return (
    trace.fps === made.fps &&
    trace.frames.length === made.frames.length &&
    trace.frames.every((f, i) => f.t === made.frames[i].t && f.points.length === made.frames[i].points.length && f.points.every((p, j) => p[0] === made.frames[i].points[j][0] && p[1] === made.frames[i].points[j][1]))
  );
}
