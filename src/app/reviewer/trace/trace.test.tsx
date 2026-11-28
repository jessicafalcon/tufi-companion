// Task 3.8, the screens' part: the replay as pure functions, drawn in the scorer's convention
// (D-323, D-216), the flagged reps as the route returned them, and the stub's two reviewer routes.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FlaggedRep, SessionStartResponse, Trace, type RepResult } from "@/contract";
import { TRACE_POINTS, tracePointSeen } from "@/scorer";
import { exerciseById } from "@/scorer/exercises";
import { createPipeline } from "@/scorer/pipeline";
import { SETTINGS } from "@/scorer/settings";
import { testIds } from "@/scorer/testing/fixtures";
import { movement, raise, startHold } from "@/scorer/testing/synthetic";
import { z } from "zod";
import { isStandinTrace, standinTrace } from "../../(member)/session/standinTrace";
import { createStubBackend } from "../../_stub/backend";
import { FlaggedRepsView, NO_FLAGGED_REPS_TEXT, TRACE_FAILED_TEXT, type ChosenTrace } from "../FlaggedRepsView";
import { ReviewerView } from "../ReviewerView";
import { BODY_PARTS, bodyOf, shoulderWidthOf, type BodyPartName } from "./body";
import { GUIDANCE, guidanceFor } from "./guidance";
import { advance, DEFAULT_FRAME_WIDTH, figureOf, frameIndexAt, frameTimesMs, frameWidth, playerStart, togglePlay } from "./replay";
import { TraceFrame } from "./TraceReplay";

const N = TRACE_POINTS.length;
const at = (name: (typeof TRACE_POINTS)[number]) => TRACE_POINTS.indexOf(name);
const points = (place: (i: number) => [number, number] = (i) => [0.5 + i / 100, 0.2 + i / 100]): [number, number][] => Array.from({ length: N }, (_, i) => place(i));
const traceWith = (fps: number, ts: number[], frame: [number, number][] = points()): Trace => ({ fps, frames: ts.map((t) => ({ t, points: frame })) });

/** A trace made by the scorer itself: its pipeline, on its own made-up frames of a lateral raise with a shrug, opt-in on. */
function scorerTrace(): Trace {
  const pipeline = createPipeline(exerciseById("shoulder-band-lateral-raise"), SETTINGS, { newId: testIds(), traceOptIn: () => true });
  const reps = movement([startHold(), ...raise({ shrug: 0.6 })], { fps: 30 }).flatMap((frame) => pipeline.step(frame).rep ?? []);
  const trace = reps.find((rep) => rep.trace)?.trace;
  if (!trace) throw new Error("the scorer made no trace");
  return trace;
}

const count = (html: string, what: string) => html.split(what).length - 1;

describe("when each frame of a trace is shown", () => {
  it("uses the trace's own times in ms, from the first frame", () => {
    expect(frameTimesMs(traceWith(10, [5000, 5090, 5210, 5300]))).toEqual([0, 90, 210, 300]);
    const trace = scorerTrace();
    expect(frameTimesMs(trace)).toEqual(trace.frames.map((f) => f.t));
  });

  it("as a guard, falls back to the frame rate when the times do not grow", () => {
    expect(frameTimesMs(traceWith(20, [0, 0, 0]))).toEqual([0, 50, 100]);
    expect(frameTimesMs(traceWith(20, [7]))).toEqual([0]);
    expect(frameTimesMs(traceWith(20, []))).toEqual([]);
  });

  it("shows the last frame whose time has come", () => {
    const times = [0, 90, 210, 300];
    expect([-5, 0, 89, 90, 209, 210, 299, 300, 9999].map((ms) => frameIndexAt(times, ms))).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3]);
    expect(frameIndexAt([], 100)).toBe(0);
  });
});

const NAMES = [...TRACE_POINTS];
const ALL_PARTS = Object.keys(BODY_PARTS) as BodyPartName[];
const partsOf = (frame: readonly (readonly number[])[], s: number | null) => Object.fromEntries(bodyOf(frame, s).map((p) => [p.part, JSON.stringify(p.shape)]));
/** The parts a frame should have, from the table alone: those with one set of needed points all seen. */
const expectedParts = (frame: readonly (readonly number[])[]) => ALL_PARTS.filter((part) => BODY_PARTS[part].needs.some((set) => set.every((name) => tracePointSeen(frame[at(name)] as [number, number]))));
const unseen = (frame: [number, number][], ...names: (typeof TRACE_POINTS)[number][]) => frame.map((p, i) => (names.includes(TRACE_POINTS[i]) ? ([-1, -1] as [number, number]) : p));
const firstMove = (d: string) => d.match(/^M (-?[\d.]+) (-?[\d.]+)/)!.slice(1).map(Number) as [number, number];
const partHtml = (html: string, layer: string) => html.match(new RegExp(`<g data-layer="${layer}">(.*?)</g>`))?.[1] ?? "";

describe("the body a frame draws (D-051, D-219)", () => {
  it("is built only from the trace's named points: moving a point changes only the parts that use it", () => {
    for (const part of ALL_PARTS) for (const name of [...BODY_PARTS[part].uses, ...BODY_PARTS[part].needs.flat()]) expect(NAMES).toContain(name);
    for (const trace of [scorerTrace(), standinTrace()]) {
      const s = shoulderWidthOf(trace);
      for (const frame of trace.frames.filter((_, i) => i % 5 === 0)) {
        const before = partsOf(frame.points, s);
        for (const [i, name] of NAMES.entries()) {
          if (!tracePointSeen(frame.points[i] as [number, number])) continue;
          const moved = frame.points.map((p, j): [number, number] => (j === i ? [p[0] + 0.013, p[1] + 0.007] : [p[0], p[1]]));
          const after = partsOf(moved, s);
          const changed = ALL_PARTS.filter((part) => before[part] !== after[part]);
          const users = ALL_PARTS.filter((part) => BODY_PARTS[part].uses.includes(name));
          expect(changed.every((part) => users.includes(part)), `${name} moved ${changed.join(", ")}`).toBe(true);
          // The nose places the head only when an ear is unseen; every other point always shapes a part.
          if (name !== "nose") expect(changed.length, `moving ${name} changes something`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("an unseen point draws no part that needs it, and every other part stays", () => {
    const s = shoulderWidthOf(standinTrace());
    const frame = standinTrace().frames[15].points;
    expect(bodyOf(frame, s).map((p) => p.part).sort()).toEqual([...ALL_PARTS].sort());
    for (const name of NAMES) {
      const without = unseen(frame, name);
      expect(bodyOf(without, s).map((p) => p.part).sort(), `${name} unseen`).toEqual(expectedParts(without).sort());
    }
    // Some cases by name: a wrist takes its forearm only; a shoulder its upper arm, the torso, the shoulders and the neck.
    expect(bodyOf(unseen(frame, "leftWrist"), s).map((p) => p.part)).not.toContain("leftForearm");
    expect(bodyOf(unseen(frame, "leftWrist"), s)).toHaveLength(ALL_PARTS.length - 1);
    expect(bodyOf(unseen(frame, "rightShoulder"), s).map((p) => p.part).sort()).toEqual(["head", "leftForearm", "leftUpperArm", "rightForearm"]);
    // One ear unseen: the head moves to the nose; with the nose unseen too, no head and no neck.
    expect(bodyOf(unseen(frame, "leftEar"), s).map((p) => p.part)).toContain("head");
    expect(bodyOf(unseen(frame, "leftEar", "nose"), s).map((p) => p.part).filter((p) => p === "head" || p === "neck")).toEqual([]);
    // Nothing is drawn at [-1, -1].
    for (const name of NAMES) expect(JSON.stringify(bodyOf(unseen(frame, name), s))).not.toMatch(/(^|[ ,:"])-1([ ,"]|$)/);
  });

  it("draws nothing for a frame with nothing seen, or with something that is not a pair of numbers", () => {
    expect(bodyOf(points(() => [-1, -1]), 0.3)).toEqual([]);
    expect(bodyOf([], 0.3)).toEqual([]);
    expect(bodyOf([[0.5], [Number.NaN, 0.2]], 0.3)).toEqual([]);
  });

  it("a trace from the scorer's pipeline is drawn as a body on every frame, with the first frame behind it: no joint dot, no stick", () => {
    const trace = scorerTrace();
    expect(trace.frames.length).toBeGreaterThan(10);
    const expected = expectedParts(trace.frames[0].points).length;
    expect(expected).toBeGreaterThanOrEqual(6);
    for (const [index, frame] of trace.frames.entries()) {
      expect(frame.points).toHaveLength(N);
      const html = renderToStaticMarkup(<TraceFrame trace={trace} index={index} />);
      expect(count(partHtml(html, "figure"), "data-part=")).toBe(expectedParts(frame.points).length);
      expect(count(partHtml(html, "first-frame"), "data-part=")).toBe(expected);
      expect(count(html, "<circle")).toBe(0);
      expect(count(html, "<line")).toBe(0); // No checkpoint given: no reference line.
    }
  });

  it("the head is an oval between the ears, sized from them and turned along them; with an ear unseen, on the nose, sized from the shoulders", () => {
    const s = 0.3;
    const tilted = points((i) => (i === at("leftEar") ? [1.0, 0.25] : i === at("rightEar") ? [0.9, 0.3] : i === at("nose") ? [0.95, 0.3] : [-1, -1]));
    const head = bodyOf(tilted, s).find((p) => p.part === "head")!.shape;
    expect(head).toMatchObject({ kind: "ellipse", cx: 0.95, cy: 0.275 });
    if (head.kind !== "ellipse") throw new Error("not an oval");
    expect(head.rx).toBeCloseTo(0.575 * Math.hypot(0.1, 0.05), 4);
    expect(head.ry).toBeCloseTo(head.rx * 1.25, 3);
    expect(head.angle).toBeCloseTo((Math.atan2(-0.05, 0.1) * 180) / Math.PI, 2); // The side tilt shows.
    const onNose = bodyOf(unseen(tilted, "leftEar"), s).find((p) => p.part === "head")!.shape;
    expect(onNose).toMatchObject({ kind: "ellipse", cx: 0.95, cy: 0.3, rx: 0.06, angle: 0 });
  });

  it("the torso runs from the shoulders to the hips, or to the bottom of the frame when the hips are unseen", () => {
    const frame = standinTrace().frames[0].points;
    const s = shoulderWidthOf(standinTrace());
    const withHips = bodyOf(frame, s).find((p) => p.part === "torso")!.shape;
    const noHips = bodyOf(unseen(frame, "leftHip"), s).find((p) => p.part === "torso")!.shape;
    if (withHips.kind !== "path" || noHips.kind !== "path") throw new Error("not a path");
    expect(withHips.d).toContain(`${frame[at("leftHip")][0]} ${frame[at("leftHip")][1]}`);
    // Both hips at the bottom of the frame, y = 1, and nowhere else.
    expect(noHips.d).toMatch(/^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+ L [\d.]+ 1 L [\d.]+ 1 Z$/);
    expect(noHips.d).not.toContain(`${frame[at("rightHip")][0]} ${frame[at("rightHip")][1]}`);
    expect(withHips.corner).toBeGreaterThan(0);
  });

  it("the arms are tapered bands in proportion to the shoulder width: the upper arm wider than the forearm", () => {
    const frame = standinTrace().frames[15].points;
    const s = shoulderWidthOf(standinTrace())!;
    const parts = bodyOf(frame, s);
    const startWidth = (part: BodyPartName, from: (typeof TRACE_POINTS)[number]) => {
      const shape = parts.find((p) => p.part === part)!.shape;
      if (shape.kind !== "path") throw new Error("not a path");
      const [x, y] = firstMove(shape.d);
      return Math.hypot(x - frame[at(from)][0], y - frame[at(from)][1]);
    };
    expect(startWidth("leftUpperArm", "leftShoulder")).toBeCloseTo(0.085 * s, 3);
    expect(startWidth("leftForearm", "leftElbow")).toBeCloseTo(0.06 * s, 3);
    expect(startWidth("rightUpperArm", "rightShoulder")).toBeGreaterThan(startWidth("rightForearm", "rightElbow"));
    // A round end at the wrist: the band closes with an arc.
    const forearm = parts.find((p) => p.part === "leftForearm")!.shape;
    expect(forearm.kind === "path" && forearm.d.split(" A ").length).toBe(3);
  });

  it("has one size for the whole trace: the median shoulder width of the frames where both were seen", () => {
    expect(shoulderWidthOf(standinTrace())).toBeCloseTo(0.3, 6);
    const widths = [0.2, 0.4, 0.3].map((w) => points((i) => (i === at("leftShoulder") ? [1 + w, 0.4] : i === at("rightShoulder") ? [1, 0.4] : [-1, -1])));
    expect(shoulderWidthOf({ fps: 15, frames: [...widths, unseen(widths[0], "leftShoulder")].map((p, i) => ({ t: i * 67, points: p })) })).toBeCloseTo(0.3, 6);
    expect(shoulderWidthOf(traceWith(15, [0, 67], points(() => [-1, -1])))).toBeNull();
    expect(bodyOf(standinTrace().frames[0].points, null).map((p) => p.part)).toEqual(["head"]);
  });
});

describe("the guidance (D-051, D-219)", () => {
  const trace = standinTrace();
  const first = trace.frames[0].points;
  const tinted = (figure: ReturnType<typeof figureOf>) => figure.parts.filter((p) => p.tinted).map((p) => p.part).sort();

  it("a shoulder checkpoint tints the shoulders and the neck, with a dashed line along the shoulders of the first frame", () => {
    for (const id of ["shrug", "shoulder-lift-opposite-side", "shoulder-lift-same-side"]) {
      const figure = figureOf(trace, 15, id);
      expect(tinted(figure), id).toEqual(["neck", "shoulders"]);
      const [from, to] = figure.guide!;
      const ls = first[at("leftShoulder")];
      const rs = first[at("rightShoulder")];
      // On the line through the first frame's shoulders, and past each of them.
      const cross = (p: readonly number[]) => (ls[0] - rs[0]) * (p[1] - rs[1]) - (ls[1] - rs[1]) * (p[0] - rs[0]);
      expect(Math.abs(cross(from))).toBeLessThan(1e-4);
      expect(Math.abs(cross(to))).toBeLessThan(1e-4);
      expect(from[0]).toBeLessThan(rs[0]);
      expect(to[0]).toBeGreaterThan(ls[0]);
      // It stays where the first frame put it while the figure moves.
      expect(figureOf(trace, 0, id).guide).toEqual(figure.guide);
    }
  });

  it("the range tints the arms, with a dashed line across the frame at the shoulders' height in the frame shown", () => {
    const figure = figureOf(trace, 15, "range");
    expect(tinted(figure)).toEqual(["leftForearm", "leftUpperArm", "rightForearm", "rightUpperArm"]);
    const now = trace.frames[15].points;
    const y = (now[at("leftShoulder")][1] + now[at("rightShoulder")][1]) / 2;
    expect(figure.guide).toEqual([
      [0, Math.round(y * 10000) / 10000],
      [Math.round(frameWidth(trace) * 10000) / 10000, Math.round(y * 10000) / 10000],
    ]);
    expect(figureOf(trace, 0, "range").guide![0][1]).not.toBe(figure.guide![0][1]);
  });

  it("tempo, hold, an unknown id and no id: no line and no tint", () => {
    for (const id of ["tempo", "hold", "something-new", "constructor", "toString", undefined]) {
      const figure = figureOf(trace, 15, id);
      expect(figure.guide, String(id)).toBeNull();
      expect(tinted(figure), String(id)).toEqual([]);
      expect(guidanceFor(id)).toBeNull();
    }
    expect([...GUIDANCE.keys()].sort()).toEqual(["range", "shoulder-lift-opposite-side", "shoulder-lift-same-side", "shrug"]);
  });

  it("no line when the points it needs were not seen", () => {
    const blind: Trace = { fps: 15, frames: trace.frames.map((f) => ({ t: f.t, points: unseen(f.points as [number, number][], "leftShoulder", "rightShoulder") })) };
    expect(figureOf(blind, 15, "shrug").guide).toBeNull();
    expect(figureOf(blind, 15, "range").guide).toBeNull();
  });

  it("the first frame is drawn behind, faint and never tinted; the guide line is the only line", () => {
    const html = renderToStaticMarkup(<TraceFrame trace={trace} index={15} flagged={{ checkpointId: "shrug" }} />);
    const ghost = partHtml(html, "first-frame");
    expect(count(ghost, "data-part=")).toBe(ALL_PARTS.length);
    expect(ghost).not.toContain("data-tinted");
    expect(ghost).toContain("fill-figure-ghost");
    expect(count(partHtml(html, "figure"), 'data-tinted="true"')).toBe(2);
    expect(partHtml(html, "figure")).toContain("fill-figure-tint");
    expect(html.indexOf('data-layer="first-frame"')).toBeLessThan(html.indexOf('data-layer="figure"'));
    expect(count(html, "<line ")).toBe(1);
    expect(html).toMatch(/<line data-layer="guide"[^>]*stroke-dasharray=/);
  });

  it("a caption names the checkpoint with its cue, and is left out when the route gave no cue", () => {
    const html = renderToStaticMarkup(<TraceFrame trace={trace} index={15} flagged={{ checkpointId: "shrug", cue: "Shoulders down, away from your ears." }} />);
    expect(html).toMatch(/data-testid="trace-caption"[^>]*>shrug: Shoulders down, away from your ears.</);
    expect(renderToStaticMarkup(<TraceFrame trace={trace} index={15} flagged={{ checkpointId: "shrug" }} />)).not.toContain("trace-caption");
    expect(renderToStaticMarkup(<TraceFrame trace={trace} index={15} />)).not.toContain("trace-caption");
    expect(html).toContain('aria-label="Figure of the rep"');
  });
});

describe("the frame", () => {
  it("is 16 by 9 unless the trace reaches further right, and one width for the whole trace", () => {
    expect(DEFAULT_FRAME_WIDTH).toBeCloseTo(1.778, 3);
    expect(frameWidth(scorerTrace())).toBe(DEFAULT_FRAME_WIDTH);
    expect(frameWidth(standinTrace())).toBe(DEFAULT_FRAME_WIDTH);
    expect(frameWidth(traceWith(15, [0, 67], points(() => [0.6, 0.5])))).toBe(DEFAULT_FRAME_WIDTH); // A 4 by 3 camera: not narrowed.
    expect(frameWidth(traceWith(15, [0, 67], points((i) => (i === 3 ? [2.3, 0.5] : [-1, -1]))))).toBe(2.3);
  });

  it("does not stretch the figure: x and y are in the trace's units, and the drawing is fitted whole into its box", () => {
    for (const trace of [standinTrace(), traceWith(15, [0, 67], [...points().slice(0, 10), [2.5, 0.9]])]) {
      const html = renderToStaticMarkup(<TraceFrame trace={trace} index={0} />);
      const [x, y, w, h] = (html.match(/viewBox="([^"]*)"/)?.[1] ?? "").split(" ").map(Number);
      expect([x, y, h]).toEqual([0, 0, 1]);
      expect(w).toBeCloseTo(frameWidth(trace), 6);
      expect(html).toContain('preserveAspectRatio="xMidYMid meet"');
    }
    // The head between the ears is where the trace puts it, with no factor on either axis.
    const frame = standinTrace().frames[0].points;
    const head = bodyOf(frame, 0.3).find((p) => p.part === "head")!.shape;
    expect(head).toMatchObject({ cx: (frame[at("leftEar")][0] + frame[at("rightEar")][0]) / 2, cy: frame[at("leftEar")][1] });
  });

  it("is the camera's view, not mirrored: the person's left is on the right, as in the trace", () => {
    const trace = scorerTrace();
    const parts = bodyOf(trace.frames[0].points, shoulderWidthOf(trace));
    const startX = (part: BodyPartName) => {
      const shape = parts.find((p) => p.part === part)!.shape;
      return shape.kind === "path" ? firstMove(shape.d)[0] : Number.NaN;
    };
    expect(trace.frames[0].points[at("leftShoulder")][0]).toBeGreaterThan(trace.frames[0].points[at("rightShoulder")][0]);
    expect(startX("leftUpperArm")).toBeGreaterThan(startX("rightUpperArm"));
  });
});

describe("the player", () => {
  it("starts at the first frame, moves with time and stops on the last frame", () => {
    expect(playerStart).toEqual({ elapsedMs: 0, playing: true });
    expect(advance(playerStart, 40, 100)).toEqual({ elapsedMs: 40, playing: true });
    expect(advance({ elapsedMs: 90, playing: true }, 40, 100)).toEqual({ elapsedMs: 100, playing: false });
    expect(advance({ elapsedMs: 40, playing: false }, 40, 100)).toEqual({ elapsedMs: 40, playing: false });
  });

  it("pauses, plays on from where it was, and plays again from the start once at the end", () => {
    expect(togglePlay({ elapsedMs: 40, playing: true }, 100)).toEqual({ elapsedMs: 40, playing: false });
    expect(togglePlay({ elapsedMs: 40, playing: false }, 100)).toEqual({ elapsedMs: 40, playing: true });
    expect(togglePlay({ elapsedMs: 100, playing: false }, 100)).toEqual(playerStart);
  });
});

describe("a frame on screen", () => {
  it("is SVG shapes only: no image, no video, no canvas, no joint dot", () => {
    const html = renderToStaticMarkup(<TraceFrame trace={standinTrace()} index={15} flagged={{ checkpointId: "range", cue: "Stop when your hands reach shoulder height." }} />);
    expect(count(html, "<svg")).toBe(1);
    expect(count(html, "<circle")).toBe(0);
    expect(html).toContain("Frame 16 of 31");
    expect(html).not.toMatch(/<img|<video|<canvas|<image|<foreignObject|href=|src=/);
  });
});

describe("the stand-in's trace", () => {
  it("has the scorer's shape: eleven points, height units inside a 16 by 9 picture, 3 decimals, whole ms, 15 a second", () => {
    const trace = Trace.parse(standinTrace());
    expect(trace.fps).toBe(15);
    for (const f of trace.frames) {
      expect(f.points).toHaveLength(N);
      expect(Number.isInteger(f.t)).toBe(true);
      for (const [x, y] of f.points) {
        expect(x >= 0 && x <= 16 / 9 && y >= 0 && y <= 1).toBe(true);
        expect([x, y]).toEqual([Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
      }
    }
    expect(trace.frames[0].t).toBe(0);
    expect(frameTimesMs(trace).at(-1)).toBe(2000);
  });

  it("moves, with arms of one length: the wrists hang at the start and are level with the shoulders in the middle", () => {
    const { frames } = standinTrace();
    const p = (i: number, name: (typeof TRACE_POINTS)[number]) => frames[i].points[at(name)];
    const arm = (i: number) => Math.hypot(p(i, "leftWrist")[0] - p(i, "leftShoulder")[0], p(i, "leftWrist")[1] - p(i, "leftShoulder")[1]);
    expect(p(0, "leftWrist")[1] - p(0, "leftShoulder")[1]).toBeCloseTo(0.26, 3);
    expect(p(15, "leftWrist")[1]).toBeCloseTo(p(15, "leftShoulder")[1], 3);
    expect(arm(15)).toBeCloseTo(arm(0), 2);
    // The shrug: the shoulders are higher in the middle of the rep. The person's left is on the right.
    expect(p(15, "leftShoulder")[1]).toBeLessThan(p(0, "leftShoulder")[1]);
    expect(p(0, "leftShoulder")[0]).toBeGreaterThan(p(0, "rightShoulder")[0]);
  });

  it("is recognised after a trip through JSON, and nothing else is", () => {
    const back = Trace.parse(JSON.parse(JSON.stringify(standinTrace())));
    expect(isStandinTrace(back)).toBe(true);
    back.frames[3].points[at("leftShoulder")][1] += 0.001;
    expect(isStandinTrace(back)).toBe(false);
    expect(isStandinTrace(traceWith(15, [0, 67]))).toBe(false);
    expect(isStandinTrace(scorerTrace())).toBe(false);
  });
});

const REPS: FlaggedRep[] = [
  { repId: "00000000-0000-4000-8000-0000000000a1", exerciseId: "lateral-raise-band", checkpointId: "shrug", offBy: 0.0375, cue: "Shoulders down, away from your ears." },
  { repId: "00000000-0000-4000-8000-0000000000a2", exerciseId: "band-pull-apart", checkpointId: "tempo", offBy: 412 },
];
const view = (reps: FlaggedRep[], chosen: ChosenTrace = null, names: Record<string, string> = {}) =>
  renderToStaticMarkup(<FlaggedRepsView reps={reps} names={names} chosen={chosen} onChoose={() => {}} replay={(trace, rep) => <TraceFrame trace={trace} index={0} flagged={rep} />} />);

describe("the flagged reps on the reviewer page", () => {
  it("lists what the route returned and nothing else: exercise, checkpoint, how far off", () => {
    const html = view(REPS, null, { "band-pull-apart": "Band pull-apart" });
    expect(count(html, 'data-testid="flagged-rep"')).toBe(2);
    expect(html).toContain("lateral-raise-band, shrug, 0.04 past the threshold");
    expect(html).toContain("Band pull-apart, tempo, 412.00 past the threshold");
    expect(html).not.toContain(NO_FLAGGED_REPS_TEXT);
    expect(html).not.toContain("<svg");
  });

  it("says one plain line when there is none", () => {
    const html = view([]);
    expect(html).toContain(NO_FLAGGED_REPS_TEXT);
    expect(html).not.toContain("flagged-list");
  });

  it("draws the chosen rep's trace, and labels the stand-in's figure as sample data", () => {
    const html = view(REPS, { repId: REPS[0].repId, trace: standinTrace() });
    expect(count(html, "<svg")).toBe(1);
    expect(html).toContain("sample data");
    expect(html).toContain("Drawn by the stand-in buttons, not recorded from a camera.");
    expect(html).toContain("Joint positions only, never an image.");
    // The chosen rep's checkpoint and cue reach the figure: its caption and its guidance.
    expect(html).toContain("shrug: Shoulders down, away from your ears.");
    expect(html).toContain('data-layer="guide"');
    const recorded = view(REPS, { repId: REPS[0].repId, trace: traceWith(30, [0, 33, 66]) });
    expect(count(recorded, "<svg")).toBe(1);
    expect(recorded).not.toContain("sample data");
    // The second rep has no cue: no caption.
    expect(view(REPS, { repId: REPS[1].repId, trace: standinTrace() })).not.toContain("trace-caption");
  });

  it("a trace that fails to load is one line, and the list and the queue above stay", () => {
    const failed = view(REPS, { repId: REPS[1].repId, trace: "failed" });
    expect(failed).toContain(TRACE_FAILED_TEXT);
    expect(count(failed, 'data-testid="flagged-rep"')).toBe(2);
    expect(failed).not.toContain("<svg");
    const queue = renderToStaticMarkup(
      <>
        <ReviewerView queue={[]} drafts={{}} busy={false} tapFailed={false} actions={{ onApprove: () => {}, onStep: () => {}, onToggleRemoved: () => {}, onNote: () => {}, onSendChange: () => {} }} />
        <FlaggedRepsView reps={REPS} names={{}} chosen={{ repId: REPS[1].repId, trace: "failed" }} onChoose={() => {}} replay={() => null} />
      </>,
    );
    expect(queue).toContain("Nothing to review.");
    expect(queue).toContain(TRACE_FAILED_TEXT);
  });

  it("shows no trace for a rep that left the list", () => {
    expect(view([REPS[0]], { repId: REPS[1].repId, trace: standinTrace() })).not.toContain("<svg");
  });
});

describe("stub API, the reviewer's flagged reps (task 3.8)", () => {
  function setup() {
    const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
    const get = (path: string) => backend.handle("GET", path.split("/").filter(Boolean), undefined);
    const post = (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
    get("/member/today");
    post("/member/slot/accept");
    const start = () => SessionStartResponse.parse(post("/member/session/start", { scorer: "standin" }).body);
    const rep = (exerciseId: string, version: string, n: number, flagged: boolean): RepResult => ({
      repId: `00000000-0000-4000-8000-00000000000${n}`,
      exerciseId,
      setIndex: 0,
      repIndex: n,
      durationMs: 2000,
      measurements: {},
      faults: flagged ? [{ checkpointId: "shrug", value: 0.2, threshold: 0.1, offBy: 0.1 }] : [],
      metForm: !flagged,
      exerciseVersion: version,
      trace: standinTrace(),
    });
    const flagged = () => z.array(FlaggedRep).parse(get("/reviewer/flagged-reps").body);
    return { get, post, start, rep, flagged };
  }

  it("lists a flagged rep sent with a trace, and returns that trace", () => {
    const { get, post, start, rep, flagged } = setup();
    expect(flagged()).toEqual([]);
    const { sessionId, exercises } = start();
    const [e] = exercises;
    expect(post("/member/session/sets", { sessionId, exerciseId: e.id, setIndex: 0, frameRate: null, reps: [rep(e.id, e.version, 1, true), rep(e.id, e.version, 2, false)] }).status).toBe(200);
    // The rep that met the form keeps no trace, whatever the browser sent.
    // With the checkpoint's cue from the fake's own exercise (D-051).
    expect(flagged()).toEqual([{ repId: "00000000-0000-4000-8000-000000000001", exerciseId: e.id, checkpointId: "shrug", offBy: 0.1, cue: e.checkpoints.find((c) => c.id === "shrug")!.cue.text }]);
    expect(isStandinTrace(Trace.parse(get("/reviewer/reps/00000000-0000-4000-8000-000000000001/trace").body))).toBe(true);
    expect(get("/reviewer/reps/00000000-0000-4000-8000-000000000002/trace").status).toBe(404);
    expect(get("/reviewer/reps/unknown/trace").status).toBe(404);
  });

  it("keeps nothing when the member is not opted in, and hides what it has when the setting is switched off", () => {
    const { get, post, start, rep, flagged } = setup();
    const { sessionId, exercises } = start();
    const [a, b] = exercises;
    post("/member/session/sets", { sessionId, exerciseId: a.id, setIndex: 0, frameRate: null, reps: [rep(a.id, a.version, 1, true)] });
    post("/member/trace-opt-in", { enabled: false });
    expect(flagged()).toEqual([]);
    expect(get("/reviewer/reps/00000000-0000-4000-8000-000000000001/trace").status).toBe(404);
    post("/member/session/sets", { sessionId, exerciseId: b.id, setIndex: 0, frameRate: null, reps: [rep(b.id, b.version, 3, true)] });
    post("/member/trace-opt-in", { enabled: true });
    expect(flagged().map((r) => r.repId)).toEqual(["00000000-0000-4000-8000-000000000001"]);
    expect(get("/reviewer/reps/00000000-0000-4000-8000-000000000003/trace").status).toBe(404);
  });
});
