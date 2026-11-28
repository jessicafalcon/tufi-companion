// Candidate measurements of the arms' shape in the flat picture at the stretch of a pull-apart (D-312).
// Reported with each rep, judged by nothing.
import { describe, expect, it } from 'vitest';
import { RepResult } from '@/contract';
import { judgeRep } from '@/domain/judge';
import { exerciseById } from '../exercises';
import { run } from '../testing/fixtures';
import { HANDS_FRONT, movement, pull, raise, startHold, type PoseParams, type Segment } from '../testing/synthetic';
import { POSE, POSE_POINT_COUNT, type Landmark } from '../types';
import { ARM_SHAPE_MEASURES, armShape } from './armShape';
import { HANDS_BACK_MEASURES } from './handsBack';

const pullApart = exerciseById('shoulder-band-pull-apart');

/** A figure in a square picture: shoulders 0.2 apart at height 0.5. Each elbow and wrist is given relative to its shoulder, x outward, y down. */
function figure(left: { elbow: [number, number]; wrist: [number, number] }, right = left): Landmark[] {
  const at = (x: number, y: number): Landmark => ({ x, y, z: 0, visibility: 1 });
  const points: Landmark[] = Array.from({ length: POSE_POINT_COUNT }, () => at(0.5, 0.4));
  points[POSE.leftShoulder] = at(0.6, 0.5);
  points[POSE.rightShoulder] = at(0.4, 0.5);
  points[POSE.leftElbow] = at(0.6 + left.elbow[0], 0.5 + left.elbow[1]);
  points[POSE.leftWrist] = at(0.6 + left.wrist[0], 0.5 + left.wrist[1]);
  points[POSE.rightElbow] = at(0.4 - right.elbow[0], 0.5 + right.elbow[1]);
  points[POSE.rightWrist] = at(0.4 - right.wrist[0], 0.5 + right.wrist[1]);
  return points;
}

describe('the shape of one arm in the picture', () => {
  it('a level, straight arm: 90, 90, 180', () => {
    const shape = armShape(figure({ elbow: [0.14, 0], wrist: [0.28, 0] }), 1, 'left');
    expect(shape.upperArmDeg).toBeCloseTo(90, 5);
    expect(shape.armDeg).toBeCloseTo(90, 5);
    expect(shape.elbowBendDeg).toBeCloseTo(180, 5);
    expect(shape.armLength).toBeCloseTo(1.4, 5);
  });

  it('an arm that drops below level reads under 90, one that rises reads over 90', () => {
    expect(armShape(figure({ elbow: [0.1, 0.1], wrist: [0.2, 0.2] }), 1, 'left').armDeg).toBeCloseTo(45, 5);
    expect(armShape(figure({ elbow: [0.1, 0.1], wrist: [0.2, 0.2] }), 1, 'left').upperArmDeg).toBeCloseTo(45, 5);
    expect(armShape(figure({ elbow: [0.1, -0.1], wrist: [0.2, -0.2] }), 1, 'right').armDeg).toBeCloseTo(135, 5);
  });

  it('a bent elbow: the angle at the elbow, and the two arm angles then differ', () => {
    // Upper arm level, forearm straight down: a right angle at the elbow.
    const shape = armShape(figure({ elbow: [0.14, 0], wrist: [0.14, 0.14] }), 1, 'left');
    expect(shape.elbowBendDeg).toBeCloseTo(90, 5);
    expect(shape.upperArmDeg).toBeCloseTo(90, 5);
    expect(shape.armDeg).toBeCloseTo(45, 5);
    expect(shape.armLength).toBeLessThan(1.4);
  });

  it('reads each side on its own, and does not depend on the shape of the picture', () => {
    const points = figure({ elbow: [0.14, 0], wrist: [0.28, 0] }, { elbow: [0.1, 0.1], wrist: [0.2, 0.2] });
    expect(armShape(points, 1, 'left').armDeg).toBeCloseTo(90, 5);
    expect(armShape(points, 1, 'right').armDeg).toBeCloseTo(45, 5);
    // The same figure in a 16:9 picture: x is squeezed by the aspect ratio.
    const wide = points.map((p) => ({ ...p, x: p.x / (16 / 9) }));
    expect(armShape(wide, 16 / 9, 'right').armDeg).toBeCloseTo(45, 5);
    expect(armShape(wide, 16 / 9, 'left').armLength).toBeCloseTo(1.4, 5);
  });
});

describe('reported with each pull-apart rep', () => {
  const set = (segments: Segment[]) => run(pullApart, movement([startHold(), ...segments], { from: HANDS_FRONT }));
  const rest: Partial<PoseParams> = { handSpread: 1, handBack: -1.2, handDrop: 0.1, elbowSag: 0.05 };
  /** One pull whose stretched posture is given, held for 1,300 ms. */
  const pullTo = (stretched: Partial<PoseParams>): Segment[] => [
    { ms: 900, to: { handSpread: 4.2, ...stretched } },
    { ms: 1300, to: {} },
    { ms: 900, to: rest },
    { ms: 700, to: {} },
  ];
  const levelT = pullTo({ handDrop: 0, elbowSag: 0 });

  it('carries every candidate, beside the nine depth numbers, in a rep the contract accepts', () => {
    const { reps } = set(levelT);
    for (const name of ARM_SHAPE_MEASURES) expect(reps[0].measurements[name], name).toBeTypeOf('number');
    for (const name of HANDS_BACK_MEASURES) expect(reps[0].measurements[name], name).toBeTypeOf('number');
    expect(RepResult.safeParse(reps[0]).success).toBe(true);
  });

  it('a level T held straight reads 90, 90 and 180 on both sides, with no difference between them', () => {
    const m = set(levelT).reps[0].measurements;
    for (const name of ['stretchUpperArmDeg', 'stretchUpperArmDegLeft', 'stretchUpperArmDegRight', 'stretchArmDeg', 'stretchArmDegLeft', 'stretchArmDegRight']) {
      expect(m[name], name).toBeCloseTo(90, 0);
    }
    expect(m.stretchElbowBendDeg).toBeCloseTo(180, 0);
    expect(m.stretchUpperArmDegDiff).toBeCloseTo(0, 5);
    expect(m.stretchArmDegDiff).toBeCloseTo(0, 5);
    expect(m.stretchArmDegOff).toBeLessThan(3);
    expect(m.stretchElbowBendDegMin).toBeGreaterThan(175);
  });

  it('arms that drop at the stretch read under 90, and arms that rise read over 90', () => {
    // Wrists 0.5 shoulder widths below the shoulder line, 1.6 to the side: 90 - atan(0.5 / 1.6) = 72.6.
    const dropped = set(pullTo({ handDrop: 0.5, elbowSag: 0 })).reps[0].measurements;
    expect(dropped.stretchArmDeg).toBeCloseTo(72.6, 0);
    expect(dropped.stretchUpperArmDeg).toBeCloseTo(72.6, 0);
    expect(dropped.stretchArmDegOff).toBeGreaterThan(17);
    const risen = set(pullTo({ handDrop: -0.5, elbowSag: 0 })).reps[0].measurements;
    expect(risen.stretchArmDeg).toBeCloseTo(107.4, 0);
  });

  it('bent elbows at the stretch show in the elbow angle and pull the two arm angles apart', () => {
    const bent = set(pullTo({ handDrop: 0, elbowSag: 0.3 })).reps[0].measurements;
    expect(bent.stretchElbowBendDeg).toBeLessThan(145);
    expect(bent.stretchElbowBendDegMin).toBeLessThanOrEqual(bent.stretchElbowBendDeg);
    expect(bent.stretchArmDeg).toBeCloseTo(90, 0);
    expect(bent.stretchUpperArmDeg).toBeLessThan(75);
  });

  it('reports a difference between the sides when one arm drops', () => {
    const frames = movement([startHold(), ...levelT], { from: HANDS_FRONT }).map((frame) => {
      if (!frame.landmarks) return frame;
      const spread = Math.abs(frame.landmarks[POSE.leftWrist].x - frame.landmarks[POSE.rightWrist].x) / Math.abs(frame.landmarks[POSE.leftShoulder].x - frame.landmarks[POSE.rightShoulder].x);
      if (spread < 3) return frame;
      // At the stretch, the left wrist and elbow hang lower.
      const landmarks = frame.landmarks.map((p, i) => (i === POSE.leftWrist ? { ...p, y: p.y + 0.08 } : i === POSE.leftElbow ? { ...p, y: p.y + 0.04 } : p));
      return { ...frame, landmarks };
    });
    const m = run(pullApart, frames).reps[0].measurements;
    expect(m.stretchArmDegLeft).toBeLessThan(m.stretchArmDegRight - 10);
    expect(m.stretchArmDegDiff).toBeLessThan(-10);
    expect(m.stretchArmDegRight).toBeCloseTo(90, 0);
  });

  it('the held spread as a share of the widest moment: 1 for out-and-back, lower when the hands pass the line and are held behind it', () => {
    const outAndBack = set(levelT).reps[0].measurements;
    expect(outAndBack.stretchSpreadShare).toBeGreaterThan(0.98);
    expect(outAndBack.stretchSpreadShareOfSet).toBeGreaterThan(0.98);

    // Out to 4.2, on past the shoulders (in the picture: back in to 3.7), held there, forward through 4.2 again, and home.
    const past: Segment[] = [
      { ms: 800, to: { handSpread: 4.2, handDrop: 0, elbowSag: 0 } },
      { ms: 300, to: { handSpread: 3.7 } },
      { ms: 900, to: {} },
      { ms: 300, to: { handSpread: 4.2 } },
      { ms: 800, to: rest },
      { ms: 700, to: {} },
    ];
    const held = set(past).reps[0].measurements;
    expect(held.stretchSpreadShare).toBeCloseTo(3.7 / 4.2, 1);
    expect(held.stretchSpreadShare).toBeLessThan(0.9);
    expect(held.stretchArmLengthShareOfSet).toBeLessThan(0.9);
  });

  it('the share of the set catches a rep that never reaches the widest of the earlier reps', () => {
    // Two full reps to 4.2, then one that only reaches 3.8 and is held there: within itself it is at its own peak.
    const { reps } = set([...levelT, ...levelT, ...pullTo({ handSpread: 3.8, handDrop: 0, elbowSag: 0 })]);
    expect(reps).toHaveLength(3);
    expect(reps[2].measurements.stretchSpreadShare).toBeGreaterThan(0.98);
    expect(reps[2].measurements.stretchSpreadShareOfSet).toBeCloseTo(3.8 / 4.2, 2);
    expect(reps[2].measurements.stretchArmLengthShareOfSet).toBeLessThan(0.92);
    expect(reps[1].measurements.stretchArmLengthShareOfSet).toBeGreaterThan(0.98);
  });

  it('the shoulders\' width at the stretch against their width in the starting position', () => {
    expect(set(levelT).reps[0].measurements.stretchShoulderWidthShare).toBeCloseTo(1, 2);
    // At the stretch the two shoulder points come 10% closer together, as when the shoulder blades are squeezed.
    const frames = movement([startHold(), ...levelT], { from: HANDS_FRONT }).map((frame) => {
      if (!frame.landmarks) return frame;
      const [l, r] = [frame.landmarks[POSE.leftShoulder], frame.landmarks[POSE.rightShoulder]];
      const spread = Math.abs(frame.landmarks[POSE.leftWrist].x - frame.landmarks[POSE.rightWrist].x) / Math.abs(l.x - r.x);
      if (spread < 3.3) return frame;
      const mid = (l.x + r.x) / 2;
      const landmarks = frame.landmarks.map((p, i) => (i === POSE.leftShoulder || i === POSE.rightShoulder ? { ...p, x: mid + (p.x - mid) * 0.9 } : p));
      return { ...frame, landmarks };
    });
    expect(run(pullApart, frames).reps[0].measurements.stretchShoulderWidthShare).toBeCloseTo(0.9, 1);
  });

  it('is judged by nothing, and adds no checkpoint to the file', () => {
    const { reps, cues } = set([...pullTo({ handDrop: 0.5, elbowSag: 0.3 })]);
    expect(reps[0].faults).toEqual([]);
    expect(cues).toEqual([null]);
    expect(judgeRep({ ...reps[0].measurements, stretchArmDeg: 10, stretchElbowBendDeg: 40 }, pullApart).metForm).toBe(true);
    expect(pullApart.checkpoints.map((c) => c.id)).toEqual(['shrug', 'tempo']);
    expect(pullApart.version).toBe('pull-apart-4');
  });

  it('is not reported for the lateral raise', () => {
    const { reps } = run(exerciseById('shoulder-band-lateral-raise'), movement([startHold(), ...raise()]));
    for (const name of ARM_SHAPE_MEASURES) expect(reps[0].measurements[name]).toBeUndefined();
  });

  it('a plain synthetic pull still counts and reads sensibly', () => {
    const m = set(pull()).reps[0].measurements;
    expect(m.stretchArmDeg).toBeGreaterThan(80);
    expect(m.stretchArmDeg).toBeLessThan(90);
  });
});
