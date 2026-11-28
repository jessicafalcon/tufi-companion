// Task 3.6: no rep is counted between exercises.
// The camera scorer is driven as the session screen drives it: stop() when a set ends, then
// start() with the next exercise. The browser and the model are fakes; the frames are synthetic.
import { beforeEach, describe, expect, it } from 'vitest';
import type { Exercise, RepResult, ScorerStatus } from '@/contract';
import { createCameraScorer, forgetLoadedModel, type CameraDeps } from './camera/cameraScorer';
import type { PoseModel } from './camera/models';
import { frameLoop } from './camera/source';
import { exerciseById } from './exercises';
import { run } from './testing/fixtures';
import { HANDS_FRONT, movement, pull, raise, startHold, type Segment } from './testing/synthetic';
import { waitingView } from './transition';
import type { Frame, Landmark } from './types';

const lateralRaise = exerciseById('shoulder-band-lateral-raise');
const pullApart = exerciseById('shoulder-band-pull-apart');
const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;

/** A session screen in miniature: one camera scorer, the exercises in order, a set ends at its target. */
function routine(exercises: Exercise[]) {
  let tick: (() => void) | null = null;
  let clock = 0;
  let landmarks: Landmark[] | null = null;
  const model: PoseModel = { delegate: 'CPU', detect: () => landmarks, close() {} };
  const deps: Partial<CameraDeps> = {
    startCamera: async () => () => {},
    loadPose: async () => model,
    frameLoop: (element, onFrame, options) => frameLoop(element, onFrame, { ...options, schedule: (t) => (tick = t), now: () => clock, ready: () => true }),
    after: () => () => {},
  };
  const scorer = createCameraScorer({ video, deps });
  const log: { exercise: string; event: string; t: number }[] = [];
  const reps: Record<string, RepResult[]> = {};
  let index = -1;
  let pending: Promise<void> = Promise.resolve();

  const next = () => {
    index += 1;
    const exercise = exercises[index];
    if (!exercise) return;
    reps[exercise.id] = [];
    pending = scorer.start(exercise, {
      status: (status: ScorerStatus) => log.push({ exercise: exercise.id, event: status, t: clock }),
      cue: () => {},
      rep: (rep) => {
        reps[exercise.id].push(rep);
        log.push({ exercise: exercise.id, event: 'rep', t: clock });
        if (reps[exercise.id].length >= exercise.target.reps) {
          // The set is over: the screen stops the scorer, saves the set, then starts the next exercise.
          scorer.stop();
          next();
        }
      },
    });
  };

  return {
    reps,
    log,
    async play(frames: Frame[]) {
      next();
      for (const frame of frames) {
        await pending;
        clock = frame.t;
        landmarks = frame.landmarks;
        const run = tick;
        tick = null;
        run?.();
      }
    },
  };
}

const sixRaises = (): Segment[] => Array.from({ length: 6 }, () => raise()).flat();
const sixPulls = (): Segment[] => Array.from({ length: 6 }, () => pull()).flat();

// After the raises: sit a moment, bring the band up with the hands wide, stretch and fumble it,
// drop the hands to the lap, lift the arms out once as if stretching, then take the band up again.
const pickingUpTheBand: Segment[] = [
  { ms: 1500, to: {} },
  { ms: 400, to: { handSpread: 2.8 } },
  { ms: 300, to: { handSpread: 1.2 } },
  { ms: 300, to: { handSpread: 3.0 } },
  { ms: 300, to: { handSpread: 0.8 } },
  { ms: 300, to: { handSpread: 2.6 } },
  { ms: 800, to: { handSpread: 0 } },
  { ms: 700, to: { armDeg: 80 } },
  { ms: 700, to: { armDeg: 8 } },
  { ms: 600, to: {} },
];

// After the pull-aparts: drop the band, shake the arms out wide twice without resting, then settle.
const puttingDownTheBand: Segment[] = [
  { ms: 300, to: { handSpread: 0, armDeg: 30 } },
  { ms: 500, to: { armDeg: 75 } },
  { ms: 400, to: { armDeg: 20 } },
  { ms: 400, to: { armDeg: 70 } },
  { ms: 500, to: { armDeg: 8 } },
  { ms: 600, to: {} },
  { ms: 300, to: { armDeg: 40 } },
  { ms: 300, to: { armDeg: 8 } },
];

describe('between two exercises', () => {
  beforeEach(() => forgetLoadedModel());

  it('lateral raise, then picking up the band, then pull-apart: six and six, and nothing in between', async () => {
    const frames = movement([startHold(), ...sixRaises(), ...pickingUpTheBand, { ms: 300, to: HANDS_FRONT }, startHold(), ...sixPulls()]);
    const session = routine([lateralRaise, pullApart]);
    await session.play(frames);

    expect(session.reps[lateralRaise.id]).toHaveLength(6);
    expect(session.reps[pullApart.id]).toHaveLength(6);

    // The second exercise waits for its own starting position all through the fumbling.
    const second = session.log.filter((entry) => entry.exercise === pullApart.id);
    expect(second.map((entry) => entry.event).slice(0, 4)).toEqual(['loading', 'waiting_for_start_position', 'counting', 'rep']);
    const sixthRaiseAt = session.log.filter((entry) => entry.exercise === lateralRaise.id && entry.event === 'rep')[5].t;
    const fumblingMs = pickingUpTheBand.reduce((sum, segment) => sum + segment.ms, 0);
    const countingAt = second.find((entry) => entry.event === 'counting')?.t ?? 0;
    expect(countingAt - sixthRaiseAt).toBeGreaterThan(fumblingMs);
    expect(session.log.filter((entry) => entry.event === 'rep' && entry.t > sixthRaiseAt && entry.t < countingAt)).toEqual([]);
  });

  it('pull-apart, then putting down the band, then lateral raise: six and six, and nothing in between', async () => {
    const frames = movement([startHold(), ...sixPulls(), ...puttingDownTheBand, startHold(), ...sixRaises()], { from: HANDS_FRONT });
    const session = routine([pullApart, lateralRaise]);
    await session.play(frames);
    expect(session.reps[pullApart.id]).toHaveLength(6);
    expect(session.reps[lateralRaise.id]).toHaveLength(6);
    const second = session.log.filter((entry) => entry.exercise === lateralRaise.id).map((entry) => entry.event);
    expect(second.slice(0, 4)).toEqual(['loading', 'waiting_for_start_position', 'counting', 'rep']);
  });

  it('gives every rep the id and version of the exercise it was counted for', async () => {
    const frames = movement([startHold(), ...sixRaises(), ...pickingUpTheBand, { ms: 300, to: HANDS_FRONT }, startHold(), ...sixPulls()]);
    const session = routine([lateralRaise, pullApart]);
    await session.play(frames);
    expect(new Set(session.reps[lateralRaise.id].map((rep) => `${rep.exerciseId} ${rep.exerciseVersion}`))).toEqual(new Set(['shoulder-band-lateral-raise lateral-raise-2']));
    expect(new Set(session.reps[pullApart.id].map((rep) => `${rep.exerciseId} ${rep.exerciseVersion}`))).toEqual(new Set(['shoulder-band-pull-apart pull-apart-4']));
  });

  it('counts nothing from the arm movement alone, for either exercise', () => {
    expect(run(pullApart, movement(pickingUpTheBand)).reps).toEqual([]);
    expect(run(lateralRaise, movement(puttingDownTheBand, { from: HANDS_FRONT })).reps).toEqual([]);
  });

  it('limit: once the arms have hung still for a second, lifting both to the side is a lateral raise to the camera', () => {
    const stretch: Segment[] = [startHold(1200), { ms: 800, to: { armDeg: 80 } }, { ms: 800, to: { armDeg: 8 } }, { ms: 400, to: {} }];
    expect(run(lateralRaise, movement(stretch)).reps).toHaveLength(1);
  });
});

describe('what is shown while waiting', () => {
  it('names the next exercise, how to begin, what is needed, and how far the hold has got', () => {
    expect(waitingView(pullApart, 0)).toEqual({
      title: 'Next: Band pull-apart',
      instruction: pullApart.start.description,
      equipment: 'elastic band',
      held: 0,
    });
    expect(waitingView(pullApart, 500).held).toBe(0.5);
    expect(waitingView(pullApart, 5000).held).toBe(1);
    expect(waitingView(exerciseById('neck-side-tilt'), 0).equipment).toBeNull();
  });
});
