// The camera scorer with the browser and the model replaced by fakes: what it does when a frame
// throws, when a file does not load, and between two exercises.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RepResult, ScorerStatus } from '@/contract';
import { exerciseById } from '../exercises';
import { SETTINGS } from '../settings';
import { movement, raise, startHold, tilt } from '../testing/synthetic';
import type { Frame, HeadAngles, Landmark } from '../types';
import { createCameraScorer, forgetLoadedModel, type CameraDeps } from './cameraScorer';
import { frameError, loadError } from './errors';
import type { FaceModel, PoseModel } from './models';
import { frameLoop } from './source';

const lateralRaise = exerciseById('shoulder-band-lateral-raise');
const sideTilt = exerciseById('neck-side-tilt');
const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;

/** A browser and a model made of plain objects. The test feeds frames by calling `play`. */
function fakes(load?: () => Promise<PoseModel>, loadFace?: () => Promise<FaceModel>) {
  const state = {
    cameraStarts: 0,
    cameraStops: 0,
    loads: 0,
    faceLoads: 0,
    faceDetects: 0,
    stamps: [] as { pose: number; face: number | null }[],
    head: null as HeadAngles | null,
    timers: [] as { ms: number; fn: () => void; cancelled: boolean }[],
    tick: null as null | (() => void),
    clock: 0,
    next: null as Landmark[] | null | 'throw',
  };
  function model(): PoseModel {
    return {
      delegate: 'CPU',
      detect(_video, timestampMs) {
        if (state.next === 'throw') throw new Error('the graphics card lost its context');
        state.stamps.push({ pose: timestampMs, face: null });
        return state.next;
      },
      close() {},
    };
  }
  /** A face model that gives the frame's head tilt back as the matrix the real one would give. */
  function face(): FaceModel {
    return {
      delegate: 'CPU',
      detect(_video, timestampMs) {
        state.faceDetects += 1;
        state.stamps[state.stamps.length - 1].face = timestampMs;
        if (!state.head) return null;
        const angle = (state.head.tilt * Math.PI) / 180;
        return { matrix: [Math.cos(angle), Math.sin(angle), 0, 0, -Math.sin(angle), Math.cos(angle), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
      },
      close() {},
    };
  }
  const deps: CameraDeps = {
    startCamera: async () => {
      state.cameraStarts += 1;
      return () => {
        state.cameraStops += 1;
      };
    },
    startClip: async () => () => {},
    loadPose: () => {
      state.loads += 1;
      return load ? load() : Promise.resolve(model());
    },
    loadFace: () => {
      state.faceLoads += 1;
      return loadFace ? loadFace() : Promise.resolve(face());
    },
    frameLoop: (element, onFrame, options) =>
      frameLoop(element, onFrame, {
        ...options,
        schedule: (tick) => {
          state.tick = tick;
        },
        now: () => state.clock,
        ready: () => true,
      }),
    after: (ms, fn) => {
      const timer = { ms, fn, cancelled: false };
      state.timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  };
  /** Shows each frame to the scorer, at the frame's own time. `'throw'` makes that frame fail. */
  const play = (frames: (Frame | 'throw')[], stepMs = 33) => {
    for (const frame of frames) {
      state.clock = frame === 'throw' ? state.clock + stepMs : frame.t;
      state.next = frame === 'throw' ? 'throw' : frame.landmarks;
      state.head = frame === 'throw' ? null : (frame.head ?? null);
      const tick = state.tick;
      state.tick = null;
      tick?.();
    }
  };
  return { state, deps, play, model, face };
}

function listen() {
  const seen = { statuses: [] as ScorerStatus[], reps: [] as RepResult[], cues: [] as (string | null)[], errors: [] as Error[] };
  const on = {
    status: (s: ScorerStatus) => seen.statuses.push(s),
    rep: (r: RepResult) => seen.reps.push(r),
    cue: (c: { text: string } | null) => seen.cues.push(c?.text ?? null),
  };
  return { seen, on };
}

beforeEach(() => forgetLoadedModel());

describe('a frame that throws (finding 1)', () => {
  it('is skipped: the loop goes on and the reps are still counted', async () => {
    const { deps, play, state } = fakes();
    const { seen, on } = listen();
    const scorer = createCameraScorer({ video, deps, onError: (e) => seen.errors.push(e) });
    await scorer.start(lateralRaise, on);

    const frames = movement([startHold(), ...Array.from({ length: 6 }, () => raise()).flat()]);
    // Four frames fail one after the other, in the rest between the second and third raise, and one more later.
    const withFailures: (Frame | 'throw')[] = [...frames];
    const at = frames.findIndex((frame) => frame.t >= 1500 + 2 * 3600 - 300);
    withFailures.splice(at, 4, 'throw', 'throw', 'throw', 'throw');
    withFailures.splice(at + 200, 1, 'throw');
    play(withFailures);

    expect(seen.reps).toHaveLength(6);
    expect(seen.statuses).toEqual(['loading', 'waiting_for_start_position', 'counting']);
    expect(seen.errors).toEqual([]);
    expect(state.tick).not.toBeNull(); // the next frame is still asked for
    expect(scorer.frameRate()).toBeGreaterThan(25);
  });

  it('several in a row: the scorer says so instead of sitting on "Counting", and lets go of the camera', async () => {
    const { deps, play, state } = fakes();
    const { seen, on } = listen();
    const scorer = createCameraScorer({ video, deps, onError: (e) => seen.errors.push(e) });
    await scorer.start(lateralRaise, on);
    play(movement([startHold(), ...raise()]));
    expect(seen.statuses.at(-1)).toBe('counting');

    play(Array.from({ length: SETTINGS.maxFrameFailures }, () => 'throw' as const));

    // 'failed', not 'camera_refused': the scorer broke, the camera was not refused (D-048).
    expect(seen.statuses).toEqual(['loading', 'waiting_for_start_position', 'counting', 'failed']);
    expect(seen.errors).toHaveLength(1);
    expect(seen.errors[0]).toBeInstanceOf(Error);
    expect(seen.errors[0].message).toContain('failed several times in a row');
    expect(seen.errors[0].message).toContain('the graphics card lost its context');
    expect(state.cameraStops).toBe(1);
    expect(state.tick).toBeNull(); // the loop has stopped
    expect(seen.reps).toHaveLength(1); // what was counted before is kept
  });

  it('after "failed", start() again begins from nothing: the camera, new models, a new count', async () => {
    const { deps, play, state } = fakes();
    const first = listen();
    const closed: string[] = [];
    deps.loadPose = () => {
      state.loads += 1;
      const load = state.loads;
      return Promise.resolve({
        delegate: 'CPU' as const,
        detect: () => {
          if (state.next === 'throw') throw new Error('the graphics card lost its context');
          return state.next;
        },
        close: () => {
          closed.push(`pose model ${load}`);
        },
      });
    };
    const scorer = createCameraScorer({ video, deps, onError: (e) => first.seen.errors.push(e) });
    await scorer.start(lateralRaise, first.on);
    // One shrugged raise, so a cue is up, then the frames keep failing in the middle of the next raise.
    const frames = movement([startHold(), ...raise({ shrug: 0.6 }), ...raise()]);
    play(frames.filter((frame) => frame.t < 1500 + 3600 + 1200));
    expect(first.seen.reps).toHaveLength(1);
    expect(first.seen.cues.at(-1)).not.toBeNull();
    play(Array.from({ length: SETTINGS.maxFrameFailures }, () => 'throw' as const));
    expect(first.seen.statuses.at(-1)).toBe('failed');
    expect(state.cameraStops).toBe(1);
    expect(scorer.delegate()).toBeNull();
    await Promise.resolve();
    expect(closed).toEqual(['pose model 1']);

    // "Try again" on the session screen: stop(), then start() on the same exercise.
    scorer.stop();
    expect(state.timers.filter((timer) => !timer.cancelled)).toEqual([]); // no camera left on to release later
    const second = listen();
    await scorer.start(lateralRaise, second.on);
    expect(state.cameraStarts).toBe(2);
    expect(state.loads).toBe(2); // the model that failed is not used again
    expect(second.seen.statuses).toEqual(['loading']);

    // In the middle of a raise when it restarts: nothing is counted until the starting position is held again.
    state.clock = 0;
    play(movement([{ ms: 600, to: { armDeg: 8 } }], { from: { armDeg: 85 } }));
    expect(second.seen.statuses).toEqual(['loading', 'waiting_for_start_position']);
    expect(second.seen.reps).toEqual([]);

    play(movement([startHold(), ...raise(), ...raise()], { startT: 700 }));
    expect(second.seen.statuses).toEqual(['loading', 'waiting_for_start_position', 'counting']);
    // The count starts at 0 again, the reps are clean, and the cue of the first run is not sent again.
    expect(second.seen.reps.map((rep) => [rep.repIndex, rep.metForm])).toEqual([
      [0, true],
      [1, true],
    ]);
    expect(second.seen.cues).toEqual([null, null]);
    // Nothing more reached the first run's callbacks.
    expect(first.seen.statuses.at(-1)).toBe('failed');
    expect(first.seen.reps).toHaveLength(1);
    expect(first.seen.errors).toHaveLength(1);
    expect(closed).toEqual(['pose model 1']);
    expect(scorer.frameRate()).toBeGreaterThan(25);
  });

  it('after "failed" on the side tilt, both models are loaded again', async () => {
    const { deps, play, state } = fakes();
    const { seen, on } = listen();
    const scorer = createCameraScorer({ video, deps });
    await scorer.start(sideTilt, on);
    play(movement([startHold()]));
    play(Array.from({ length: SETTINGS.maxFrameFailures }, () => 'throw' as const));
    expect(seen.statuses.at(-1)).toBe('failed');
    expect([state.loads, state.faceLoads]).toEqual([1, 1]);

    const again = listen();
    await scorer.start(sideTilt, again.on);
    expect([state.loads, state.faceLoads, state.cameraStarts]).toEqual([2, 2, 2]);
    state.clock = 0;
    play(movement([startHold(), ...tilt({ toDeg: 35 })]));
    expect(again.seen.statuses).toEqual(['loading', 'waiting_for_start_position', 'counting']);
    expect(again.seen.reps).toHaveLength(1);
  });

  it('the camera being refused is still "camera_refused", never "failed"', async () => {
    const kit = fakes();
    kit.deps.startCamera = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    const { seen, on } = listen();
    await createCameraScorer({ video, deps: kit.deps }).start(lateralRaise, on);
    expect(seen.statuses).toEqual(['loading', 'camera_refused']);
  });
});

describe('a model or wasm file that does not load (finding 2)', () => {
  it('rejects with a plain Error, releases the camera, and works on a second try', async () => {
    // What the library rejects with when a script fails to load: the browser's Event, not an Error.
    const event = { type: 'error', toString: () => '[object Event]' };
    let attempt = 0;
    const kit = fakes(async () => {
      attempt += 1;
      if (attempt === 1) throw loadError('pose model', event);
      return kit.model();
    });
    const { seen, on } = listen();
    const scorer = createCameraScorer({ video, deps: kit.deps });

    const failure = await scorer.start(lateralRaise, on).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('The pose model could not be loaded. Check the connection and try again.');
    expect(String(failure)).not.toContain('[object');
    expect(seen.statuses).toEqual(['loading']);
    expect(kit.state.cameraStarts).toBe(1);
    expect(kit.state.cameraStops).toBe(1);

    await scorer.start(lateralRaise, on);
    expect(kit.state.loads).toBe(2);
    expect(kit.state.cameraStarts).toBe(2);
    kit.play(movement([startHold(), ...raise()]));
    expect(seen.statuses.at(-1)).toBe('counting');
    expect(seen.reps).toHaveLength(1);
  });

  it('turns whatever was thrown into a sentence', () => {
    expect(loadError('pose model', { type: 'error' }).message).toBe('The pose model could not be loaded. Check the connection and try again.');
    expect(loadError('face model', new Error('404')).message).toBe('The face model could not be loaded. (404) Check the connection and try again.');
    expect(frameError('boom').message).toContain('(boom)');
  });

  it('a raw rejection from a loader is still an Error for the caller', async () => {
    const kit = fakes(() => Promise.reject({ type: 'error' }));
    const scorer = createCameraScorer({ video, deps: kit.deps });
    const failure = await scorer.start(lateralRaise, listen().on).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain('could not be loaded');
  });
});

describe('the camera itself', () => {
  it('refused: the status says so and start() does not throw', async () => {
    const kit = fakes();
    kit.deps.startCamera = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    const { seen, on } = listen();
    await createCameraScorer({ video, deps: kit.deps }).start(lateralRaise, on);
    expect(seen.statuses).toEqual(['loading', 'camera_refused']);
    expect(kit.state.loads).toBe(0);
  });

  it('waits for its video element when the page gives it later', async () => {
    const kit = fakes();
    const { seen, on } = listen();
    const scorer = createCameraScorer({ deps: kit.deps });
    const started = scorer.start(lateralRaise, on);
    await Promise.resolve();
    expect(kit.state.cameraStarts).toBe(0);
    scorer.attach(video);
    await started;
    expect(kit.state.cameraStarts).toBe(1);
    kit.play(movement([startHold()]));
    expect(seen.statuses.at(-1)).toBe('counting');
  });

  it('stays on between two exercises, and is released if no exercise follows', async () => {
    const kit = fakes();
    const scorer = createCameraScorer({ video, deps: kit.deps });
    await scorer.start(lateralRaise, listen().on);
    scorer.stop();
    expect(kit.state.cameraStops).toBe(0);
    expect(kit.state.timers.at(-1)?.ms).toBe(SETTINGS.releaseCameraAfterMs);

    // The next exercise starts before the timer: the same camera goes on, and the timer is cancelled.
    await scorer.start(exerciseById('shoulder-band-pull-apart'), listen().on);
    expect(kit.state.cameraStarts).toBe(1);
    expect(kit.state.timers.at(-1)?.cancelled).toBe(true);

    // The last exercise stops and nothing follows: the timer turns the camera off.
    scorer.stop();
    const timer = kit.state.timers.at(-1);
    expect(timer?.cancelled).toBe(false);
    timer?.fn();
    expect(kit.state.cameraStops).toBe(1);

    // release() turns it off at once.
    await scorer.start(lateralRaise, listen().on);
    scorer.release();
    expect(kit.state.cameraStops).toBe(2);
  });
});

describe('the side tilt: the face model beside the pose model (task 3.3)', () => {
  const sixTilts = movement([startHold(), ...[35, -35, 35, -35, 35, -35].flatMap((toDeg) => tilt({ toDeg }))]);

  it('counts six tilts through the camera path, from the matrix the face model gives', async () => {
    const { deps, play, state } = fakes();
    const { seen, on } = listen();
    const scorer = createCameraScorer({ video, deps });
    await scorer.start(sideTilt, on);
    expect(state.loads).toBe(1);
    expect(state.faceLoads).toBe(1);
    play(sixTilts);

    expect(seen.statuses).toEqual(['loading', 'waiting_for_start_position', 'counting']);
    expect(seen.reps).toHaveLength(6);
    expect(seen.reps.map((rep) => rep.measurements.tiltSide)).toEqual([1, -1, 1, -1, 1, -1]);
    expect(seen.reps.every((rep) => rep.metForm)).toBe(true);
    // Both models saw every frame, with the same timestamp, always increasing.
    expect(state.faceDetects).toBe(sixTilts.length);
    expect(state.stamps.every((stamp, i) => stamp.face === stamp.pose && (i === 0 || stamp.pose > state.stamps[i - 1].pose))).toBe(true);
  });

  it('does not load or run the face model for an exercise read from the pose points alone', async () => {
    const { deps, play, state } = fakes();
    const { seen, on } = listen();
    await createCameraScorer({ video, deps }).start(lateralRaise, on);
    play(movement([startHold(), ...raise()]));
    expect(seen.reps).toHaveLength(1);
    expect(state.faceLoads).toBe(0);
    expect(state.faceDetects).toBe(0);
  });

  it('runs the face model only for the exercise that needs it, when one follows the other on the same camera', async () => {
    const { deps, play, state } = fakes();
    const scorer = createCameraScorer({ video, deps });
    await scorer.start(lateralRaise, listen().on);
    play(movement([startHold(), ...raise()]));
    expect(state.faceLoads).toBe(0);
    scorer.stop();

    const second = listen();
    await scorer.start(sideTilt, second.on);
    expect(state.cameraStarts).toBe(1);
    expect(state.faceLoads).toBe(1);
    // The arm raise before it left nothing behind: counting waits for the head upright, then counts the tilt.
    play(movement([startHold(), ...tilt({ toDeg: -35 })]));
    expect(second.seen.reps).toHaveLength(1);
    expect(second.seen.reps[0].measurements.tiltSide).toBe(-1);
    scorer.stop();

    const before = state.faceDetects;
    const third = listen();
    await scorer.start(lateralRaise, third.on);
    play(movement([startHold(), ...raise()]));
    expect(third.seen.reps).toHaveLength(1);
    expect(state.faceDetects).toBe(before);
    expect(state.faceLoads).toBe(1);
  });

  it('a face that is not found: the status says the person is not seen, and nothing is counted', async () => {
    const { deps, play } = fakes();
    const { seen, on } = listen();
    await createCameraScorer({ video, deps }).start(sideTilt, on);
    play(sixTilts.slice(0, 200).map((frame) => ({ ...frame, head: null })));
    expect(seen.statuses).toEqual(['loading', 'waiting_for_start_position', 'not_visible']);
    expect(seen.reps).toEqual([]);
  });

  it('a face model that does not load: start() rejects with a sentence, the camera is released, and a second try works', async () => {
    let attempt = 0;
    const kit = fakes(undefined, async () => {
      attempt += 1;
      if (attempt === 1) throw loadError('face model', { type: 'error' });
      return kit.face();
    });
    const { seen, on } = listen();
    const scorer = createCameraScorer({ video, deps: kit.deps });
    const failure = await scorer.start(sideTilt, on).catch((error: unknown) => error);
    expect((failure as Error).message).toBe('The face model could not be loaded. Check the connection and try again.');
    expect(kit.state.cameraStops).toBe(1);

    await scorer.start(sideTilt, on);
    expect(kit.state.faceLoads).toBe(2);
    kit.play(movement([startHold(), ...tilt()]));
    expect(seen.reps).toHaveLength(1);
  });
});

describe('the frame loop', () => {
  it('asks for the next frame whatever the frame did, and gives up only after failures in a row', () => {
    let tick: (() => void) | null = null;
    let calls = 0;
    const failures: unknown[] = [];
    const plan = ['ok', 'throw', 'throw', 'ok', 'throw', 'throw', 'throw', 'never'];
    frameLoop(
      video,
      () => {
        const what = plan[calls++];
        if (what === 'throw') throw new Error(`frame ${calls}`);
      },
      { maxFailures: 3, onFailure: (e) => failures.push(e), schedule: (t) => (tick = t), now: () => calls * 33, ready: () => true },
    );
    for (let i = 0; i < 10 && tick; i++) {
      const run: () => void = tick;
      tick = null;
      run();
    }
    // Two failures, a good frame resets the count, then three in a row end it.
    expect(calls).toBe(7);
    expect(failures).toHaveLength(1);
    expect((failures[0] as Error).message).toBe('frame 7');
    expect(tick).toBeNull();
  });
});
