import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/contract';
import { CALIBRATING_EXERCISES } from '../calibrating';
import { FRAME_MEASURES } from '../measures';
import { run } from '../testing/fixtures';
import { standingHold, standingMovement, standingPose, yRaise } from '../testing/standing';
import { SYNTHETIC_ASPECT } from '../testing/synthetic';
import { POSE } from '../types';
import { armAngleFromUp } from './yRaise';

// A Y raise made up for the tests, with the starting lines of D-325. The real file's lines may move.
const row = (id: string, measure: string, limit: 'max' | 'min', threshold: number, margin: number, priority: number): Exercise['checkpoints'][number] => ({
  id,
  measure,
  limit,
  threshold,
  margin,
  chosenBy: 'made up for the test',
  priority,
  cue: { text: `Cue for ${id}.`, sourceName: 'Test source', sourceUrl: 'https://example.org/test' },
});

const TEST_Y: Exercise = {
  id: 'test-y',
  name: 'Test Y raise',
  version: 'test-y-1',
  model: 'pose',
  facing: 'front',
  equipment: null,
  start: { description: 'Standing, arms hanging.', measure: 'armRaiseDeg', max: 25, holdMs: 1000 },
  repSignal: { measure: 'armRaiseDeg', enter: 70, exit: 40 },
  checkpoints: [
    row('lean', 'torsoLeanDegPeak', 'max', 8, 2, 1),
    row('shrug', 'shrugRatio', 'max', 0.35, 0.05, 2),
    row('range', 'armRaiseDegPeak', 'min', 125, 5, 3),
    row('too-wide', 'yArmFromUpDegWidest', 'max', 35, 5, 4),
    row('too-narrow', 'yArmFromUpDegNarrowest', 'min', 10, 3, 5),
  ],
  target: { sets: 1, reps: 6 },
};

const one = (options: Parameters<typeof yRaise>[0] = {}) => {
  const result = run(TEST_Y, standingMovement([standingHold(), ...yRaise(options)]));
  expect(result.reps).toHaveLength(1);
  return result.reps[0];
};
const faults = (rep: ReturnType<typeof one>) => rep.faults.map((f) => f.checkpointId);

describe('the Y raise measures on a still figure', () => {
  const a = SYNTHETIC_ASPECT;
  it('reads the upper arm from straight up, positive away from the body', () => {
    const y = standingPose({ armLeftDeg: 155, armRightDeg: 150 });
    expect(armAngleFromUp(y, a, 'left')).toBeCloseTo(25, 5);
    expect(armAngleFromUp(y, a, 'right')).toBeCloseTo(30, 5);
    // An arm crossed past straight up, towards the head, is negative.
    expect(armAngleFromUp(standingPose({ armLeftDeg: 190 }), a, 'left')).toBeCloseTo(-10, 5);
    // The same with the picture mirrored, once the side of the left shoulder is given.
    const mirrored = y.map((p) => ({ ...p, x: 1 - p.x }));
    expect(armAngleFromUp(mirrored, a, 'left', { leftOnRight: false })).toBeCloseTo(25, 5);
    expect(FRAME_MEASURES.armRaiseDeg.compute(y, a)).toBeCloseTo(152.5, 5);
  });

  it('reads the arms against the torso, so a lean leaves the Y as it was; against the picture it does not (D-328)', () => {
    const leaning = standingPose({ armLeftDeg: 155, armRightDeg: 155, leanDeg: 18 });
    expect(armAngleFromUp(leaning, a, 'left')).toBeCloseTo(25, 5);
    expect(armAngleFromUp(leaning, a, 'right')).toBeCloseTo(25, 5);
    expect(armAngleFromUp(leaning, a, 'left', { against: 'picture' })).toBeCloseTo(43, 5);
    expect(armAngleFromUp(leaning, a, 'right', { against: 'picture' })).toBeCloseTo(7, 5);
    expect(armAngleFromUp(leaning, a, 'left', { joint: 'wrist' })).toBeCloseTo(25, 5);
    // The elevation is the mean of both arms against the picture, which the lean moves both ways.
    expect(FRAME_MEASURES.armRaiseDeg.compute(leaning, a)).toBeCloseTo(155, 5);
  });

  it('reads the torso lean with its side, and the shoulder line', () => {
    expect(FRAME_MEASURES.torsoLeanDeg.compute(standingPose(), a)).toBeCloseTo(0, 5);
    expect(FRAME_MEASURES.torsoLeanDeg.compute(standingPose({ leanDeg: 12 }), a)).toBeCloseTo(12, 5);
    expect(FRAME_MEASURES.torsoLeanDeg.compute(standingPose({ leanDeg: -12 }), a)).toBeCloseTo(12, 5);
    expect(FRAME_MEASURES.shoulderTiltDeg.compute(standingPose({ leanDeg: 12 }), a)).toBeCloseTo(12, 5);
  });
});

describe('a Y raise through the pipeline', () => {
  it('a clean Y has no fault, and every reported number is there', () => {
    const rep = one();
    expect(faults(rep)).toEqual([]);
    const m = rep.measurements;
    expect(m.armRaiseDegPeak).toBeCloseTo(155, 0);
    expect(m.yArmFromUpDegLeft).toBeCloseTo(25, 0);
    expect(m.yArmFromUpDegRight).toBeCloseTo(25, 0);
    expect(m.torsoLeanDegPeak).toBeCloseTo(0, 1);
    for (const name of [
      'yArmFromUpDegWidest',
      'yArmFromPictureUpDegLeft',
      'yArmFromPictureUpDegRight',
      'yArmFromUpDegNarrowest',
      'yArmFromUpDegDiff',
      'yArmRaiseDegPeakLeft',
      'yArmRaiseDegPeakRight',
      'yWholeArmFromUpDegLeft',
      'yElbowBendDegMin',
      'yUpperArmLengthShareLeft',
      'torsoLeanDegSigned',
      'torsoLeanDegChangePeak',
      'shoulderTiltDegPeak',
      'shrugRatio',
      'archTorsoLengthShare',
      'archShoulderDepthWorldChange',
      'archShoulderDepthImageChange',
      'archNoseDepthWorldChange',
      'archNoseAboveShouldersChange',
      'fps',
    ]) {
      expect(m, name).toHaveProperty(name);
    }
    expect(m.yElbowBendDegMin).toBeCloseTo(180, 0);
    expect(m.archTorsoLengthShare).toBeCloseTo(1, 2);
  });

  it('too wide: the arms stop well short of overhead, but above the range line', () => {
    const rep = one({ peakDeg: 130 });
    expect(faults(rep)).toEqual(['too-wide']);
    expect(rep.measurements.yArmFromUpDegWidest).toBeCloseTo(50, 0);
  });

  it('too wide on one side only is still too wide', () => {
    expect(faults(one({ leftDeg: 160, rightDeg: 132 }))).toEqual(['too-wide']);
  });

  it('too narrow: the arms straight up, an I', () => {
    const rep = one({ peakDeg: 177 });
    expect(faults(rep)).toEqual(['too-narrow']);
    expect(rep.measurements.yArmFromUpDegNarrowest).toBeCloseTo(3, 0);
  });

  it('too low: not high enough, which in a flat picture is also too wide; the range cue is shown', () => {
    const result = run(TEST_Y, standingMovement([standingHold(), ...yRaise({ peakDeg: 100 })]));
    expect(faults(result.reps[0]).sort()).toEqual(['range', 'too-wide']);
    expect(result.cues).toEqual(['Cue for range.']);
  });

  it.each([
    ['left', 16],
    ['right', -18],
  ])('a lean to the %s is flagged, with its side in the signed lean, and its cue shows during the rep', (_side, leanDeg) => {
    const result = run(TEST_Y, standingMovement([standingHold(), ...yRaise({ leanDeg })]));
    const rep = result.reps[0];
    // Lean only: the arms are read against the torso, so the Y is as wide as without the lean.
    expect(faults(rep)).toEqual(['lean']);
    expect(rep.measurements.torsoLeanDegPeak).toBeCloseTo(Math.abs(leanDeg), 0);
    expect(rep.measurements.yArmFromUpDegWidest).toBeCloseTo(25, 0);
    expect(Math.sign(rep.measurements.torsoLeanDegSigned)).toBe(Math.sign(leanDeg));
    expect(result.cues).toEqual(['Cue for lean.']);
    expect(result.liveCues.map((c) => c.checkpointId)).toEqual(['lean']);
  });

  it('leaning back is reported and judged by nothing: the torso looks shorter and the shoulders go further back', () => {
    const rep = one({ backDeg: 20 });
    expect(faults(rep)).toEqual([]);
    expect(rep.measurements.archTorsoLengthShare).toBeCloseTo(Math.cos((20 * Math.PI) / 180), 2);
    expect(rep.measurements.archShoulderDepthWorldChange).toBeGreaterThan(0.05);
    expect(rep.measurements.archShoulderDepthImageChange).toBeGreaterThan(0.2);
    expect(rep.measurements.archNoseDepthWorldChange).toBeGreaterThan(0);
  });

  it('bent elbows read as a smaller elbow angle, and do not change the upper arm', () => {
    const rep = one({ elbowBendDeg: 40 });
    expect(rep.measurements.yElbowBendDegMin).toBeCloseTo(140, 0);
    expect(rep.measurements.yArmFromUpDegLeft).toBeCloseTo(25, 0);
  });

  it('an arm raised partly forward looks short against the start', () => {
    expect(one({ armShowing: 0.7 }).measurements.yUpperArmLengthShareLeft).toBeCloseTo(0.7, 2);
  });

  it('wrists out of the top of the picture: the rep is judged, without the wrist numbers', () => {
    const frames = standingMovement([standingHold(), ...yRaise()]).map((frame) => {
      const landmarks = frame.landmarks!.map((p) => ({ ...p }));
      for (const i of [POSE.leftWrist, POSE.rightWrist]) if (landmarks[i].y < 0.45) landmarks[i].visibility = 0.1;
      return { ...frame, landmarks };
    });
    const result = run(TEST_Y, frames);
    expect(result.reps).toHaveLength(1);
    expect(faults(result.reps[0])).toEqual([]);
    expect(result.reps[0].measurements).not.toHaveProperty('yElbowBendDegMin');
  });

  it('leaves the nose readings out on frames where the nose is not seen', () => {
    const frames = standingMovement([standingHold(), ...yRaise({ backDeg: 20 })]).map((frame) => {
      const landmarks = frame.landmarks!.map((p) => ({ ...p }));
      landmarks[POSE.nose].visibility = 0.1;
      return { ...frame, landmarks };
    });
    const m = run(TEST_Y, frames).reps[0].measurements;
    expect(m).not.toHaveProperty('archNoseAboveShouldersChange');
    expect(m).not.toHaveProperty('archNoseDepthWorldChange');
    expect(m.archTorsoLengthShare).toBeLessThan(0.95);
  });

  it('does not start counting while the hips are not seen, and says the hips are the reason', () => {
    const result = run(TEST_Y, standingMovement([standingHold(), ...yRaise()], { from: { hipVisibility: 0.2 } }));
    expect(result.reps).toEqual([]);
    expect(result.last.status).not.toBe('counting');
    expect(result.steps.at(-1)?.unseen).toEqual([POSE.leftHip, POSE.rightHip]);
  });
});

// The calibrating file, once it is in data/exercises/calibrating/ (D-324): its starting lines sort the
// made-up reps as the test's lines do.
const file = CALIBRATING_EXERCISES.find((exercise) => exercise.id === 'standing-y-raise');
describe.skipIf(!file)('data/exercises/calibrating/standing-y-raise.json on made-up reps', () => {
  const y = file as Exercise;
  const verdicts = (options: Parameters<typeof yRaise>[0]) => run(y, standingMovement([standingHold(), ...yRaise(options)])).reps.map((rep) => rep.faults.map((f) => f.checkpointId).sort());

  it.each([
    ['a clean Y', {}, []],
    ['too wide', { peakDeg: 130 }, ['too-wide']],
    ['too narrow', { peakDeg: 177 }, ['too-narrow']],
    ['too low', { peakDeg: 100 }, ['range', 'too-wide']],
    ['leaning left', { leanDeg: 16 }, ['lean']],
    ['leaning right', { leanDeg: -18 }, ['lean']],
    ['leaning back (reported only)', { backDeg: 20 }, []],
    ['shrugged', { shrug: 0.6 }, ['shrug']],
    ['lowered fast', { downMs: 500 }, ['tempo']],
  ] as const)('%s', (_label, options, expected) => {
    const result = verdicts(options);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(expect.arrayContaining([...expected]));
    expect(result[0]).toHaveLength(expected.length);
  });

  it('starts from the arms hanging, counts on the upper arms, and orders the rows as D-069 asks', () => {
    expect(y.start.measure).toBe('armRaiseDeg');
    expect(y.repSignal.measure).toBe('armRaiseDeg');
    expect([...y.checkpoints].sort((a, b) => a.priority - b.priority).map((c) => c.id)).toEqual(['lean', 'shrug', 'range', 'too-wide', 'too-narrow', 'tempo']);
    expect(y.target).toEqual({ sets: 1, reps: 6 });
  });
});
