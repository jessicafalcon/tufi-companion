// Task 3.5: the band pull-apart, from its exercise file, with the shared detectors.
import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/contract';
import { judgeRep } from '@/domain/judge';
import { chooseCue } from './cue';
import { unmeasuredCheckpoints } from './detectors';
import { exerciseById } from './exercises';
import { FRAME_MEASURES } from './measures';
import { run } from './testing/fixtures';
import { HANDS_FRONT, movement, pull, raise, seatedPose, startHold, SYNTHETIC_ASPECT, type Segment } from './testing/synthetic';

const pullApart = exerciseById('shoulder-band-pull-apart');
const row = (id: string) => pullApart.checkpoints.find((c) => c.id === id) as Exercise['checkpoints'][number];
const set = (segments: Segment[], fps = 30) => run(pullApart, movement([startHold(), ...segments], { from: HANDS_FRONT, fps }));
const spread = (pose: Parameters<typeof seatedPose>[0]) => FRAME_MEASURES.chestWristSpread.compute(seatedPose(pose), SYNTHETIC_ASPECT);

describe('the rep signal: the wrists\' separation in shoulder widths, with the hands held up in front', () => {
  it('reads the distance between the hands when they are up', () => {
    expect(spread({ handSpread: 1 })).toBeCloseTo(1, 5);
    expect(spread({ handSpread: 3.4 })).toBeCloseTo(3.4, 5);
  });

  it('reads 0 when the hands hang by the sides, rest low, or are out of the picture', () => {
    expect(spread({ armDeg: 8 })).toBe(0);
    expect(spread({ armDeg: 30 })).toBe(0);
    expect(spread({ handSpread: 1, wristVisibility: 0.1 })).toBe(0);
    // Arms lifted to the sides at shoulder height do read: the camera cannot tell that from a pull-apart's end position.
    expect(spread({ armDeg: 90 })).toBeGreaterThan(3);
  });
});

describe('the band pull-apart', () => {
  it('has every one of its checkpoints measured', () => {
    expect(unmeasuredCheckpoints(pullApart)).toEqual([]);
  });

  it('counts six reps and flags none when they are done cleanly', () => {
    const { reps, cues, discarded } = set(Array.from({ length: 6 }, () => pull()).flat());
    expect(reps).toHaveLength(6);
    expect(discarded).toEqual([]);
    expect(reps.every((rep) => rep.metForm)).toBe(true);
    expect(cues).toEqual([null, null, null, null, null, null]);
    expect(reps[0].exerciseId).toBe('shoulder-band-pull-apart');
    expect(reps[0].exerciseVersion).toBe('pull-apart-4');
    expect(reps[0].measurements.chestWristSpreadPeak).toBeCloseTo(4.2, 1);
    // Timed between the enter level (3.2) and the exit level (2.8): shorter than the whole movement.
    expect(reps[0].measurements.repMs).toBeGreaterThan(1900);
    expect(reps[0].measurements.repMs).toBeLessThan(2400);
  });

  it('counts six reps and flags the shrugged one, not the clean repeat', () => {
    const { reps, cues } = set([...pull(), ...pull(), ...pull({ shrug: 0.4 }), ...pull(), ...pull(), ...pull()]);
    expect(reps).toHaveLength(6);
    expect(reps.map((rep) => rep.faults.map((f) => f.checkpointId))).toEqual([[], [], ['shrug'], [], [], []]);
    expect(reps[2].measurements.shrugRatio).toBeGreaterThan(0.35);
    expect(reps[3].measurements.shrugRatio).toBeLessThan(0.02);
    expect(cues).toEqual([null, null, row('shrug').cue.text, null, null, null]);
  });

  it('does the same at 15 frames a second', () => {
    const { reps } = set([...pull(), ...pull({ shrug: 0.4 }), ...pull()], 15);
    expect(reps.map((rep) => rep.faults.map((f) => f.checkpointId))).toEqual([[], ['shrug'], []]);
  });

  it('flags a rushed rep and not the slow repeat', () => {
    const { reps, cues } = set([...pull(), ...pull({ outMs: 400, holdMs: 100, backMs: 400 }), ...pull()]);
    expect(reps.map((rep) => rep.faults.map((f) => f.checkpointId))).toEqual([[], ['tempo'], []]);
    expect(reps[1].measurements.repMs).toBeLessThan(1000);
    expect(cues).toEqual([null, row('tempo').cue.text, null]);
  });

  it('shows the shrug cue first when a rep is both shrugged and rushed', () => {
    const { reps, cues } = set(pull({ outMs: 400, holdMs: 100, backMs: 400, shrug: 0.4 }));
    expect(reps[0].faults.map((f) => f.checkpointId)).toEqual(['shrug', 'tempo']);
    expect(cues).toEqual([row('shrug').cue.text]);
  });

  it('does not count a pull that stops at 3.0, under the enter level of 3.2', () => {
    expect(set(pull({ peak: 3.0 })).reps).toHaveLength(0);
    expect(set(pull({ peak: 2.2 })).reps).toHaveLength(0);
    expect(set(pull({ peak: 3.4 })).reps).toHaveLength(1);
  });

  it('a rep begins when the hands pass 3.2 and ends when they come back under 2.8', () => {
    const { steps, reps } = set(pull());
    const began = steps.find((s) => s.repActive);
    const ended = steps.find((s) => s.rep !== null);
    expect(began?.signal).toBeGreaterThanOrEqual(3.2);
    expect(steps[steps.indexOf(began!) - 1].signal).toBeLessThan(3.2);
    expect(ended?.signal).toBeLessThanOrEqual(2.8);
    expect(steps[steps.indexOf(ended!) - 1].signal).toBeGreaterThan(2.8);
    expect(reps).toHaveLength(1);
    expect(pullApart.repSignal).toEqual({ measure: 'chestWristSpread', enter: 3.2, exit: 2.8 });
  });

  it('does not take hanging arms for its starting position, so arms lifted from the sides count nothing', () => {
    const { reps, steps } = run(pullApart, movement([startHold(3000), ...raise(), ...raise()]));
    expect(steps.every((s) => s.status === 'waiting_for_start_position')).toBe(true);
    expect(reps).toHaveLength(0);
  });

  it('says in the file that its sources are weak', () => {
    for (const checkpoint of pullApart.checkpoints) expect(checkpoint.cue.sourceName).toContain('weak support');
  });
});

describe('the run of 27 Nov 2026: nine reps labelled by the person who did them, judged under pull-apart-4 (D-320, D-321)', () => {
  // The build log, "Second camera trial of the band pull-apart on a person (pull-apart-3)".
  const RUN = [
    { rep: 1, label: 'okay', repMs: 2150, elbowsBackDegImage: 6.5, shrugRatio: 0.147 },
    { rep: 2, label: 'okay', repMs: 2017, elbowsBackDegImage: 4.8, shrugRatio: 0.147 },
    { rep: 3, label: 'okay', repMs: 1916, elbowsBackDegImage: 6.6, shrugRatio: 0.141 },
    { rep: 4, label: 'arms behind', repMs: 2266, elbowsBackDegImage: 19.3, shrugRatio: 0.104 },
    { rep: 5, label: 'arms behind', repMs: 2250, elbowsBackDegImage: 18.2, shrugRatio: 0.081 },
    { rep: 6, label: 'arms behind', repMs: 2400, elbowsBackDegImage: 12.7, shrugRatio: 0.103 },
    { rep: 7, label: 'too fast', repMs: 1124, elbowsBackDegImage: 13.0, shrugRatio: 0.113 },
    { rep: 8, label: 'too fast', repMs: 917, elbowsBackDegImage: 9.9, shrugRatio: 0.119 },
    { rep: 9, label: 'too fast', repMs: 1083, elbowsBackDegImage: 9.5, shrugRatio: 0.126 },
  ] as const;
  const measured = ({ repMs, elbowsBackDegImage, shrugRatio }: (typeof RUN)[number]) => ({ repMs, elbowsBackDegImage, shrugRatio });
  const faultsOf = (measurements: Record<string, number>, exercise: Exercise = pullApart) => judgeRep(measurements, exercise).faults.map((f) => f.checkpointId);
  const cueOf = (measurements: Record<string, number>) => chooseCue(judgeRep(measurements, pullApart).faults, pullApart)?.checkpointId ?? null;

  it('the file is pull-apart-4: shrug over 0.25 and tempo under 1,500 ms, in that order, and no arms-behind row', () => {
    expect(pullApart.version).toBe('pull-apart-4');
    expect(pullApart.checkpoints.map((c) => [c.id, c.measure, c.limit, c.threshold, c.margin, c.priority])).toEqual([
      ['shrug', 'shrugRatio', 'max', 0.2, 0.05, 1],
      ['tempo', 'repMs', 'min', 1600, 100, 2],
    ]);
  });

  it('the six unhurried reps have no fault, the arms-behind ones included, and every checkpoint was judged', () => {
    for (const rep of RUN.slice(0, 6)) expect(judgeRep(measured(rep), pullApart), `rep ${rep.rep}`).toEqual({ faults: [], metForm: true, notMeasured: [] });
  });

  it('the three fast reps are flagged for tempo and nothing else, and show the tempo cue', () => {
    expect(RUN.slice(6).map((rep) => faultsOf(measured(rep)))).toEqual([['tempo'], ['tempo'], ['tempo']]);
    expect(RUN.slice(6).map((rep) => cueOf(measured(rep)))).toEqual(['tempo', 'tempo', 'tempo']);
  });

  it('the elbows\' angle is reported and judged by nothing: an absurd value changes no verdict', () => {
    for (const rep of RUN) expect(faultsOf({ ...measured(rep), elbowsBackDegImage: 80 }), `rep ${rep.rep}`).toEqual(faultsOf(measured(rep)));
  });

  it('with a shrug as well, any of the nine shows the shrug cue', () => {
    for (const rep of RUN) {
      const shrugged = { ...measured(rep), shrugRatio: 0.29 };
      expect(faultsOf(shrugged)[0], `rep ${rep.rep}`).toBe('shrug');
      expect(cueOf(shrugged)).toBe('shrug');
    }
  });

  it('under pull-apart-3 (tempo under 1,200 ms) the same nine gave the same verdicts, with the fast ones only 76 ms under the line', () => {
    const before: Exercise = { ...pullApart, checkpoints: pullApart.checkpoints.map((c) => (c.id === 'tempo' ? { ...c, threshold: 1500, margin: 300 } : c)) };
    expect(RUN.map((rep) => faultsOf(measured(rep), before))).toEqual([[], [], [], [], [], [], ['tempo'], ['tempo'], ['tempo']]);
  });

  it('how narrow it is: the distance from the tempo line to the nearest rep on either side of it', () => {
    const tempo = row('tempo');
    const tempoLine = tempo.threshold - tempo.margin;
    expect(tempoLine).toBe(1500);
    expect(tempoLine - Math.max(...RUN.slice(6).map((r) => r.repMs))).toBe(376);
    expect(Math.min(...RUN.slice(0, 6).map((r) => r.repMs)) - tempoLine).toBe(416);
  });
});
