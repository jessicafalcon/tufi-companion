// The guards added after verification (build log, "[fix] Scorer findings from verification").
// Each is shown on synthetic frames. None has been tried on a person.
import { describe, expect, it } from 'vitest';
import { exerciseById } from './exercises';
import { SETTINGS } from './settings';
import { run } from './testing/fixtures';
import { movement, raise, seatedPose, startHold, SYNTHETIC_ASPECT, type PoseParams, type Segment } from './testing/synthetic';
import type { Frame } from './types';

const lateralRaise = exerciseById('shoulder-band-lateral-raise');
const faults = (frames: Frame[], settings = SETTINGS) => run(lateralRaise, frames, settings).reps.map((rep) => rep.faults.map((f) => f.checkpointId));
const still = (pose: Partial<PoseParams>, fromT: number, ms: number): Frame[] =>
  Array.from({ length: Math.round(ms / 33) }, (_, i) => ({ t: fromT + i * 33, landmarks: seatedPose(pose), aspect: SYNTHETIC_ASPECT }));

describe('timestamps that repeat or jump back (finding 7)', () => {
  const six = movement([startHold(), ...Array.from({ length: 6 }, () => raise()).flat()]);

  it('ignores a frame whose time is not after the one before', () => {
    const doubled = six.flatMap((frame) => [frame, frame]);
    const { reps, steps } = run(lateralRaise, doubled);
    expect(steps.filter((s) => s.dropped)).toHaveLength(six.length);
    expect(reps).toHaveLength(6);
    // Not a doubled frame rate, and the same measurements as without the repeats.
    expect(reps[0].measurements.fps).toBeLessThan(32);
    expect(reps.map((r) => r.measurements)).toEqual(run(lateralRaise, six).reps.map((r) => r.measurements));
  });

  it('ignores a stretch of frames replayed from an earlier time, and no time in a rep is negative', () => {
    const cut = six.findIndex((frame) => frame.t >= 4000);
    const replayed = [...six.slice(0, cut), ...six.slice(cut - 60, cut), ...six.slice(cut)];
    const { reps, steps } = run(lateralRaise, replayed);
    expect(steps.filter((s) => s.dropped)).toHaveLength(60);
    expect(reps).toHaveLength(6);
    for (const rep of reps) {
      for (const name of ['raiseMs', 'holdMs', 'lowerMs', 'repMs']) expect(rep.measurements[name]).toBeGreaterThanOrEqual(0);
      expect(rep.durationMs).toBeGreaterThan(0);
    }
  });
});

describe('two people in the picture (finding 3)', () => {
  // The model follows one person and can switch. Here it flips every 300 ms between a person
  // sitting still and a second person, 2.5 shoulder widths to the side, holding both arms up.
  const flipping = (): Frame[] => {
    const frames: Frame[] = still({}, 0, 1500);
    for (let k = 0; k < 10; k++) {
      const t = 1500 + k * 300;
      frames.push(...still(k % 2 === 0 ? { shiftX: 2.5, armDeg: 85 } : {}, t, 300));
    }
    return frames;
  };

  it('without the guard, the flipping counts reps that nobody did', () => {
    const { reps } = run(lateralRaise, flipping(), { ...SETTINGS, maxPersonJump: 1000 });
    expect(reps.length).toBeGreaterThan(0);
  });

  it('with the guard, a jump of the shoulders counts nothing and asks for the starting position again', () => {
    const { reps, last } = run(lateralRaise, flipping());
    expect(reps).toHaveLength(0);
    expect(last.status).toBe('waiting_for_start_position');
  });

  it('throws away the rep in progress when the jump comes in the middle of it', () => {
    const before = movement([startHold(), ...raise(), { ms: 1000, to: { armDeg: 85 } }]);
    const t = before[before.length - 1].t + 33;
    const other = still({ shiftX: 2.5 }, t, 600);
    const { reps, discarded } = run(lateralRaise, [...before, ...other]);
    expect(reps).toHaveLength(1);
    expect(discarded).toEqual(['person_changed']);
  });

  it('does not mistake a person shifting on the chair for another person', () => {
    const shifting: Segment[] = [startHold(), ...raise(), { ms: 600, to: { shiftX: 0.6 } }, { ms: 600, to: { shiftX: 0 } }, ...raise()];
    const { reps, discarded } = run(lateralRaise, movement(shifting));
    expect(reps).toHaveLength(2);
    expect(discarded).toEqual([]);
  });
});

describe('a baseline that cannot be judged (finding 6)', () => {
  it('does not accept the starting position while the ears are level with the shoulders, and accepts it once they are not', () => {
    // headDrop 0.4 puts the ears 0.02 shoulder widths above the shoulders: under the 0.05 floor.
    const hunched = movement([{ ms: 3000, to: {} }], { from: { headDrop: 0.4 } });
    expect(run(lateralRaise, hunched).steps.every((s) => s.status === 'waiting_for_start_position')).toBe(true);

    // The person sits up, moves the arms once (which breaks the hold), then settles properly.
    const settled = movement(
      [{ ms: 3000, to: {} }, { ms: 500, to: { headDrop: 0 } }, { ms: 300, to: { armDeg: 40 } }, { ms: 300, to: { armDeg: 8 } }, startHold(), ...raise({ shrug: 0.4 })],
      { from: { headDrop: 0.4 } },
    );
    const { reps, steps } = run(lateralRaise, settled);
    expect(steps.find((s) => s.status === 'counting')?.t).toBeGreaterThan(4100);
    expect(reps.map((rep) => rep.faults.map((f) => f.checkpointId))).toEqual([['shrug']]);
  });
});

describe('a baseline taken with the shoulders already up (finding 4)', () => {
  const raiseAt = (shrug: number): Segment[] => [
    { ms: 1000, to: { armDeg: 85, shrug } },
    { ms: 400, to: {} },
    { ms: 1500, to: { armDeg: 8 } },
    { ms: 700, to: {} },
  ];

  it('moves the baseline down when the shoulders are later seen resting lower, so the same shrug is then flagged', () => {
    // Starts with the shoulders 40% up, does one raise like that, then lets them drop for a second, then shrugs back up to 40% in the next raise.
    const frames = movement([startHold(), ...raiseAt(0.4), { ms: 500, to: { shrug: 0 } }, { ms: 1000, to: {} }, ...raiseAt(0.4)], { from: { shrug: 0.4 } });
    expect(faults(frames)).toEqual([[], ['shrug']]);
  });

  it('limit: if the shoulders never come down, nothing can tell', () => {
    const frames = movement([startHold(), ...raiseAt(0.4), ...raiseAt(0.4)], { from: { shrug: 0.4 } });
    expect(faults(frames)).toEqual([[], []]);
  });

  it('does not move the baseline when it is the head that went up, not the shoulders that came down', () => {
    const frames = movement([startHold(), ...raise(), { ms: 400, to: { headDrop: -0.2 } }, { ms: 1000, to: {} }, { ms: 400, to: { headDrop: 0 } }, { ms: 400, to: {} }, ...raise()]);
    const { reps } = run(lateralRaise, frames);
    expect(reps.map((rep) => rep.metForm)).toEqual([true, true]);
    expect(reps[1].measurements.shrugRatio).toBeLessThan(0.05);
  });
});

describe('a head tilt during a raise (finding 5)', () => {
  const tiltedRaise = (headTiltDeg: number, shrug = 0): Segment[] => [
    { ms: 1000, to: { armDeg: 85, headTiltDeg, shrug } },
    { ms: 400, to: {} },
    { ms: 1500, to: { armDeg: 8, headTiltDeg: 0, shrug: 0 } },
    { ms: 700, to: {} },
  ];

  it('does not read a 35 degree tilt as a shrug', () => {
    const { reps } = run(lateralRaise, movement([startHold(), ...tiltedRaise(35)]));
    expect(reps).toHaveLength(1);
    expect(reps[0].faults).toEqual([]);
    expect(reps[0].measurements.shrugRatio ?? 0).toBeLessThan(0.05);
  });

  it('still flags a real shrug with the head a little tilted', () => {
    expect(faults(movement([startHold(), ...tiltedRaise(10, 0.4)]))).toEqual([['shrug']]);
  });

  it('limit: a shrug hidden behind a large tilt is not read at the top of the rep', () => {
    const { reps } = run(lateralRaise, movement([startHold(), ...tiltedRaise(35, 0.4)]));
    // Only the frames before the head passed 15 degrees were read, when the shoulders were not yet fully up.
    expect(reps[0].measurements.shrugRatio).toBeLessThan(0.4);
  });
});
