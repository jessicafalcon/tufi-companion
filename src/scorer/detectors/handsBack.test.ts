// Candidate measurements of the hands going behind the body in a pull-apart (D-311).
// Reported with each rep, judged by nothing.
import { describe, expect, it } from 'vitest';
import { RepResult } from '@/contract';
import { judgeRep } from '@/domain/judge';
import { exerciseById } from '../exercises';
import { run } from '../testing/fixtures';
import { HANDS_FRONT, movement, pull, raise, startHold, toWorld, type Segment } from '../testing/synthetic';
import { POSE, POSE_POINT_COUNT, type Frame, type Landmark } from '../types';
import { backAngleDeg, HANDS_BACK_MEASURES, median } from './handsBack';

const pullApart = exerciseById('shoulder-band-pull-apart');

/**
 * Shoulders one unit apart on the x axis, seen from above. Each hand is `out` units to the side
 * of its shoulder and `back` units behind the line of the shoulders (negative: in front).
 * The elbows are half-way. `turnDeg` turns the whole person about the vertical axis.
 */
function fromAbove(out: number, back: number, turnDeg = 0, scale = 1): Landmark[] {
  const turn = (turnDeg * Math.PI) / 180;
  const at = (x: number, z: number): Landmark => ({
    x: (x * Math.cos(turn) - z * Math.sin(turn)) * scale + 5,
    y: 0.5,
    z: (x * Math.sin(turn) + z * Math.cos(turn)) * scale,
    visibility: 1,
  });
  const points: Landmark[] = Array.from({ length: POSE_POINT_COUNT }, () => at(0, 0));
  points[POSE.leftShoulder] = at(0.5, 0);
  points[POSE.rightShoulder] = at(-0.5, 0);
  points[POSE.leftWrist] = at(0.5 + out, back);
  points[POSE.rightWrist] = at(-0.5 - out, back);
  points[POSE.leftElbow] = at(0.5 + out / 2, back / 2);
  points[POSE.rightElbow] = at(-0.5 - out / 2, back / 2);
  return points;
}

describe('the angle of the hands behind the line of the shoulders', () => {
  it('reads 0 with the hands level with the shoulders', () => {
    expect(backAngleDeg(fromAbove(1.4, 0), 'wrist')).toBeCloseTo(0, 5);
    expect(backAngleDeg(fromAbove(1.4, 0), 'elbow')).toBeCloseTo(0, 5);
  });

  it('reads a positive angle with the hands clearly behind', () => {
    expect(backAngleDeg(fromAbove(1, 1), 'wrist')).toBeCloseTo(45, 5);
    expect(backAngleDeg(fromAbove(1.2, 0.44), 'wrist')).toBeCloseTo(20.1, 1);
    expect(backAngleDeg(fromAbove(1.2, 0.44), 'elbow')).toBeCloseTo(20.1, 1);
  });

  it('reads a negative angle with the hands in front, and -90 with the arms pointing at the camera', () => {
    expect(backAngleDeg(fromAbove(1, -1), 'wrist')).toBeCloseTo(-45, 5);
    expect(backAngleDeg(fromAbove(0, -1.4), 'wrist')).toBeCloseTo(-90, 5);
  });

  it('reads the same when the person sits turned, and whatever the unit', () => {
    expect(backAngleDeg(fromAbove(1.2, 0.44, 20), 'wrist')).toBeCloseTo(20.1, 1);
    expect(backAngleDeg(fromAbove(1.2, 0.44, -15), 'wrist')).toBeCloseTo(20.1, 1);
    expect(backAngleDeg(fromAbove(1.2, 0.44, 0, 0.38), 'wrist')).toBeCloseTo(20.1, 1);
  });

  it('averages the two sides', () => {
    const points = fromAbove(1, 1);
    points[POSE.rightWrist] = { ...points[POSE.rightWrist], z: 0 }; // the right hand level, the left 45 degrees behind
    expect(backAngleDeg(points, 'wrist')).toBeCloseTo(22.5, 5);
  });

  it('gives nothing when a point has no depth', () => {
    const points = fromAbove(1, 1).map((point) => ({ x: point.x, y: point.y }));
    expect(backAngleDeg(points, 'wrist')).toBeNull();
  });

  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('reported with each pull-apart rep', () => {
  const set = (segments: Segment[], change?: (frame: Frame, index: number) => Frame) => {
    const frames = movement([startHold(), ...segments], { from: HANDS_FRONT });
    return run(pullApart, change ? frames.map(change) : frames);
  };
  // Hands out to 4.2 shoulder widths apart, 1.6 to the side of each shoulder.
  const level = pull();
  const behind = pull({ back: 0.58 }); // 20 degrees behind
  const inFront = pull({ back: -0.58 }); // 20 degrees in front

  it('carries every candidate, with the depth read from the world points and from the picture', () => {
    const { reps } = set(level);
    for (const name of HANDS_BACK_MEASURES) expect(reps[0].measurements[name], name).toBeTypeOf('number');
    expect(RepResult.safeParse(reps[0]).success).toBe(true);
  });

  it('tells level, behind and in front apart on synthetic points', () => {
    const { reps } = set([...level, ...behind, ...inFront]);
    const read = (i: number, name: string) => reps[i].measurements[name];
    for (const name of ['handsBackDegWorld', 'handsBackDegImage', 'elbowsBackDegWorld', 'elbowsBackDegImage']) {
      expect(read(0, name), `${name} level`).toBeCloseTo(0, 0);
      expect(read(1, name), `${name} behind`).toBeGreaterThan(17);
      expect(read(1, name), `${name} behind`).toBeLessThan(21);
      expect(read(2, name), `${name} in front`).toBeLessThan(-17);
      expect(read(1, `${name}Peak`)).toBeGreaterThanOrEqual(read(1, name));
    }
  });

  it('the median holds when one frame of depth jumps, and the peak shows the jump', () => {
    const clean = set(level).reps[0].measurements;
    // One frame in the middle of the stretch where the model puts both wrists far behind.
    const spiked = set(level, (frame, index) => {
      if (index !== 85 || !frame.landmarks || !frame.world) return frame;
      const push = (points: Landmark[], by: number) => points.map((p, i) => (i === POSE.leftWrist || i === POSE.rightWrist ? { ...p, z: (p.z ?? 0) + by } : p));
      return { ...frame, landmarks: push(frame.landmarks, 0.2), world: push(frame.world, 0.6) };
    }).reps[0].measurements;
    expect(spiked.handsBackDegWorld).toBeCloseTo(clean.handsBackDegWorld, 0);
    expect(spiked.handsBackDegImage).toBeCloseTo(clean.handsBackDegImage, 0);
    expect(spiked.handsBackDegWorldPeak).toBeGreaterThan(clean.handsBackDegWorldPeak + 20);
    expect(spiked.handsBackDegImagePeak).toBeGreaterThan(clean.handsBackDegImagePeak + 20);
  });

  it('leaves out the world numbers when the source gives no world points', () => {
    const { reps } = set(level, (frame) => ({ ...frame, world: null }));
    expect(reps[0].measurements.handsBackDegWorld).toBeUndefined();
    expect(reps[0].measurements.handsBackDegImage).toBeTypeOf('number');
  });

  it('the dip needs no depth: hands that pass the shoulders come closer together in the picture, then apart again', () => {
    const outAndBack = set(level).reps[0].measurements.spreadDipAtStretch;
    // Out to 4.2, on behind the shoulders (seen from the front: back in to 3.8), forward to 4.2 again, and home.
    const past: Segment[] = [
      { ms: 800, to: { handSpread: 4.2, handBack: 0 } },
      { ms: 300, to: { handSpread: 3.8, handBack: 0.6 } },
      { ms: 300, to: { handSpread: 4.2, handBack: 0 } },
      { ms: 800, to: { handSpread: 1, handBack: -1.2 } },
      { ms: 700, to: {} },
    ];
    const dipped = set(past).reps[0].measurements.spreadDipAtStretch;
    expect(outAndBack).toBeLessThan(0.025);
    expect(dipped).toBeGreaterThan(0.07);
    expect(dipped).toBeLessThan(0.1);
  });

  it('is judged by nothing: no fault, no cue, no checkpoint, and the shared judge ignores the extra keys', () => {
    const { reps, cues } = set([...behind, ...inFront]);
    expect(reps.map((rep) => rep.faults)).toEqual([[], []]);
    expect(cues).toEqual([null, null]);
    expect(pullApart.checkpoints.map((c) => c.id)).toEqual(['shrug', 'tempo']);
    expect(pullApart.version).toBe('pull-apart-4');
    const judged = judgeRep(reps[0].measurements, pullApart);
    expect(judged).toEqual({ faults: [], metForm: true, notMeasured: [] });
    // Even an absurd value changes nothing.
    expect(judgeRep({ ...reps[0].measurements, handsBackDegWorld: 80 }, pullApart).metForm).toBe(true);
  });

  it('is not reported for the lateral raise', () => {
    const { reps } = run(exerciseById('shoulder-band-lateral-raise'), movement([startHold(), ...raise()]));
    for (const name of HANDS_BACK_MEASURES) expect(reps[0].measurements[name]).toBeUndefined();
  });
});

describe('what happens when the wrists leave the picture at full stretch (reported, not changed)', () => {
  /** The wrists are not seen while the hands are more than `beyond` shoulder widths apart. */
  const attempt = (beyond: number, outMs: number, holdMs: number, backMs: number) => {
    const hide = (frame: Frame): Frame => {
      if (!frame.landmarks) return frame;
      const spread = Math.abs(frame.landmarks[POSE.leftWrist].x - frame.landmarks[POSE.rightWrist].x) / Math.abs(frame.landmarks[POSE.leftShoulder].x - frame.landmarks[POSE.rightShoulder].x);
      if (spread <= beyond) return frame;
      const landmarks = frame.landmarks.map((p, i) => (i === POSE.leftWrist || i === POSE.rightWrist ? { ...p, visibility: 0.1 } : p));
      return { ...frame, landmarks, world: toWorld(landmarks) };
    };
    const frames = movement([startHold(), ...pull({ outMs, holdMs, backMs })], { from: HANDS_FRONT }).map(hide);
    const { reps, discarded, steps } = run(pullApart, frames);
    return { counted: reps.map((rep) => rep.faults.map((f) => f.checkpointId).join()), discarded, statuses: [...new Set(steps.map((s) => s.status))] };
  };

  it('wrists lost before the enter level (3.2) is reached: nothing is counted and nothing is listed as discarded, at any pace', () => {
    for (const [out, hold, back] of [[1000, 1000, 1000], [2500, 1000, 2500], [400, 100, 400]]) {
      expect(attempt(2.9, out, hold, back)).toMatchObject({ counted: [], discarded: [] });
    }
  });

  it('wrists lost past the enter level: the two visible ends of the rep are too short to count; a slow rep leaves one short rep flagged as rushed', () => {
    expect(attempt(3.6, 1000, 1000, 1000)).toMatchObject({ counted: [], discarded: ['too_short', 'too_short'] });
    expect(attempt(3.6, 2500, 1000, 2500)).toMatchObject({ counted: ['tempo'], discarded: ['too_short'] });
  });

  it('the page never says the person is not seen: only the shoulders are needed for that', () => {
    for (const result of [attempt(2.9, 1000, 1000, 1000), attempt(3.6, 2500, 1000, 2500)]) expect(result.statuses).toEqual(['waiting_for_start_position', 'counting']);
  });
});
