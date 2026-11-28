// The camera scorer as the session screen will mount it (D-203), with the browser and model faked.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RepResult, Scorer, ScorerStatus } from '@/contract';
import { forgetLoadedModel, type CameraDeps } from './camera/cameraScorer';
import type { PoseModel } from './camera/models';
import { frameLoop } from './camera/source';
import { exerciseById } from './exercises';
import { createCameraScorerModule } from './index';
import { movement, raise, startHold } from './testing/synthetic';
import type { Frame, Landmark } from './types';

const lateralRaise = exerciseById('shoulder-band-lateral-raise');

function setup(loadPose?: () => Promise<PoseModel>) {
  let tick: (() => void) | null = null;
  let clock = 0;
  let landmarks: Landmark[] | null = null;
  let cameraStops = 0;
  const model: PoseModel = { delegate: 'CPU', detect: () => landmarks, close() {} };
  const deps: Partial<CameraDeps> = {
    startCamera: async () => () => {
      cameraStops += 1;
    },
    loadPose: loadPose ?? (async () => model),
    frameLoop: (element, onFrame, options) => frameLoop(element, onFrame, { ...options, schedule: (t) => (tick = t), now: () => clock, ready: () => true }),
    after: () => () => {},
  };
  const play = (frames: Frame[]) => {
    for (const frame of frames) {
      clock = frame.t;
      landmarks = frame.landmarks;
      const run = tick;
      tick = null;
      run?.();
    }
  };
  return { deps, play, stops: () => cameraStops, landmarks: () => landmarks };
}

const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;
/** The module's camera scorer gets its video element from the Panel. Here the test hands it over. */
const attach = (scorer: Scorer) => (scorer as unknown as { attach?: unknown }).attach;

beforeEach(() => forgetLoadedModel());

describe('the module the session screen mounts', () => {
  it('has the three things the session screen needs, and can be made and drawn with no browser', () => {
    const mounted = createCameraScorerModule();
    expect(mounted.kind).toBe('camera');
    expect(typeof mounted.scorer.start).toBe('function');
    expect(typeof mounted.scorer.stop).toBe('function');
    expect(mounted.frameRate()).toBeNull();
    expect(attach(mounted.scorer)).toBeUndefined(); // only the contract's Scorer is handed out
    const html = renderToStaticMarkup(<mounted.Panel />);
    expect(html).toContain('data-testid="camera-panel"');
    expect(html).toContain('<video');
    expect(html).toContain('<canvas');
    expect(html).not.toContain('camera-next');
  });

  it('shows what comes next as soon as an exercise is started, and waits for the page to give it the picture', async () => {
    const { deps } = setup();
    const mounted = createCameraScorerModule({ deps });
    const statuses: ScorerStatus[] = [];
    void mounted.scorer.start(lateralRaise, { status: (s) => statuses.push(s), rep: () => {}, cue: () => {} });
    await Promise.resolve();
    expect(statuses).toEqual(['loading']);
    const html = renderToStaticMarkup(<mounted.Panel />);
    expect(html).toContain('Next: Lateral raise with a band');
    expect(html).toContain('elastic band');
    expect(html).toContain('arms down by your sides');
    mounted.scorer.stop();
  });

  it('shows a load failure as a sentence in the panel, and rejects for the session screen to catch', async () => {
    const { deps } = setup(() => Promise.reject(new Error('The pose model could not be loaded. Check the connection and try again.')));
    // A scorer with its video already there, as after the Panel has rendered.
    const mounted = createCameraScorerModule({ deps });
    const withVideo = renderWith(mounted, video);
    const failure = await withVideo.start().catch((error: unknown) => error);
    expect((failure as Error).message).toBe('The pose model could not be loaded. Check the connection and try again.');
    const html = renderToStaticMarkup(<mounted.Panel />);
    expect(html).toContain('camera-error');
    expect(html).toContain('could not be loaded');
  });

  it('counts through the module, gives the frame rate for the set, and clears the "next" line once counting', async () => {
    const kit = setup();
    const mounted = createCameraScorerModule({ deps: kit.deps });
    const reps: RepResult[] = [];
    const withVideo = renderWith(mounted, video);
    await withVideo.start((rep) => reps.push(rep));
    kit.play(movement([startHold(700)]));
    expect(renderToStaticMarkup(<mounted.Panel />)).toMatch(/width:\d0%/);
    kit.play(movement([startHold(), ...raise(), ...raise()], { startT: 800 }));
    expect(reps).toHaveLength(2);
    expect(renderToStaticMarkup(<mounted.Panel />)).not.toContain('camera-next');
    mounted.scorer.stop();
    expect(mounted.frameRate()).toBeGreaterThan(25);
    expect(mounted.frameRate()).toBeLessThan(35);
  });

  it('frames that keep failing: the status "failed", and "Try again" as the session screen does it starts clean (D-048, D-211)', async () => {
    // A model that throws on every frame until it is told to work, as a lost graphics context would.
    let broken = false;
    let loads = 0;
    const kit = setup(async () => {
      loads += 1;
      const mine = loads;
      return { delegate: 'CPU', close() {}, detect: () => (broken && mine === 1 ? raiseError() : kit.landmarks()) };
    });
    const mounted = createCameraScorerModule({ deps: kit.deps });
    const statuses: ScorerStatus[] = [];
    const reps: RepResult[] = [];
    // The session screen stops the scorer as soon as it hears 'failed' (sessionRunner.ts, scorerStalled).
    const on = {
      status: (s: ScorerStatus) => {
        statuses.push(s);
        if (s === 'failed') mounted.scorer.stop();
      },
      rep: (rep: RepResult) => reps.push(rep),
      cue: () => {},
    };
    const started = mounted.scorer.start(lateralRaise, on);
    mounted.__attachForTests(video);
    await started;
    kit.play(movement([startHold(), ...raise()]));
    expect(reps).toHaveLength(1);

    broken = true;
    kit.play(movement([{ ms: 400, to: {} }], { startT: 6000 }));
    expect(statuses).toEqual(['loading', 'waiting_for_start_position', 'counting', 'failed']);
    expect(kit.stops()).toBe(1);
    // The panel shows no sentence of the scorer's own once the screen has stopped it, and no "next" line.
    const stalled = renderToStaticMarkup(<mounted.Panel />);
    expect(stalled).not.toContain('camera-error');
    expect(stalled).not.toContain('camera-next');

    // "Try again": start() on the same exercise, with the same callbacks.
    await mounted.scorer.start(lateralRaise, on);
    expect(loads).toBe(2);
    expect(renderToStaticMarkup(<mounted.Panel />)).toContain('Next: Lateral raise with a band');
    kit.play(movement([startHold(), ...raise(), ...raise()], { startT: 7000 }));
    expect(statuses).toEqual(['loading', 'waiting_for_start_position', 'counting', 'failed', 'loading', 'waiting_for_start_position', 'counting']);
    expect(reps.map((rep) => rep.repIndex)).toEqual([0, 0, 1]);
    expect(renderToStaticMarkup(<mounted.Panel />)).not.toContain('camera-error');
  });
});

function raiseError(): never {
  throw new Error('the graphics card lost its context');
}

/** Stands in for the Panel's effect, which hands the video element to the scorer once it is on the page. */
function renderWith(mounted: ReturnType<typeof createCameraScorerModule>, element: HTMLVideoElement) {
  return {
    async start(onRep: (rep: RepResult) => void = () => {}) {
      const started = mounted.scorer.start(lateralRaise, { status: () => {}, rep: onRep, cue: () => {} });
      mounted.__attachForTests(element);
      return started;
    },
  };
}
