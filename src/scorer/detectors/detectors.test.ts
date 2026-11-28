import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/contract';
import { exerciseById } from '../exercises';
import { run } from '../testing/fixtures';
import { movement, raise, startHold, type Segment } from '../testing/synthetic';
import { POSE, type Frame } from '../types';
import { unmeasuredCheckpoints } from './index';
import { tempo } from './tempo';

const lateralRaise = exerciseById('shoulder-band-lateral-raise');
const row = (id: string) => lateralRaise.checkpoints.find((c) => c.id === id) as Exercise['checkpoints'][number];
const faultIds = (frames: Frame[], exercise: Exercise = lateralRaise) => run(exercise, frames).reps.map((rep) => rep.faults.map((f) => f.checkpointId));

describe('the lateral raise file', () => {
  it('has every one of its checkpoints measured', () => {
    expect(unmeasuredCheckpoints(lateralRaise)).toEqual([]);
  });

  it('counts six clean raises and flags none', () => {
    const { reps, cues } = run(lateralRaise, movement([startHold(), ...Array.from({ length: 6 }, () => raise()).flat()]));
    expect(reps).toHaveLength(6);
    expect(reps.every((rep) => rep.metForm)).toBe(true);
    expect(cues).toEqual([null, null, null, null, null, null]);
    expect(Object.keys(reps[0].measurements).sort()).toEqual(
      ['armRaiseDegPeak', 'fps', 'holdMs', 'lowerMs', 'raiseMs', 'repMs', 'shrugRatio', 'wristRaiseDegPeak'].sort(),
    );
  });
});

describe('shrug', () => {
  it('flags a shrugged rep and does not flag the clean repeat', () => {
    const frames = movement([startHold(), ...raise(), ...raise(), ...raise({ shrug: 0.4 }), ...raise(), ...raise(), ...raise()]);
    const { reps, cues } = run(lateralRaise, frames);
    expect(reps).toHaveLength(6);
    expect(reps.map((rep) => rep.metForm)).toEqual([true, true, false, true, true, true]);
    expect(reps[2].faults).toHaveLength(1);
    expect(reps[2].faults[0]).toMatchObject({ checkpointId: 'shrug', threshold: 0.2 });
    expect(reps[2].measurements.shrugRatio).toBeGreaterThan(0.37);
    expect(reps[2].measurements.shrugRatio).toBeLessThanOrEqual(0.4);
    expect(reps[3].measurements.shrugRatio).toBeLessThan(0.02);
    // The cue is the shrug row's text, and the clean repeat clears it.
    expect(cues).toEqual([null, null, row('shrug').cue.text, null, null, null]);
  });

  it('does the same at 15 frames a second', () => {
    const frames = movement([startHold(), ...raise(), ...raise({ shrug: 0.4 }), ...raise()], { fps: 15 });
    expect(faultIds(frames)).toEqual([[], ['shrug'], []]);
  });

  it('does not flag a small lift inside the margin, and flags one just past it', () => {
    expect(faultIds(movement([startHold(), ...raise({ shrug: 0.23 })]))).toEqual([[]]);
    expect(faultIds(movement([startHold(), ...raise({ shrug: 0.28 })]))).toEqual([['shrug']]);
  });

  it("judges against the person's own baseline: shoulders that start high are not a shrug", () => {
    // This person sits with the shoulders 30% up from the figure's relaxed posture, the whole time.
    const high: Segment[] = [
      startHold(),
      { ms: 1000, to: { armDeg: 85 } },
      { ms: 400, to: {} },
      { ms: 1500, to: { armDeg: 8 } },
      { ms: 700, to: {} },
    ];
    const { reps } = run(lateralRaise, movement(high, { from: { shrug: 0.3 } }));
    expect(reps).toHaveLength(1);
    expect(reps[0].measurements.shrugRatio).toBeCloseTo(0, 2);
    expect(reps[0].metForm).toBe(true);
  });

  it('takes a new baseline when the starting position is taken again', () => {
    // First the person sits low and shrugs to 0.4: flagged. Then leaves, comes back sitting at 0.4, and raises without lifting further.
    const first = movement([startHold(), ...raise({ shrug: 0.4 })]);
    const gapStart = first[first.length - 1].t + 33;
    const away: Frame[] = Array.from({ length: 120 }, (_, i) => ({ t: gapStart + i * 33, landmarks: null }));
    const back = movement([startHold(), { ms: 1000, to: { armDeg: 85 } }, { ms: 400, to: {} }, { ms: 1500, to: { armDeg: 8 } }, { ms: 700, to: {} }], {
      from: { shrug: 0.4 },
      startT: away[away.length - 1].t + 33,
    });
    expect(faultIds([...first, ...away, ...back])).toEqual([['shrug'], []]);
  });

  it('flags a shrug of one shoulder alone', () => {
    // Lift only the left shoulder during the second raise.
    const frames = movement([startHold(), ...raise(), ...raise()]);
    const secondRaiseFrom = frames.findIndex((frame) => frame.t >= 1500 + 3600);
    const lifted = frames.map((frame, index) => {
      if (index < secondRaiseFrom || !frame.landmarks || index > secondRaiseFrom + 60) return frame;
      const landmarks = frame.landmarks.map((point, i) => (i === POSE.leftShoulder ? { ...point, y: point.y - 0.035 } : point));
      return { ...frame, landmarks };
    });
    expect(faultIds(lifted)).toEqual([[], ['shrug']]);
  });

  it('ignores a shrug between reps', () => {
    const frames = movement([startHold(), ...raise(), { ms: 400, to: { shrug: 0.5 } }, { ms: 400, to: { shrug: 0 } }, { ms: 300, to: {} }, ...raise()]);
    expect(faultIds(frames)).toEqual([[], []]);
  });
});

describe('tempo', () => {
  it('measures the parts of a rep from its signal', () => {
    // Up 0..100 in 1 s, held 0.5 s, down in 2 s, sampled every 100 ms. Enter 50, exit 30.
    const samples: { t: number; signal: number }[] = [];
    for (let t = 500; t <= 2850; t += 50) {
      const signal = t <= 1000 ? t / 10 : t <= 1500 ? 100 : 100 - (t - 1500) / 20;
      samples.push({ t, signal });
    }
    // The top band starts at 30 + 0.9 * 70 = 93.
    const result = tempo({ startT: 500, endT: 2900, samples, rising: true, exit: 30 }, 0.9);
    expect(result).toEqual({ raiseMs: 450, holdMs: 650, lowerMs: 1300, repMs: 2400 });
  });

  it('works for a signal that falls to enter a rep', () => {
    const samples = [10, 5, 0, 0, 0, 5, 10, 15].map((signal, i) => ({ t: i * 100, signal }));
    const result = tempo({ startT: 0, endT: 800, samples, rising: false, exit: 20 }, 0.9);
    expect(result).toEqual({ raiseMs: 200, holdMs: 200, lowerMs: 400, repMs: 800 });
  });

  it('flags arms dropped fast and does not flag the slow repeat', () => {
    const frames = movement([startHold(), ...raise(), ...raise({ downMs: 450 }), ...raise()]);
    const { reps, cues } = run(lateralRaise, frames);
    expect(reps.map((rep) => rep.faults.map((f) => f.checkpointId))).toEqual([[], ['tempo'], []]);
    expect(reps[1].measurements.lowerMs).toBeLessThan(400);
    expect(reps[0].measurements.lowerMs).toBeGreaterThan(650);
    expect(cues).toEqual([null, row('tempo').cue.text, null]);
  });

  it('does not flag a fast way up', () => {
    expect(faultIds(movement([startHold(), ...raise({ upMs: 350 })]))).toEqual([[]]);
  });
});

describe('several faults on one rep', () => {
  it('records them all and shows one cue, by the priority in the file', () => {
    const frames = movement([startHold(), ...raise({ shrug: 0.4, peakDeg: 125, downMs: 450 })]);
    const { reps, cues } = run(lateralRaise, frames);
    expect(reps[0].faults.map((f) => f.checkpointId).sort()).toEqual(['range', 'shrug', 'tempo']);
    expect(cues).toEqual([row('shrug').cue.text]);

    // Swap the priorities of two rows in the file, and the cue on screen follows.
    const swapped: Exercise = {
      ...lateralRaise,
      checkpoints: lateralRaise.checkpoints.map((c) => (c.id === 'shrug' ? { ...c, priority: 3 } : c.id === 'tempo' ? { ...c, priority: 1 } : c)),
    };
    expect(run(swapped, frames).cues).toEqual([row('tempo').cue.text]);
  });
});
