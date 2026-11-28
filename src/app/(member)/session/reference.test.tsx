// The reference animation on the session screen (D-071): it loops, it is mirrored, it carries the
// camera panel's skeleton and the guide line of each checkpoint the reviewer's table knows, and it is
// not there when the exercise has no motion. Most tests use a made-up motion; the last two use the scorer's.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Exercise } from "@/contract";
import { TRACE_POINTS, type TracePoint } from "@/scorer";
import { EXERCISES, exerciseById } from "@/scorer/exercises";
import { createOverlay } from "@/scorer/camera/overlay";
import { POSE, POSE_POINT_COUNT } from "@/scorer/types";
import { frameToShow, guideLinesOf, loopIndexAt, REFERENCE_BONES, referenceFigure, runLoop, topIndexOf, type AnimationClock } from "./reference";
import { referenceMotion, type ReferenceMotion } from "./referenceSource";
import type { SessionState } from "./sessionRunner";
import { SessionView } from "./SessionView";

/** A made-up person facing the camera, arms raised by `lift` (0 down, 1 out to the side). */
function pose(lift: number): TracePoint[] {
  const cx = 0.889;
  const arm = (side: 1 | -1, along: number, down: number): TracePoint => [cx + side * (0.15 + along * (0.04 + lift * 0.2)), 0.45 + down * (0.17 - lift * 0.17)];
  const named: Record<(typeof TRACE_POINTS)[number], TracePoint> = {
    nose: [cx, 0.3],
    leftEar: [cx + 0.05, 0.29],
    rightEar: [cx - 0.05, 0.29],
    leftShoulder: [cx + 0.15, 0.45],
    rightShoulder: [cx - 0.15, 0.45],
    leftElbow: arm(1, 1, 1),
    rightElbow: arm(-1, 1, 1),
    leftWrist: arm(1, 2, 2),
    rightWrist: arm(-1, 2, 2),
    leftHip: [cx + 0.11, 0.85],
    rightHip: [cx - 0.11, 0.85],
  };
  return TRACE_POINTS.map((name) => named[name]);
}

const motion = (exerciseId: string): ReferenceMotion => ({
  exerciseId,
  fps: 2,
  durationMs: 2000,
  frames: [0, 0.5, 1, 0.5].map((lift, i) => ({ t: i * 500, points: pose(lift) })),
});

const ROUTINE = ["shoulder-band-lateral-raise", "shoulder-band-pull-apart", "neck-side-tilt"] as const;

function state(exerciseId: string): SessionState {
  return { phase: "active", exercises: [exerciseById(exerciseId)], exerciseIndex: 0, setIndex: 0, repsInSet: 0, metFormInSet: 0, repsOfSet: [], status: "waiting_for_start_position", cue: null };
}

const noop = () => {};
const screen = (exerciseId: string, motionFor: (id: string) => ReferenceMotion | null) =>
  renderToStaticMarkup(<SessionView state={state(exerciseId)} cheer={null} scorerNote={null} panel={null} onFinishSet={noop} onEndSession={noop} onRetry={noop} onBack={noop} motionFor={motionFor} />);
const referenceOf = (html: string) => {
  const from = html.indexOf('<section data-testid="reference"');
  return from < 0 ? "" : html.slice(from, html.indexOf("</section>", from));
};
const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

describe("the loop", () => {
  const figure = referenceFigure(motion("shoulder-band-lateral-raise"), [])!;

  it("shows each frame at its own time and starts again after the motion's duration", () => {
    expect(figure.durationMs).toBe(2000);
    expect([0, 499, 500, 1000, 1999].map((ms) => loopIndexAt(figure, ms))).toEqual([0, 0, 1, 2, 3]);
    expect([2000, 2600, 4100, 10_000 + 1600].map((ms) => loopIndexAt(figure, ms))).toEqual([0, 1, 0, 3]);
  });

  it("runs on the animation clock, shows a frame only when it changes, and stops when told to", () => {
    const ticks: ((now: number) => void)[] = [];
    const cancelled: number[] = [];
    const clock: AnimationClock = { request: (tick) => ticks.push(tick), cancel: (id) => void cancelled.push(id) };
    const shown: number[] = [];
    const stop = runLoop(figure, (i) => shown.push(i), clock);
    for (const now of [100, 300, 700, 1200, 1700, 2150, 2700]) ticks.at(-1)!(now);
    expect(shown).toEqual([1, 2, 3, 0, 1]);
    stop();
    expect(cancelled).toEqual([ticks.length]);
    ticks.at(-1)!(3000);
    expect(shown).toEqual([1, 2, 3, 0, 1]);
  });
});

describe("the skeleton is the camera panel's", () => {
  it("has the bones the camera panel draws: overlay.ts run on a recording canvas", () => {
    // Every landmark at its own place, so each drawn line tells which two points it joins.
    const landmarks = Array.from({ length: POSE_POINT_COUNT }, (_, i) => ({ x: (i + 1) / 100, y: (i + 1) / 50, visibility: 1 }));
    const indexAt = (x: number) => Math.round(x / 10) - 1; // The canvas is 1000 wide: x = (i + 1) * 10.
    const lines: [number, number][] = [];
    const dots: number[] = [];
    let from = -1;
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key) =>
        key === "moveTo" ? (x: number) => void (from = indexAt(x)) : key === "lineTo" ? (x: number) => void lines.push([from, indexAt(x)]) : key === "arc" ? (x: number) => void dots.push(indexAt(x)) : key in target ? target[key as string] : () => {},
      set: (target, key, value) => ((target[key as string] = value), true),
    });
    const canvas = { width: 1000, height: 1000, getContext: () => ctx } as unknown as HTMLCanvasElement;
    createOverlay(canvas).draw(landmarks, { accent: "x", highlight: [], minVisibility: 0.5 });
    expect(lines).toEqual(REFERENCE_BONES.map(([a, b]) => [POSE[a], POSE[b]]));
    expect(dots.sort((a, b) => a - b)).toEqual([...new Set(REFERENCE_BONES.flat())].map((name) => POSE[name]).sort((a, b) => a - b));
  });

  it("draws every bone as a line between the frame's points, and a dot on each of their ten points", () => {
    const frame = referenceFigure(motion("shoulder-band-lateral-raise"), [])!.frames[0];
    const at = (name: (typeof TRACE_POINTS)[number]) => pose(0)[TRACE_POINTS.indexOf(name)];
    expect(frame.skeleton.bones).toEqual(REFERENCE_BONES.map(([a, b]) => [at(a), at(b)]));
    expect(frame.skeleton.joints).toHaveLength(10);
    const html = referenceOf(screen("shoulder-band-lateral-raise", motion));
    expect(count(html, /<line data-bone=/g)).toBe(9);
    expect(count(html, /<circle data-joint=/g)).toBe(10);
    expect(html).toMatch(/<g data-layer="skeleton">/);
    expect(html).toMatch(/class="stroke-figure-skeleton"/);
    expect(html).toMatch(/class="fill-figure-joint"/);
  });
});

describe("the reference on the session screen", () => {
  it("is drawn mirrored, like the member's camera picture", () => {
    const html = referenceOf(screen("shoulder-band-pull-apart", motion));
    expect(html).toMatch(/<g data-layer="drawing" transform="matrix\(-1 0 0 1 1\.777\d* 0\)">/);
  });

  it("is labelled 'How to do it' and sits at the top of the right column; the exercise tracker is under it, the camera alone on the left (D-072, D-076)", () => {
    const html = screen("neck-side-tilt", motion);
    const reference = html.indexOf('<section data-testid="reference"');
    const card = html.indexOf('data-testid="exercise-card"');
    const cardEnd = html.indexOf("</div>", html.indexOf('data-testid="start-description"'));
    expect(reference).toBeGreaterThan(cardEnd);
    expect(card).toBeLessThan(reference);
    const at = (id: string) => html.indexOf(`data-testid="${id}"`);
    expect(at("camera-stage")).toBeLessThan(cardEnd);
    expect(at("rep-card")).toBeGreaterThan(reference);
    expect(referenceOf(html)).toContain(">How to do it</h3>");
    expect(referenceOf(html)).toContain('aria-label="How to do it"');
    expect(referenceOf(html)).toMatch(/<svg[^>]*class="aspect-video w-full rounded-card/);
  });

  it("the right column: the reference, the tracker, the set's buttons, then the reps (D-072, D-076, Jessica's choice)", () => {
    const html = screen("shoulder-band-lateral-raise", motion);
    const at = (id: string) => html.indexOf(`data-testid="${id}"`);
    expect(at("reference")).toBeGreaterThanOrEqual(0);
    expect(at("reference")).toBeLessThan(at("rep-card"));
    expect(at("rep-card")).toBeLessThan(at("finish-set"));
    expect(at("finish-set")).toBeLessThan(at("end-session"));
    expect(at("end-session")).toBeLessThan(at("rep-list"));
  });

  it("shows only the part of the frame the body uses over the loop, 16 by 9, mirrored with the drawing (D-072)", () => {
    for (const exerciseId of ROUTINE) {
      const real = referenceMotion(exerciseId)!;
      const figure = referenceFigure(real, [])!;
      const { view } = figure;
      expect(view.width / view.height).toBeCloseTo(16 / 9, 3);
      const seen = real.frames.flatMap((f) => f.points.filter((p) => p[0] >= 0 && p[1] >= 0));
      const top = Math.min(...seen.map((p) => p[1]));
      const bottom = Math.max(...seen.map((p) => p[1]));
      // Every point inside the view, and the body from its highest to its lowest point most of the view's height.
      for (const p of seen) expect(p[0] >= view.x && p[0] <= view.x + view.width && p[1] >= view.y && p[1] <= view.y + view.height, `${exerciseId} ${p}`).toBe(true);
      expect((bottom - top) / view.height, exerciseId).toBeGreaterThan(0.6);
      expect(view.height, exerciseId).toBeLessThan(1);
      const html = referenceOf(screen(exerciseId, () => real));
      const mirroredX = Math.round((figure.width - view.x - view.width) * 10000) / 10000;
      expect(html).toContain(`viewBox="${mirroredX} ${view.y} ${view.width} ${view.height}"`);
    }
  });

  for (const [exerciseId, lines] of [
    ["shoulder-band-lateral-raise", ["shoulders-in-first-frame", "shoulder-height-now"]],
    ["shoulder-band-pull-apart", ["shoulders-in-first-frame"]],
    ["neck-side-tilt", ["shoulders-in-first-frame"]],
  ] as const) {
    it(`${exerciseId}: the body, the skeleton and one dashed line per kind of guide (${lines.join(", ")}), nothing tinted`, () => {
      expect(guideLinesOf(exerciseById(exerciseId).checkpoints.map((c) => c.id))).toEqual(lines);
      const html = referenceOf(screen(exerciseId, motion));
      expect(count(html, /data-part="/g)).toBeGreaterThanOrEqual(8);
      expect(count(html, /<line data-bone=/g)).toBe(9);
      expect(count(html, /<line data-layer="guide"[^>]*stroke-dasharray="0.02 0.014"/g)).toBe(lines.length);
      expect(html).not.toContain("data-tinted");
      expect(html).not.toContain("figure-tint");
    });
  }

  it("the shoulders' line stays where the shoulders start; the shoulder-height line follows the frame", () => {
    const figure = referenceFigure(motion("shoulder-band-lateral-raise"), ["shrug", "range"])!;
    expect(figure.frames.map((f) => f.guides[0])).toEqual(figure.frames.map(() => figure.frames[0].guides[0]));
    expect(figure.frames.map((f) => f.guides[1][0][1])).toEqual(figure.frames.map(() => 0.45));
  });

  it("covers the three exercises of the routine", () => {
    expect(EXERCISES.map((e) => e.id).sort()).toEqual([...ROUTINE].sort());
  });

  it("draws nothing when the exercise has no motion, nor for a motion with no frame", () => {
    for (const exerciseId of ROUTINE) {
      const html = screen(exerciseId, () => null);
      expect(html).not.toContain('data-testid="reference"');
      expect(html).not.toContain("How to do it");
      expect(html).not.toContain("<svg");
      expect(referenceOf(screen(exerciseId, (id) => ({ ...motion(id), frames: [] })))).toBe("");
    }
  });

  it("with the scorer's motion (the screen's default): each routine exercise is drawn and moves; an exercise with no motion is not", () => {
    const plain = (exercise: Exercise) =>
      renderToStaticMarkup(<SessionView state={{ ...state(ROUTINE[0]), exercises: [exercise] }} cheer={null} scorerNote={null} panel={null} onFinishSet={noop} onEndSession={noop} onRetry={noop} onBack={noop} />);
    for (const exerciseId of ROUTINE) {
      const figure = referenceFigure(referenceMotion(exerciseId), exerciseById(exerciseId).checkpoints.map((c) => c.id))!;
      expect(figure.frames.length, exerciseId).toBeGreaterThan(30);
      expect(new Set(figure.frames.map((f) => JSON.stringify(f.skeleton))).size, exerciseId).toBeGreaterThan(10);
      const html = referenceOf(plain(exerciseById(exerciseId)));
      expect(count(html, /<line data-bone=/g), exerciseId).toBe(9);
      expect(count(html, /<line data-layer="guide"/g), exerciseId).toBe(guideLinesOf(exerciseById(exerciseId).checkpoints.map((c) => c.id)).length);
    }
    expect(referenceMotion("an-exercise-with-no-motion")).toBeNull();
    expect(plain({ ...exerciseById(ROUTINE[0]), id: "an-exercise-with-no-motion" })).not.toContain('data-testid="reference"');
  });

  it("STUB: the fake backend's exercise ids are read as the files' ids", () => {
    for (const [stubId, fileId] of [
      ["lateral-raise-band", "shoulder-band-lateral-raise"],
      ["band-pull-apart", "shoulder-band-pull-apart"],
      ["side-tilt", "neck-side-tilt"],
    ] as const)
      expect(referenceMotion(stubId)?.exerciseId).toBe(fileId);
    expect(referenceMotion("constructor")).toBeNull();
  });
});

describe("the review's findings", () => {
  it("reduced motion: one still frame, the rep's top, whatever the loop's index", () => {
    const made = referenceFigure(motion("shoulder-band-lateral-raise"), [])!;
    expect(made.stillIndex).toBe(2); // The made-up raise is highest at its third frame.
    expect([0, 1, 3].map((i) => frameToShow(made, i, true))).toEqual([2, 2, 2]);
    expect([0, 1, 3].map((i) => frameToShow(made, i, false))).toEqual([0, 1, 3]);
    expect(topIndexOf([{ points: pose(0) }, { points: pose(0) }])).toBe(0);
    for (const exerciseId of ROUTINE) {
      const real = referenceMotion(exerciseId)!;
      const top = topIndexOf(real.frames);
      expect(top, exerciseId).toBeGreaterThan(0);
      expect(top, exerciseId).toBeLessThan(real.frames.length - 1);
    }
    // The raise's top has the wrists highest of the loop.
    const raise = referenceMotion("shoulder-band-lateral-raise")!;
    const wrists = (f: { points: TracePoint[] }) => f.points[TRACE_POINTS.indexOf("leftWrist")][1] + f.points[TRACE_POINTS.indexOf("rightWrist")][1];
    expect(wrists(raise.frames[topIndexOf(raise.frames)])).toBeCloseTo(Math.min(...raise.frames.map(wrists)), 6);
  });

  it("the skeleton's lines and dots are the camera panel's sizes for the width shown: 3 px and a 5 px radius per 640 px", () => {
    for (const exerciseId of ROUTINE) {
      const figure = referenceFigure(referenceMotion(exerciseId), [])!;
      const html = referenceOf(screen(exerciseId, referenceMotion));
      const side = Math.max(figure.view.width, figure.view.height);
      const line = Number(html.match(/<line data-bone="0"[^>]*stroke-width="([^"]+)"/)![1]);
      const dot = Number(html.match(/<circle data-joint="0"[^>]*r="([^"]+)"/)![1]);
      expect(line / side, exerciseId).toBeCloseTo(3 / 640, 9);
      expect(dot / side, exerciseId).toBeCloseTo(5 / 640, 9);
    }
  });
});
