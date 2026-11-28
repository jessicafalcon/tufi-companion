// Task 3.8, the scorer's part: the joint positions of a flagged rep, kept only with the opt-in
// (D-323). On made-up points; nobody was at the camera, and nothing here is sent anywhere.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { RepResult, Trace, type Exercise } from '@/contract';
import { forgetLoadedModel, type CameraDeps } from './camera/cameraScorer';
import type { PoseModel } from './camera/models';
import { frameLoop } from './camera/source';
import { exerciseById } from './exercises';
import { createCameraScorerModule, TRACE_BONES, TRACE_POINTS, traceLines, tracePointSeen } from './index';
import { createPipeline, type StepResult } from './pipeline';
import { SETTINGS, type ScorerSettings } from './settings';
import { testIds } from './testing/fixtures';
import { HANDS_FRONT, movement, pull, raise, seatedPose, startHold, SYNTHETIC_ASPECT, tilt, type PoseParams, type Segment } from './testing/synthetic';
import { createTraceRecorder, tracePoints } from './trace';
import { POSE, type Frame, type Landmark } from './types';

type Case = { exercise: Exercise; from?: Partial<PoseParams>; clean: () => Segment[]; faulted: () => Segment[] };
const CASES: [string, Case][] = [
  ['lateral raise', { exercise: exerciseById('shoulder-band-lateral-raise'), clean: () => raise(), faulted: () => raise({ shrug: 0.6 }) }],
  ['pull-apart', { exercise: exerciseById('shoulder-band-pull-apart'), from: HANDS_FRONT, clean: () => pull(), faulted: () => pull({ shrug: 0.6 }) }],
  ['side tilt', { exercise: exerciseById('neck-side-tilt'), clean: () => tilt(), faulted: () => tilt({ lift: { side: 'same', by: 0.2 } }) }],
];

/** Frames through a pipeline with the opt-in given; also how many trace frames were held after each step. */
function play(exercise: Exercise, frames: Frame[], traceOptIn?: () => boolean, settings: ScorerSettings = SETTINGS) {
  const pipeline = createPipeline(exercise, settings, { newId: testIds(), traceOptIn });
  const steps: StepResult[] = [];
  const held: number[] = [];
  for (const frame of frames) {
    steps.push(pipeline.step(frame));
    held.push(pipeline.traceFramesHeld());
  }
  return { steps, held, reps: steps.flatMap((s) => (s.rep ? [s.rep] : [])), discarded: steps.flatMap((s) => (s.discarded ? [s.discarded] : [])) };
}
const framesOf = (c: Case, segments: Segment[], fps = 30) => movement([startHold(), ...segments], { from: c.from, fps });
const on = () => true;
/** How many frames the rep had, from its own frame rate and length. */
const frameCount = (rep: RepResult) => Math.round((rep.measurements.fps * rep.durationMs) / 1000) + 1;

/** Every leaf of a value, with the keys on the way to it. */
function leaves(value: unknown, keys: Set<string> = new Set(), out: unknown[] = []): { out: unknown[]; keys: Set<string> } {
  if (Array.isArray(value)) for (const item of value) leaves(item, keys, out);
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      keys.add(key);
      leaves(item, keys, out);
    }
  } else out.push(value);
  return { out, keys };
}

describe('the settings', () => {
  it('keep at most one frame per 60 ms and at most 150 frames per rep', () => {
    expect(SETTINGS.traceMinFrameGapMs).toBe(60);
    expect(SETTINGS.traceMaxFrames).toBe(150);
    expect(SETTINGS.version).toBe('scorer-settings-10');
  });
});

describe.each(CASES)('%s', (_name, c) => {
  it('a rep with a fault, with the opt-in on, carries a trace: every second frame, 15 a second, eleven points each', () => {
    const { reps } = play(c.exercise, framesOf(c, [...c.clean(), ...c.faulted(), ...c.clean()]), on);
    expect(reps.map((rep) => rep.metForm)).toEqual([true, false, true]);
    expect(reps.map((rep) => 'trace' in rep)).toEqual([false, true, false]);

    const rep = reps[1];
    const trace = rep.trace!;
    expect(Trace.safeParse(trace).success).toBe(true);
    expect(RepResult.parse(rep).trace).toEqual(trace);
    expect(trace.frames).toHaveLength(Math.ceil(frameCount(rep) / 2));
    expect(trace.frames.length).toBeLessThanOrEqual(SETTINGS.traceMaxFrames);
    expect(trace.fps).toBeGreaterThan(14.9);
    expect(trace.fps).toBeLessThan(15.1);
    for (const frame of trace.frames) expect(frame.points).toHaveLength(11);
    // Times run from the rep's own beginning, upwards, and stay inside the rep.
    expect(trace.frames[0].t).toBe(0);
    for (let i = 1; i < trace.frames.length; i++) expect(trace.frames[i].t).toBeGreaterThan(trace.frames[i - 1].t);
    expect(trace.frames[trace.frames.length - 1].t).toBeLessThanOrEqual(rep.durationMs);
    expect(trace.frames[trace.frames.length - 1].t).toBeGreaterThan(rep.durationMs - 100);
  });

  it('the rest of the rep is the same with or without the trace', () => {
    const frames = framesOf(c, [...c.clean(), ...c.faulted(), ...c.clean()]);
    const withTrace = play(c.exercise, frames, on).reps;
    expect(withTrace.some((rep) => rep.trace !== undefined)).toBe(true);
    // `toEqual` takes a key that is undefined as a key that is not there.
    expect(withTrace.map((rep) => ({ ...rep, trace: undefined }))).toEqual(play(c.exercise, frames).reps);
  });

  it('with the opt-in off there is no trace key at all, and no frame is ever held', () => {
    const frames = framesOf(c, [...c.faulted(), ...c.clean(), ...c.faulted()]);
    const refusing = () => {
      throw new Error('the opt-in could not be read');
    };
    for (const optIn of [undefined, () => false, (() => 'yes') as unknown as () => boolean, (() => 1) as unknown as () => boolean, refusing]) {
      const { reps, held } = play(c.exercise, frames, optIn);
      expect(reps.map((rep) => rep.metForm)).toEqual([false, true, false]);
      for (const rep of reps) expect('trace' in rep).toBe(false);
      expect(Math.max(...held)).toBe(0);
    }
  });

  it('a rep without a fault carries no trace key, opt-in on, and its frames are dropped', () => {
    const { reps, held, steps } = play(c.exercise, framesOf(c, [...c.clean(), ...c.clean()]), on);
    expect(reps).toHaveLength(2);
    for (const rep of reps) expect('trace' in rep).toBe(false);
    expect(Math.max(...held)).toBeGreaterThan(10);
    for (const [i, step] of steps.entries()) if (step.rep) expect(held[i]).toBe(0);
  });

  it('memory does not grow across reps: nothing is held between reps, and each trace holds its own rep only', () => {
    const { reps, held, steps } = play(c.exercise, framesOf(c, Array.from({ length: 6 }, () => c.faulted()).flat()), on);
    expect(reps).toHaveLength(6);
    expect(Math.max(...held)).toBeLessThanOrEqual(SETTINGS.traceMaxFrames);
    for (const [i, step] of steps.entries()) if (!step.repActive) expect(held[i]).toBe(0);
    const counts = reps.map((rep) => rep.trace!.frames.length);
    for (const [i, rep] of reps.entries()) expect(counts[i]).toBe(Math.ceil(frameCount(rep) / 2));
    // The sixth is no longer than the first.
    expect(Math.abs(counts[5] - counts[0])).toBeLessThanOrEqual(1);
  });

  it('the opt-in switched off during the rep, or on during it: no trace', () => {
    const frames = framesOf(c, c.faulted());
    for (const [before, after] of [
      [true, false],
      [false, true],
    ]) {
      let answer = before;
      const pipeline = createPipeline(c.exercise, SETTINGS, { newId: testIds(), traceOptIn: () => answer });
      const reps: RepResult[] = [];
      for (const frame of frames) {
        const step = pipeline.step(frame);
        if (step.repActive) answer = after;
        if (step.rep) reps.push(step.rep);
      }
      expect(reps).toHaveLength(1);
      expect(reps[0].metForm).toBe(false);
      expect('trace' in reps[0]).toBe(false);
    }
  });

  it('holds nothing but finite numbers, whatever else the frames carry', () => {
    // Landmarks loaded with what must never leave: a picture as a data address, a blob, a canvas, an address.
    const loaded = framesOf(c, c.faulted()).map((frame, index) => ({
      ...frame,
      image: 'data:image/png;base64,iVBORw0KGgo=',
      landmarks:
        frame.landmarks?.map((p, i) => ({
          ...p,
          // Now and then a point that is not a number at all.
          ...(index % 7 === 0 && i === POSE.leftHip ? { x: Number.NaN } : {}),
          ...(index % 11 === 0 && i === POSE.rightHip ? { y: 'data:image/png;base64,AAAA' as unknown as number } : {}),
          image: 'data:image/png;base64,iVBORw0KGgo=',
          blob: new Blob(['x']),
          canvas: { toDataURL: () => 'data:image/png;base64,AAAA' },
          url: 'blob:http://localhost:3000/1234',
        })) ?? null,
    })) as Frame[];
    const { reps } = play(c.exercise, loaded, on);
    const trace = reps[0].trace!;
    const { out, keys } = leaves(trace);
    expect([...keys].sort()).toEqual(['fps', 'frames', 'points', 't']);
    expect(out.length).toBeGreaterThan(100);
    for (const leaf of out) expect(typeof leaf === 'number' && Number.isFinite(leaf)).toBe(true);
    const json = JSON.stringify(trace);
    expect(json).toMatch(/^[\][{}",:.\-0-9a-z]+$/);
    expect(json).not.toMatch(/data:|blob|http|image|canvas/);
    expect(JSON.parse(json)).toEqual(trace);
    // The points that were not numbers are written as not seen.
    expect(trace.frames.some((frame) => !tracePointSeen(frame.points[TRACE_POINTS.indexOf('leftHip')]))).toBe(true);
  });
});

describe('a discarded rep', () => {
  const lateralRaise = exerciseById('shoulder-band-lateral-raise');

  it('its frames are dropped: nothing held after it, no rep, and the next flagged rep has only its own frames', () => {
    // The first raise goes up in view, shrugged, then the points are lost until the arms are back down.
    const lost: Segment[] = [
      { ms: 1000, to: { armDeg: 85, shrug: 0.6 } },
      { ms: 400, to: { visibility: 0.2 } },
      { ms: 1500, to: { armDeg: 8, shrug: 0 } },
      { ms: 700, to: { visibility: 0.98 } },
    ];
    const frames = movement([startHold(), ...lost, ...raise({ shrug: 0.6 })]);
    const { reps, discarded, held, steps } = play(lateralRaise, frames, on);
    expect(discarded).toEqual(['low_visibility']);
    expect(reps).toHaveLength(1);
    const thrownAway = steps.findIndex((s) => s.discarded !== null);
    expect(held[thrownAway - 1]).toBeGreaterThan(0);
    expect(held[thrownAway]).toBe(0);
    expect(reps[0].trace!.frames).toHaveLength(Math.ceil(frameCount(reps[0]) / 2));
  });

  it('thrown away because the person left: the frames go with it', () => {
    const up = movement([startHold(), { ms: 1000, to: { armDeg: 85, shrug: 0.6 } }, { ms: 300, to: {} }]);
    const gone: Frame[] = Array.from({ length: 120 }, (_, i) => ({ t: up[up.length - 1].t + (i + 1) * 33, landmarks: null, aspect: SYNTHETIC_ASPECT }));
    const { reps, held, steps } = play(lateralRaise, [...up, ...gone], on);
    expect(reps).toHaveLength(0);
    expect(Math.max(...held)).toBeGreaterThan(0);
    expect(steps[steps.length - 1].status).toBe('not_visible');
    expect(held[held.length - 1]).toBe(0);
  });
});

describe('the size of a trace', () => {
  const sideTilt = exerciseById('neck-side-tilt');
  const c = CASES[2][1];

  it('a side tilt of about 6.5 s is under 100 frames and under 20,000 characters', () => {
    const { reps } = play(sideTilt, framesOf(c, c.faulted()), on);
    const trace = reps[0].trace!;
    expect(reps[0].durationMs).toBeGreaterThan(6000);
    expect(trace.frames.length).toBeLessThan(100);
    expect(JSON.stringify(trace).length).toBeLessThan(20000);
  });

  it('a very long hold is still at most 150 frames: every second one is dropped, the rate says so, and the whole rep is covered', () => {
    const { reps, held } = play(sideTilt, framesOf(c, tilt({ holdMs: 25000, lift: { side: 'same', by: 0.2 } })), on);
    const rep = reps[0];
    const trace = rep.trace!;
    expect(rep.durationMs).toBeGreaterThan(25000);
    expect(Math.max(...held)).toBeLessThanOrEqual(150);
    expect(trace.frames.length).toBeLessThanOrEqual(150);
    expect(trace.frames.length).toBeGreaterThan(75);
    // 15 a second halved twice: 26 s would be 390 frames, then 195, then under 150.
    expect(trace.fps).toBeGreaterThan(3.7);
    expect(trace.fps).toBeLessThan(3.8);
    expect(trace.frames[trace.frames.length - 1].t).toBeGreaterThan(rep.durationMs - 300);
    expect(JSON.stringify(trace).length).toBeLessThan(30000);
  });

  it('at 15 frames a second every frame is kept', () => {
    const { reps } = play(sideTilt, framesOf(c, c.faulted(), 15), on);
    expect(reps[0].trace!.frames).toHaveLength(frameCount(reps[0]));
    expect(reps[0].trace!.fps).toBeCloseTo(15, 0);
  });
});

describe('the points of a frame', () => {
  it('are the eleven upper-body points, in the stated order', () => {
    expect(TRACE_POINTS).toEqual(['nose', 'leftEar', 'rightEar', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip']);
    const landmarks: Landmark[] = Array.from({ length: 33 }, (_, i) => ({ x: i / 100, y: i / 50, visibility: 1 }));
    expect(tracePoints(landmarks, 1, 0.5)).toEqual(TRACE_POINTS.map((name) => [POSE[name] / 100, POSE[name] / 50]));
  });

  it('are in units of the picture\'s height, rounded to three decimals: x goes to 1.778 on a 16:9 picture', () => {
    const landmarks: Landmark[] = Array.from({ length: 33 }, () => ({ x: 1, y: 1, visibility: 1 }));
    landmarks[POSE.nose] = { x: 0.123456, y: 0.654321, visibility: 0.9 };
    const points = tracePoints(landmarks, 16 / 9, 0.5);
    expect(points[0]).toEqual([0.219, 0.654]);
    expect(points[1]).toEqual([1.778, 1]);
  });

  it('a point not seen, missing or not a number is [-1, -1]; a seen point just outside the picture is put on its edge', () => {
    const landmarks: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
    landmarks[POSE.leftHip] = { x: 0.4, y: 1.2, visibility: 0.2 };
    landmarks[POSE.rightHip] = { x: Number.POSITIVE_INFINITY, y: 0.5, visibility: 1 };
    landmarks[POSE.leftWrist] = { x: -0.03, y: 1.02, visibility: 0.9 };
    landmarks[POSE.rightWrist] = { x: 0.5, y: 0.5 };
    const points = tracePoints(landmarks, 2, 0.5);
    expect(points[TRACE_POINTS.indexOf('leftHip')]).toEqual([-1, -1]);
    expect(points[TRACE_POINTS.indexOf('rightHip')]).toEqual([-1, -1]);
    expect(points[TRACE_POINTS.indexOf('leftWrist')]).toEqual([0, 1]);
    // No visibility given (a clip without it): taken as seen.
    expect(points[TRACE_POINTS.indexOf('rightWrist')]).toEqual([1, 0.5]);
    expect(tracePoints([], 2, 0.5)).toEqual(Array.from({ length: 11 }, () => [-1, -1]));
    expect(tracePointSeen([-1, -1])).toBe(false);
    expect(tracePointSeen([0, 1])).toBe(true);
    expect(tracePointSeen(undefined)).toBe(false);
  });
});

describe('the lines of the stick figure, for the replay', () => {
  it('join points of the stated order: head, shoulders, both arms, the trunk', () => {
    const named = TRACE_BONES.map(([a, b]) => `${TRACE_POINTS[a]}-${TRACE_POINTS[b]}`);
    expect(named).toEqual([
      'leftEar-nose',
      'nose-rightEar',
      'leftShoulder-rightShoulder',
      'leftShoulder-leftElbow',
      'leftElbow-leftWrist',
      'rightShoulder-rightElbow',
      'rightElbow-rightWrist',
      'leftShoulder-leftHip',
      'rightShoulder-rightHip',
      'leftHip-rightHip',
    ]);
    for (const [a, b] of TRACE_BONES) for (const i of [a, b]) expect(Number.isInteger(i) && i >= 0 && i < TRACE_POINTS.length).toBe(true);
  });

  it('gives ten lines for a person seen whole, and leaves out the lines to a point that was not seen', () => {
    const points = tracePoints(seatedPose(), SYNTHETIC_ASPECT, 0.5);
    const lines = traceLines(points);
    expect(lines).toHaveLength(10);
    expect(lines[2]).toEqual([points[3], points[4]]);
    const noLeftWrist = points.map((p, i) => (i === TRACE_POINTS.indexOf('leftWrist') ? ([-1, -1] as [number, number]) : p));
    expect(traceLines(noLeftWrist)).toHaveLength(9);
    expect(traceLines([])).toEqual([]);
  });
});

describe('the recorder', () => {
  it('too little to replay gives no trace', () => {
    const recorder = createTraceRecorder(1000, SETTINGS);
    expect(recorder.finish()).toBeNull();
    recorder.add(1000, seatedPose(), 1, 0.5);
    expect(recorder.finish()).toBeNull();
    recorder.add(1010, seatedPose(), 1, 0.5); // too soon after the first: not kept
    expect(recorder.count()).toBe(1);
    recorder.add(1100, seatedPose(), 1, 0.5);
    expect(recorder.finish()).toMatchObject({ fps: 10 });
  });
});

describe('the code that builds a trace', () => {
  it('reads landmarks and nothing of the browser: no canvas, picture, blob or address', () => {
    const source = readFileSync(resolve(__dirname, 'trace.ts'), 'utf8');
    const code = source
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
      .join('\n');
    expect(code).not.toMatch(/canvas|imagedata|bitmap|blob|dataurl|objecturl|video|fetch|document|window|navigator/i);
    expect([...code.matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort()).toEqual(['./types', '@/contract']);
    expect(code).toMatch(/import type \{ Trace \} from '@\/contract'/);
  });
});

describe('through the module the session screen mounts', () => {
  const lateralRaise = exerciseById('shoulder-band-lateral-raise');
  const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;

  beforeEach(() => forgetLoadedModel());

  async function session(options: Parameters<typeof createCameraScorerModule>[0]) {
    let tick: (() => void) | null = null;
    let clock = 0;
    let landmarks: Landmark[] | null = null;
    const model: PoseModel = { delegate: 'CPU', detect: () => landmarks, close() {} };
    const deps: Partial<CameraDeps> = {
      startCamera: async () => () => {},
      loadPose: async () => model,
      frameLoop: (element, onFrame, loop) => frameLoop(element, onFrame, { ...loop, schedule: (t) => (tick = t), now: () => clock, ready: () => true }),
      after: () => () => {},
    };
    const mounted = createCameraScorerModule({ ...options, deps });
    mounted.__attachForTests(video);
    const reps: RepResult[] = [];
    await mounted.scorer.start(lateralRaise, { status: () => {}, cue: () => {}, rep: (rep) => reps.push(rep) });
    for (const frame of movement([startHold(), ...raise({ shrug: 0.6 }), ...raise()])) {
      clock = frame.t;
      landmarks = frame.landmarks;
      const run = tick as (() => void) | null;
      tick = null;
      run?.();
    }
    mounted.scorer.stop();
    return reps;
  }

  it('without the option, or with it false, no rep carries a trace', async () => {
    for (const options of [{}, { traceOptIn: false }, { traceOptIn: () => false }]) {
      const reps = await session(options);
      expect(reps.map((rep) => rep.metForm)).toEqual([false, true]);
      for (const rep of reps) expect('trace' in rep).toBe(false);
      forgetLoadedModel();
    }
  });

  it('with `traceOptIn: true`, or a function saying so, the flagged rep carries its trace and the clean one none', async () => {
    for (const options of [{ traceOptIn: true }, { traceOptIn: () => true }]) {
      const reps = await session(options);
      expect(reps.map((rep) => 'trace' in rep)).toEqual([true, false]);
      expect(RepResult.safeParse(reps[0]).success).toBe(true);
      // The camera's picture is 1280 by 720: x is in units of its height, so it can pass 1.
      const xs = reps[0].trace!.frames.flatMap((frame) => frame.points.map((p) => p[0]));
      expect(Math.max(...xs)).toBeGreaterThan(1);
      expect(Math.max(...xs)).toBeLessThanOrEqual(1.778);
      forgetLoadedModel();
    }
  });
});
