import { describe, expect, it } from 'vitest';
import { RepResult, type ScorerStatus } from '@/contract';
import { chooseCue } from './cue';
import { judgeRep } from '@/domain/judge';
import { createSession } from './session';
import { run, TEST_RAISE, testIds } from './testing/fixtures';
import { movement, nobody, raise, startHold, type Segment } from './testing/synthetic';

const six = (): Segment[] => [startHold(), ...Array.from({ length: 6 }, () => raise()).flat()];

describe('rep counting', () => {
  it('counts six raises as six reps', () => {
    const { reps, discarded, last } = run(TEST_RAISE, movement(six()));
    expect(reps).toHaveLength(6);
    expect(discarded).toHaveLength(0);
    expect(last.counted).toBe(6);
    expect(reps.map((rep) => rep.repIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('counts the same six at 15 frames a second', () => {
    expect(run(TEST_RAISE, movement(six(), { fps: 15 })).reps).toHaveLength(6);
  });

  it('gives each rep the shape the contract asks for', () => {
    const { reps } = run(TEST_RAISE, movement(six()));
    for (const rep of reps) expect(RepResult.safeParse(rep).success).toBe(true);
    const [first] = reps;
    expect(first.exerciseId).toBe('test-raise');
    expect(first.exerciseVersion).toBe('test-raise-1');
    expect(first.setIndex).toBe(0);
    expect(first.trace).toBeUndefined();
    expect(first.measurements.armRaiseDegPeak).toBeGreaterThan(80);
    expect(first.measurements.armRaiseDegPeak).toBeLessThanOrEqual(85);
    expect(first.measurements.fps).toBeGreaterThan(28);
    expect(first.measurements.fps).toBeLessThan(32);
    expect(new Set(reps.map((rep) => rep.repId)).size).toBe(6);
  });

  it('counts nothing until the starting position has been held', () => {
    // The recording begins with the arms already up, and they never rest at the sides for a second.
    const upDown: Segment[] = [
      { ms: 600, to: { armDeg: 8 } },
      { ms: 600, to: { armDeg: 85 } },
      { ms: 600, to: { armDeg: 8 } },
      { ms: 600, to: { armDeg: 85 } },
      { ms: 600, to: { armDeg: 8 } },
    ];
    const frames = movement(upDown, { from: { armDeg: 85 } });
    const { reps, steps } = run(TEST_RAISE, frames);
    expect(steps[0].status).toBe('waiting_for_start_position');
    expect(reps).toHaveLength(0);
  });

  it('starts counting only after the hold, and reports how long it has been held', () => {
    const { steps } = run(TEST_RAISE, movement([startHold(1500)]));
    const firstCounting = steps.find((s) => s.status === 'counting');
    expect(firstCounting?.t).toBeGreaterThanOrEqual(1000);
    expect(firstCounting?.t).toBeLessThan(1100);
    expect(steps[15].startHeldMs).toBeCloseTo(500, 0);
  });

  it('does not count a wobble around the enter level as extra reps', () => {
    const wobble: Segment[] = [
      startHold(),
      { ms: 800, to: { armDeg: 52 } },
      { ms: 200, to: { armDeg: 46 } },
      { ms: 200, to: { armDeg: 53 } },
      { ms: 200, to: { armDeg: 45 } },
      { ms: 600, to: { armDeg: 85 } },
      { ms: 1200, to: { armDeg: 8 } },
      { ms: 500, to: {} },
    ];
    expect(run(TEST_RAISE, movement(wobble)).reps).toHaveLength(1);
  });

  it('does not count a raise that never comes back down', () => {
    const { reps, last } = run(TEST_RAISE, movement([startHold(), { ms: 1000, to: { armDeg: 85 } }, { ms: 1000, to: {} }]));
    expect(reps).toHaveLength(0);
    expect(last.repActive).toBe(true);
  });

  it('does not count a small lift that stays under the enter level', () => {
    const small: Segment[] = [startHold(), { ms: 800, to: { armDeg: 40 } }, { ms: 800, to: { armDeg: 8 } }, { ms: 400, to: {} }];
    expect(run(TEST_RAISE, movement(small)).reps).toHaveLength(0);
  });
});

describe('visibility', () => {
  it('discards a rep whose points were poorly seen, and keeps the others', () => {
    // The second raise goes up in view, then the points are lost until the arms are back down.
    const lost: Segment[] = [
      { ms: 1000, to: { armDeg: 85 } },
      { ms: 400, to: { visibility: 0.2 } },
      { ms: 1500, to: { armDeg: 8 } },
      { ms: 700, to: { visibility: 0.98 } },
    ];
    const frames = movement([startHold(), ...raise(), ...lost, ...raise()]);
    const { reps, discarded, last } = run(TEST_RAISE, frames);
    expect(reps).toHaveLength(2);
    expect(discarded).toEqual(['low_visibility']);
    expect(last.counted).toBe(2);
    expect(reps.map((rep) => rep.repIndex)).toEqual([0, 1]);
  });

  it('keeps a rep when the hands alone leave the picture, without the wrist measurement', () => {
    const all = movement([startHold(), { ms: 1000, to: { armDeg: 85 } }, { ms: 400, to: {} }, { ms: 1500, to: { armDeg: 8 } }, { ms: 500, to: {} }], {
      from: { wristVisibility: 0.1 },
    });
    const { reps } = run(TEST_RAISE, all);
    expect(reps).toHaveLength(1);
    expect(reps[0].measurements.wristRaiseDegPeak).toBeUndefined();
    expect(reps[0].metForm).toBe(true);
  });

  it('reports not visible after half a second with nobody, and waits for the start again after three', () => {
    const before = movement([startHold(), ...raise()]);
    const gap = nobody(4000, { startT: before[before.length - 1].t + 33 });
    const afterStart = gap[gap.length - 1].t + 33;
    // Back in the picture with the arms already rising: this must not count.
    const straightUp = movement([{ ms: 800, to: { armDeg: 85 } }, { ms: 1200, to: { armDeg: 8 } }, { ms: 300, to: {} }], { startT: afterStart, from: { armDeg: 40 } });
    const { steps, reps } = run(TEST_RAISE, [...before, ...gap, ...straightUp]);

    const gapSteps = steps.slice(before.length, before.length + gap.length);
    expect(gapSteps[5].status).toBe('counting');
    expect(gapSteps[20].status).toBe('not_visible');
    expect(reps).toHaveLength(1);
    expect(steps[steps.length - 1].status).toBe('waiting_for_start_position');
  });

  it('keeps counting through a short blink of the model', () => {
    const before = movement([startHold(), ...raise()]);
    const blink = nobody(200, { startT: before[before.length - 1].t + 33 });
    const after = movement(raise(), { startT: blink[blink.length - 1].t + 33 });
    const { reps, steps } = run(TEST_RAISE, [...before, ...blink, ...after]);
    expect(reps).toHaveLength(2);
    expect(steps.some((s) => s.status === 'not_visible')).toBe(false);
  });
});

describe('judging and the cue', () => {
  it('flags a raise above shoulder height and gives the cue of that row', () => {
    const frames = movement([startHold(), ...raise(), ...raise({ peakDeg: 125 }), ...raise()]);
    const { reps, cues } = run(TEST_RAISE, frames);
    expect(reps.map((rep) => rep.metForm)).toEqual([true, false, true]);
    expect(reps[1].faults).toHaveLength(1);
    expect(reps[1].faults[0]).toMatchObject({ checkpointId: 'range', threshold: 100 });
    expect(reps[1].faults[0].offBy).toBeGreaterThan(5);
    // One cue at a time, and a clean rep clears it.
    expect(cues).toEqual([null, 'Stop at shoulder height.', null]);
  });

  it('does not flag a value inside the margin', () => {
    expect(judgeRep({ wristRaiseDegPeak: 104.9 }, TEST_RAISE).metForm).toBe(true);
    expect(judgeRep({ wristRaiseDegPeak: 105.1 }, TEST_RAISE).metForm).toBe(false);
  });

  it('judges a "min" limit the other way round, and skips a missing measurement', () => {
    const exercise = {
      ...TEST_RAISE,
      checkpoints: [{ ...TEST_RAISE.checkpoints[0], id: 'tempo', measure: 'lowerMs', limit: 'min' as const, threshold: 800, margin: 200 }],
    };
    expect(judgeRep({ lowerMs: 650 }, exercise).metForm).toBe(true);
    expect(judgeRep({ lowerMs: 550 }, exercise).faults[0]).toMatchObject({ checkpointId: 'tempo', value: 550, offBy: 250 });
    expect(judgeRep({}, exercise).metForm).toBe(true);
  });

  it('chooses the cue with the highest priority when a rep has several faults', () => {
    const row = TEST_RAISE.checkpoints[0];
    const exercise = {
      ...TEST_RAISE,
      checkpoints: [
        { ...row, id: 'tempo', priority: 3, cue: { ...row.cue, text: 'Slower.' } },
        { ...row, id: 'shrug', priority: 1, cue: { ...row.cue, text: 'Shoulders down.' } },
        { ...row, id: 'range', priority: 2 },
      ],
    };
    const fault = (checkpointId: string) => ({ checkpointId, value: 1, threshold: 0, offBy: 1 });
    expect(chooseCue([fault('tempo'), fault('range'), fault('shrug')], exercise)).toEqual({ checkpointId: 'shrug', text: 'Shoulders down.' });
    expect(chooseCue([fault('tempo'), fault('range')], exercise)?.checkpointId).toBe('range');
    expect(chooseCue([], exercise)).toBeNull();
  });
});

describe('the session, as the session screen sees it', () => {
  it('reports each status once, each rep, and the cue: during the rep when a fault is seen, and after each rep', () => {
    const statuses: ScorerStatus[] = [];
    const reps: RepResult[] = [];
    const cues: (string | null)[] = [];
    const session = createSession(
      TEST_RAISE,
      { status: (s) => statuses.push(s), rep: (r) => reps.push(r), cue: (c) => cues.push(c?.text ?? null) },
      { newId: testIds() },
    );
    session.setStatus('loading');
    const frames = movement([startHold(), ...raise(), ...raise({ peakDeg: 125 })]);
    for (const frame of frames) session.frame(frame);
    for (const frame of nobody(1000, { startT: frames[frames.length - 1].t + 33 })) session.frame(frame);

    expect(statuses).toEqual(['loading', 'waiting_for_start_position', 'counting', 'not_visible']);
    expect(reps).toHaveLength(2);
    // The second raise goes too high: its cue shows while the arms are up (D-317), and again when the rep ends.
    expect(cues).toEqual([null, 'Stop at shoulder height.', 'Stop at shoulder height.']);
  });
});
