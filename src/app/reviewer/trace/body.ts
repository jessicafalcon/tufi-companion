// The reviewer's figure of a rep, as pure functions (task 3.8, D-051, D-219): a body made from the
// eleven points of one trace frame, and nothing else. The points are read by the scorer's own names
// (`TRACE_POINTS`) and its rule for a point not seen (`tracePointSeen`, written [-1, -1]); every
// other number here is a proportion of the trace's shoulder width.
// Coordinates stay in the trace's units: the picture's height, the camera's view, not mirrored (D-216).
import type { Trace } from "@/contract";
import type { FigurePart, FigurePoint } from "@/components";
import { TRACE_POINTS, tracePointSeen, type TracePointName } from "@/scorer";

export type BodyPartName = "torso" | "neck" | "shoulders" | "leftUpperArm" | "leftForearm" | "rightUpperArm" | "rightForearm" | "head";

/**
 * What each part is made from. `needs`: the part is drawn only when every point of one of these
 * sets was seen on the frame. `uses`: every point the part's shape can depend on.
 */
export const BODY_PARTS: Record<BodyPartName, { needs: readonly (readonly TracePointName[])[]; uses: readonly TracePointName[] }> = {
  torso: { needs: [["leftShoulder", "rightShoulder"]], uses: ["leftShoulder", "rightShoulder", "leftHip", "rightHip"] },
  neck: {
    needs: [
      ["leftShoulder", "rightShoulder", "leftEar", "rightEar"],
      ["leftShoulder", "rightShoulder", "nose"],
    ],
    uses: ["leftShoulder", "rightShoulder", "leftEar", "rightEar", "nose"],
  },
  shoulders: { needs: [["leftShoulder", "rightShoulder"]], uses: ["leftShoulder", "rightShoulder"] },
  leftUpperArm: { needs: [["leftShoulder", "leftElbow"]], uses: ["leftShoulder", "leftElbow"] },
  leftForearm: { needs: [["leftElbow", "leftWrist"]], uses: ["leftElbow", "leftWrist"] },
  rightUpperArm: { needs: [["rightShoulder", "rightElbow"]], uses: ["rightShoulder", "rightElbow"] },
  rightForearm: { needs: [["rightElbow", "rightWrist"]], uses: ["rightElbow", "rightWrist"] },
  head: { needs: [["leftEar", "rightEar"], ["nose"]], uses: ["leftEar", "rightEar", "nose"] },
};

/** The arm parts, for the guidance table. */
export const ARM_PARTS: readonly BodyPartName[] = ["leftUpperArm", "leftForearm", "rightUpperArm", "rightForearm"];

// Proportions of the trace's shoulder width `s` (D-219), set by eye; no measurement is claimed.
const HEAD_HALF_WIDTH_OF_EARS = 0.575; // Of the distance between the ears.
const HEAD_HALF_WIDTH_OF_S = 0.2; // When an ear is not seen.
const HEAD_TALL = 1.25; // Half-height over half-width.
const NECK = 0.08;
const SHOULDERS = 0.085;
const TORSO_CORNER = 0.06;
const HIPS_OF_SHOULDERS = 0.7; // An unseen hip: this share of the shoulder's distance from the middle.
const UPPER_ARM = [0.085, 0.065] as const; // Half-widths at the shoulder and at the elbow.
const FOREARM = [0.06, 0.045] as const; // At the elbow and at the wrist.
const GUIDE_PAST_SHOULDERS = 0.5;

type P = FigurePoint;
type Seen = Partial<Record<TracePointName, P>>;

const isPair = (p: readonly number[] | undefined): p is [number, number] => p !== undefined && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** The points of a frame that were seen, by name. Anything that is not two numbers counts as not seen. */
export function seenPoints(points: readonly (readonly number[])[]): Seen {
  const seen: Seen = {};
  TRACE_POINTS.forEach((name, i) => {
    const p = points[i];
    if (isPair(p) && tracePointSeen([p[0], p[1]])) seen[name] = [p[0], p[1]];
  });
  return seen;
}

const distance = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const middle = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const r = (n: number) => Math.round(n * 10000) / 10000;
const xy = (p: P) => `${r(p[0])} ${r(p[1])}`;

/**
 * The trace's shoulder width: the median, over the frames where both shoulders were seen, of the
 * distance between them. One size for the whole replay, so the figure does not swell or shrink.
 */
export function shoulderWidthOf(trace: Trace): number | null {
  const widths = trace.frames
    .map((f) => seenPoints(f.points))
    .flatMap((s) => (s.leftShoulder && s.rightShoulder ? [distance(s.leftShoulder, s.rightShoulder)] : []))
    .filter((w) => w > 0)
    .sort((a, b) => a - b);
  if (widths.length === 0) return null;
  const half = Math.floor(widths.length / 2);
  return widths.length % 2 === 1 ? widths[half] : (widths[half - 1] + widths[half]) / 2;
}

/** A band from `a` to `b`, `ha` wide on each side at `a` and `hb` at `b`, with a round end at each. */
export function band(a: P, b: P, ha: number, hb: number): string {
  const length = distance(a, b);
  const d: P = length > 1e-9 ? [(b[0] - a[0]) / length, (b[1] - a[1]) / length] : [1, 0];
  const n: P = [-d[1], d[0]];
  const off = (p: P, h: number, sign: number): P => [p[0] + sign * n[0] * h, p[1] + sign * n[1] * h];
  return `M ${xy(off(a, ha, 1))} L ${xy(off(b, hb, 1))} A ${r(hb)} ${r(hb)} 0 0 0 ${xy(off(b, hb, -1))} L ${xy(off(a, ha, -1))} A ${r(ha)} ${r(ha)} 0 0 0 ${xy(off(a, ha, 1))} Z`;
}

function headOf(p: Seen, s: number | null): { centre: P; part: FigurePart } | null {
  if (p.leftEar && p.rightEar && distance(p.leftEar, p.rightEar) > 1e-6) {
    const centre = middle(p.leftEar, p.rightEar);
    const rx = HEAD_HALF_WIDTH_OF_EARS * distance(p.leftEar, p.rightEar);
    // Along the line from the right ear to the left one, which is left to right in the camera's picture.
    const angle = (Math.atan2(p.leftEar[1] - p.rightEar[1], p.leftEar[0] - p.rightEar[0]) * 180) / Math.PI;
    return { centre, part: { part: "head", shape: { kind: "ellipse", cx: r(centre[0]), cy: r(centre[1]), rx: r(rx), ry: r(rx * HEAD_TALL), angle: r(angle) } } };
  }
  if (p.nose && s !== null) {
    const rx = HEAD_HALF_WIDTH_OF_S * s;
    return { centre: p.nose, part: { part: "head", shape: { kind: "ellipse", cx: r(p.nose[0]), cy: r(p.nose[1]), rx: r(rx), ry: r(rx * HEAD_TALL), angle: 0 } } };
  }
  return null;
}

/**
 * The body for one frame, in drawing order (a later part over an earlier one). A part whose points
 * were not seen is left out. `s` is the trace's shoulder width; without it only a head between the
 * ears can be drawn.
 */
export function bodyOf(points: readonly (readonly number[])[], s: number | null): (FigurePart & { part: BodyPartName })[] {
  const p = seenPoints(points);
  const parts: (FigurePart & { part: BodyPartName })[] = [];
  const head = headOf(p, s);
  const { leftShoulder: ls, rightShoulder: rs } = p;

  if (ls && rs && s !== null) {
    let lh = p.leftHip;
    let rh = p.rightHip;
    if (!lh || !rh) {
      // The hips not seen: the torso runs to the bottom of the frame.
      const mx = (ls[0] + rs[0]) / 2;
      lh = [mx + (ls[0] - mx) * HIPS_OF_SHOULDERS, 1];
      rh = [mx + (rs[0] - mx) * HIPS_OF_SHOULDERS, 1];
    }
    parts.push({ part: "torso", shape: { kind: "path", d: `M ${xy(ls)} L ${xy(rs)} L ${xy(rh)} L ${xy(lh)} Z`, corner: r(TORSO_CORNER * s) } });
    if (head) parts.push({ part: "neck", shape: { kind: "path", d: band(head.centre, middle(ls, rs), NECK * s, NECK * s) } });
    parts.push({ part: "shoulders", shape: { kind: "path", d: band(rs, ls, SHOULDERS * s, SHOULDERS * s) } });
  }
  if (s !== null) {
    for (const side of ["left", "right"] as const) {
      const shoulder = p[`${side}Shoulder`];
      const elbow = p[`${side}Elbow`];
      const wrist = p[`${side}Wrist`];
      if (shoulder && elbow) parts.push({ part: `${side}UpperArm`, shape: { kind: "path", d: band(shoulder, elbow, UPPER_ARM[0] * s, UPPER_ARM[1] * s) } });
      if (elbow && wrist) parts.push({ part: `${side}Forearm`, shape: { kind: "path", d: band(elbow, wrist, FOREARM[0] * s, FOREARM[1] * s) } });
    }
  }
  if (head) parts.push({ ...head.part, part: "head" });
  return parts;
}

/** A dashed line through the shoulders of a frame, carried past each one by half the shoulder width. Null unless both were seen. */
export function lineAlongShoulders(points: readonly (readonly number[])[], s: number | null): [P, P] | null {
  const { leftShoulder: ls, rightShoulder: rs } = seenPoints(points);
  if (!ls || !rs || distance(ls, rs) < 1e-9) return null;
  const length = distance(ls, rs);
  const d: P = [(ls[0] - rs[0]) / length, (ls[1] - rs[1]) / length];
  const past = GUIDE_PAST_SHOULDERS * (s ?? length);
  return [
    [r(rs[0] - d[0] * past), r(rs[1] - d[1] * past)],
    [r(ls[0] + d[0] * past), r(ls[1] + d[1] * past)],
  ];
}

/** A dashed line across the whole frame at the height of the shoulders seen on a frame. Null when neither was. */
export function lineAtShoulderHeight(points: readonly (readonly number[])[], width: number): [P, P] | null {
  const { leftShoulder, rightShoulder } = seenPoints(points);
  const seen = [leftShoulder, rightShoulder].filter((q): q is P => q !== undefined);
  if (seen.length === 0) return null;
  const y = r(seen.reduce((sum, q) => sum + q[1], 0) / seen.length);
  return [
    [0, y],
    [r(width), y],
  ];
}
