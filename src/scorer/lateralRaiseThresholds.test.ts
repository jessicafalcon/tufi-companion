// The lateral raise's lines after the first trials on a person (27 Nov 2026, D-310):
// a lowering is flagged when faster than 350 ms (changed); a shrug above 0.25 and a wrist
// above 105 (both unchanged).
import { describe, expect, it } from 'vitest';
import { judgeRep } from '@/domain/judge';
import { exerciseById } from './exercises';
import { run } from './testing/fixtures';
import { movement, raise, startHold } from './testing/synthetic';

const lateralRaise = exerciseById('shoulder-band-lateral-raise');
// A rep well inside every line, as measured on a person: no shrug, level, lowered slowly.
const clean = { shrugRatio: 0.19, wristRaiseDegPeak: 92, lowerMs: 566 };
const flagged = (measurements: Record<string, number>) => judgeRep({ ...clean, ...measurements }, lateralRaise).faults.map((f) => f.checkpointId);

describe('the lateral raise file, lateral-raise-2', () => {
  it('carries a new version, since the version says which rules judged a rep', () => {
    expect(lateralRaise.version).toBe('lateral-raise-2');
  });

  it('shrug: unchanged. 0.22 is not flagged and 0.298 is; the line is 0.25', () => {
    expect(lateralRaise.checkpoints[0]).toMatchObject({ id: 'shrug', threshold: 0.2, margin: 0.05 });
    expect(flagged({ shrugRatio: 0.22 })).toEqual([]);
    expect(flagged({ shrugRatio: 0.298 })).toEqual(['shrug']);
    expect(flagged({ shrugRatio: 0.24 })).toEqual([]);
    expect(flagged({ shrugRatio: 0.26 })).toEqual(['shrug']);
  });

  it('tempo: a lowering of 500 ms is not flagged and one of 250 ms is; the line is 350 ms', () => {
    expect(lateralRaise.checkpoints[2]).toMatchObject({ id: 'tempo', threshold: 400, margin: 50 });
    expect(flagged({ lowerMs: 500 })).toEqual([]);
    expect(flagged({ lowerMs: 250 })).toEqual(['tempo']);
    expect(flagged({ lowerMs: 360 })).toEqual([]);
    expect(flagged({ lowerMs: 340 })).toEqual(['tempo']);
  });

  it('range: unchanged, flagged above 105', () => {
    expect(flagged({ wristRaiseDegPeak: 100 })).toEqual([]);
    expect(flagged({ wristRaiseDegPeak: 104 })).toEqual([]);
    expect(flagged({ wristRaiseDegPeak: 106.4 })).toEqual(['range']);
  });

  it('every value measured in the three runs falls on the right side of its line', () => {
    // Unshrugged reps of the second run and the labelled clean reps of the third.
    for (const shrugRatio of [0.154, 0.179, 0.195, 0.211, 0.216, 0.192, 0.185, 0.178, 0.176, 0.171]) expect(flagged({ shrugRatio })).toEqual([]);
    // Deliberate shrugs of the second run and the two labelled ones of the third.
    for (const shrugRatio of [0.366, 0.417, 0.449, 0.298, 0.368]) expect(flagged({ shrugRatio })).toEqual(['shrug']);
    // The third run's lowering times, none of them rushed: the old line of 600 ms flagged 567, 568 and 533.
    for (const lowerMs of [900, 567, 568, 700, 700, 716, 533, 500, 633, 400]) expect(flagged({ lowerMs })).toEqual([]);
    // Dropped arms and the fastest brisk rep of the second run.
    for (const lowerMs of [199, 250, 334]) expect(flagged({ lowerMs })).toEqual(['tempo']);
  });

  it('the same through the whole pipeline, on synthetic frames', () => {
    const { reps, cues } = run(lateralRaise, movement([startHold(), ...raise({ shrug: 0.22 }), ...raise({ shrug: 0.3 }), ...raise()]));
    expect(reps.map((rep) => rep.faults.map((f) => f.checkpointId))).toEqual([[], ['shrug'], []]);
    expect(reps[0].measurements.shrugRatio).toBeCloseTo(0.22, 2);
    expect(reps[1].measurements.shrugRatio).toBeCloseTo(0.3, 2);
    expect(cues).toEqual([null, 'Shoulders down, away from your ears.', null]);
  });

  it('keeps the meaning of the rows: measures, limits, priorities and cue texts are as before', () => {
    expect(lateralRaise.checkpoints.map((c) => [c.id, c.measure, c.limit, c.priority, c.cue.text])).toEqual([
      ['shrug', 'shrugRatio', 'max', 1, 'Shoulders down, away from your ears.'],
      ['range', 'wristRaiseDegPeak', 'max', 2, 'Stop when your hands reach shoulder height.'],
      ['tempo', 'lowerMs', 'min', 3, 'Take longer on the way down.'],
    ]);
    expect(lateralRaise.repSignal).toEqual({ measure: 'armRaiseDeg', enter: 50, exit: 30 });
    for (const checkpoint of lateralRaise.checkpoints) expect(checkpoint.chosenBy).toContain('one person at the camera on 27 Nov 2026');
  });
});
