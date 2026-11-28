// The neck side tilt (task 3.3) on made-up points: the head's angle as the face model gives it,
// and the pose model's shoulders. Nobody was at the camera for any of this.
import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/contract';
import { judgeRep, judgeStoredRep } from '@/domain/judge';
import { physicianLog } from '@/domain/physician-log';
import { measurementsFor } from '@/domain/seed';
import { chooseCue } from './cue';
import { unmeasuredCheckpoints } from './detectors';
import { exerciseById } from './exercises';
import { FRAME_MEASURES, readsHead } from './measures';
import { run } from './testing/fixtures';
import { movement, pull, raise, seatedPose, startHold, tilt, HANDS_FRONT, type Segment } from './testing/synthetic';
import type { Frame } from './types';

const sideTilt = exerciseById('neck-side-tilt');
const RIGHT = 35;
const LEFT = -35;
const faultsOf = (frames: Frame[], exercise: Exercise = sideTilt) => run(exercise, frames).reps.map((rep) => rep.faults.map((fault) => fault.checkpointId));

describe('the side tilt file', () => {
  it('has a measure behind every checkpoint, and its numbers are the ones that were decided', () => {
    expect(unmeasuredCheckpoints(sideTilt)).toEqual([]);
    expect(sideTilt.start).toMatchObject({ measure: 'headTiltAbsDeg', max: 8, holdMs: 1000 });
    expect(sideTilt.repSignal).toEqual({ measure: 'headTiltAbsDeg', enter: 20, exit: 10 });
    expect(sideTilt.checkpoints.map((c) => [c.id, c.measure, c.limit, c.threshold, c.margin])).toEqual([
      ['shoulder-lift-opposite-side', 'shoulderLiftOppositeSide', 'max', 0.09, 0.015],
      ['shoulder-lift-same-side', 'shoulderLiftSameSide', 'max', 0.04, 0.005],
      ['hold', 'holdMs', 'min', 5000, 2000],
    ]);
    expect(sideTilt.checkpoints.map((c) => c.priority)).toEqual([1, 1, 2]);
    expect(sideTilt.version).toBe('side-tilt-2');
    expect(sideTilt.target).toEqual({ sets: 1, reps: 6 });
  });

  it('names the face model exactly when it is read from the head, and the others name the pose model', () => {
    for (const id of ['neck-side-tilt', 'shoulder-band-lateral-raise', 'shoulder-band-pull-apart']) {
      const exercise = exerciseById(id);
      expect([id, exercise.model]).toEqual([id, readsHead(exercise) ? 'face' : 'pose']);
    }
    expect(sideTilt.model).toBe('face');
  });
});

describe('the head tilt measures', () => {
  const points = seatedPose();
  it('read the face model: positive to the person’s right, and the absolute one counts both sides', () => {
    expect(FRAME_MEASURES.headTiltDeg.compute(points, 1, { tilt: 38.4, turn: 0, nod: 0 })).toBe(38.4);
    expect(FRAME_MEASURES.headTiltDeg.compute(points, 1, { tilt: -37.1, turn: 0, nod: 0 })).toBe(-37.1);
    expect(FRAME_MEASURES.headTiltAbsDeg.compute(points, 1, { tilt: 38.4, turn: 0, nod: 0 })).toBe(38.4);
    expect(FRAME_MEASURES.headTiltAbsDeg.compute(points, 1, { tilt: -37.1, turn: 0, nod: 0 })).toBe(37.1);
    expect(FRAME_MEASURES.headTiltAbsDeg.needsHead).toBe(true);
  });
});

describe('six tilts, three to each side', () => {
  const six = movement([startHold(), ...[RIGHT, LEFT, RIGHT, LEFT, RIGHT, LEFT].flatMap((toDeg) => tilt({ toDeg }))]);
  const { reps, cues, discarded, steps } = run(sideTilt, six);

  it('are counted, one rep per tilt, and every one is clean', () => {
    expect(reps).toHaveLength(6);
    expect(discarded).toEqual([]);
    expect(reps.map((rep) => rep.metForm)).toEqual([true, true, true, true, true, true]);
    expect(cues).toEqual([null, null, null, null, null, null]);
    expect(reps.map((rep) => rep.repIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(reps[0].exerciseVersion).toBe('side-tilt-2');
  });

  it('carry which side each was: the signed peak, and 1 for the right, -1 for the left', () => {
    expect(reps.map((rep) => rep.measurements.tiltSide)).toEqual([1, -1, 1, -1, 1, -1]);
    for (const rep of reps) {
      expect(rep.measurements.headTiltSignedPeakDeg).toBeCloseTo(35 * rep.measurements.tiltSide, 0);
      expect(rep.measurements.headTiltAbsDegPeak).toBeCloseTo(35, 0);
    }
  });

  it('report the hold twice, each shoulder by its side, and the frame rate', () => {
    for (const rep of reps) {
      expect(Object.keys(rep.measurements).sort()).toEqual(
        [
          'fps',
          'headTiltAbsDegPeak',
          'headTiltSignedPeakDeg',
          'holdMs',
          'lowerMs',
          'raiseMs',
          'repMs',
          'shoulderLiftOppositeSide',
          'shoulderLiftOppositeSideHeld',
          'shoulderLiftRatio',
          'shoulderLiftSameSide',
          'shoulderLiftSameSideHeld',
          'tiltSide',
          'tiltedMs',
        ].sort(),
      );
      // Shoulders that did not move read no lift at all.
      expect(Math.abs(rep.measurements.shoulderLiftRatio)).toBeLessThan(0.005);
      expect(rep.measurements.holdMs).toBeGreaterThan(5000);
      expect(rep.measurements.tiltedMs).toBeGreaterThan(rep.measurements.holdMs);
      expect(rep.measurements.fps).toBeGreaterThan(29);
    }
  });

  it('count nothing before the starting position has been held, and say "counting" only after', () => {
    const firstCounting = steps.findIndex((step) => step.status === 'counting');
    expect(six[firstCounting].t).toBeGreaterThanOrEqual(1000);
    expect(six[firstCounting].t).toBeLessThan(1200);
    expect(steps.slice(0, firstCounting).every((step) => step.status === 'waiting_for_start_position' && step.counted === 0)).toBe(true);
  });
});

describe('a shoulder lifted during the tilt', () => {
  const lifted = (toDeg: number, side: 'same' | 'opposite', by = 0.2) => movement([startHold(), ...tilt({ toDeg }), ...tilt({ toDeg, lift: { side, by } }), ...tilt({ toDeg })]);

  it.each([
    ['right', RIGHT, 'same'],
    ['right', RIGHT, 'opposite'],
    ['left', LEFT, 'same'],
    ['left', LEFT, 'opposite'],
  ] as const)('tilt to the %s (%i), the %s-side shoulder lifted: that rep is flagged and the clean ones are not', (_name, toDeg, side) => {
    const { reps, cues } = run(sideTilt, lifted(toDeg, side));
    // Each shoulder has its own row (D-318), and both rows carry the same cue.
    expect(reps.map((rep) => rep.faults.map((fault) => fault.checkpointId))).toEqual([[], [`shoulder-lift-${side}-side`], []]);
    expect(cues).toEqual([null, 'Keep your shoulders low: only your head moves.', null]);

    const m = reps[1].measurements;
    expect(m.shoulderLiftRatio).toBeCloseTo(0.2, 2);
    // The lift is reported on the shoulder that made it, named by the side of the tilt.
    expect(m[side === 'same' ? 'shoulderLiftSameSide' : 'shoulderLiftOppositeSide']).toBeCloseTo(0.2, 2);
    expect(m[side === 'same' ? 'shoulderLiftOppositeSide' : 'shoulderLiftSameSide']).toBeCloseTo(0, 2);
    expect(m[side === 'same' ? 'shoulderLiftSameSideHeld' : 'shoulderLiftOppositeSideHeld']).toBeCloseTo(0.2, 2);
    expect(m.tiltSide).toBe(toDeg > 0 ? 1 : -1);
  });

  it.each([RIGHT, LEFT])('each shoulder is judged against its own line: what read clean on a person passes, the lowest she lifted does not (tilt to %i)', (toDeg) => {
    const one = (side: 'same' | 'opposite', by: number) => faultsOf(movement([startHold(), ...tilt({ toDeg, lift: { side, by } })]));
    // The shoulder the ear goes towards: flagged above 0.045.
    expect(one('same', 0.03)).toEqual([[]]);
    expect(one('same', 0.06)).toEqual([['shoulder-lift-same-side']]);
    // The other shoulder: flagged above 0.105. What passes there would be flagged on the same side.
    expect(one('opposite', 0.074)).toEqual([[]]);
    expect(one('opposite', 0.137)).toEqual([['shoulder-lift-opposite-side']]);
    expect(one('same', 0.074)).toEqual([['shoulder-lift-same-side']]);
  });

  it('both shoulders lifted is flagged too', () => {
    const both: Segment[] = [
      { ms: 1000, to: { faceTiltDeg: RIGHT, liftLeft: 0.2, liftRight: 0.2 } },
      { ms: 5000, to: {} },
      { ms: 1000, to: { faceTiltDeg: 0, liftLeft: 0, liftRight: 0 } },
      { ms: 1500, to: {} },
    ];
    // Two faults on the rep, one cue: the two rows say the same thing.
    const { reps, cues, liveCues } = run(sideTilt, movement([startHold(), ...both]));
    expect(reps[0].faults.map((fault) => fault.checkpointId)).toEqual(['shoulder-lift-opposite-side', 'shoulder-lift-same-side']);
    expect(cues).toEqual(['Keep your shoulders low: only your head moves.']);
    // During the rep the cue shows once, not once per shoulder.
    expect(liveCues.map((cue) => cue.text)).toEqual(['Keep your shoulders low: only your head moves.']);
  });
});

describe('a clean tilt with still shoulders', () => {
  it('reads no lift although the ears swing through 35 degrees', () => {
    const frames = movement([startHold(), ...tilt({ toDeg: RIGHT }), ...tilt({ toDeg: LEFT })]);
    // The ears do move in these frames: the detector must not read them.
    const upright = frames[0].landmarks as NonNullable<Frame['landmarks']>;
    const tilted = frames.find((frame) => frame.head?.tilt === RIGHT)?.landmarks as NonNullable<Frame['landmarks']>;
    expect(Math.abs(tilted[7].y - upright[7].y)).toBeGreaterThan(0.01);
    const { reps } = run(sideTilt, frames);
    expect(reps.map((rep) => rep.measurements.shoulderLiftRatio)).toEqual([0, 0]);
    expect(reps.every((rep) => rep.metForm)).toBe(true);
  });

  it('is not flagged when the shoulder points wobble a little, or the tilted-side point drifts by 0.02', () => {
    // What a model may do as the head tilts: its shoulder points move without the shoulders moving.
    // On one person the same-side point read up to 0.030 on a clean tilt, against a line of 0.045 (D-318):
    // a drift of 0.02 with a wobble of a pixel or two on top passes; much more would not.
    let n = 0;
    const wobble = movement([startHold(), ...tilt({ toDeg: RIGHT, lift: { side: 'same', by: 0.02 } }), ...tilt({ toDeg: LEFT, lift: { side: 'same', by: 0.02 } })]).map((frame) => ({
      ...frame,
      landmarks: frame.landmarks?.map((point, index) => (index === 11 || index === 12 ? { ...point, y: point.y + (((n++ * 7) % 5) - 2) * 0.0008 } : point)) ?? null,
    }));
    const { reps } = run(sideTilt, wobble);
    expect(reps).toHaveLength(2);
    expect(reps.map((rep) => rep.faults)).toEqual([[], []]);
    expect(reps[0].measurements.shoulderLiftRatio).toBeLessThan(0.1);
  });
});

describe('the hold', () => {
  const held = (holdMs: number, toDeg = RIGHT) => run(sideTilt, movement([startHold(), ...tilt({ toDeg, holdMs })])).reps[0];

  it.each([RIGHT, LEFT])('a tilt held for about two seconds is flagged for the hold, one held for four or six is not (tilt to %i)', (toDeg) => {
    const short = held(1500, toDeg);
    expect(short.measurements.holdMs).toBeLessThan(3000);
    expect(short.faults.map((fault) => fault.checkpointId)).toEqual(['hold']);

    for (const holdMs of [3500, 5500]) {
      const long = held(holdMs, toDeg);
      expect(long.measurements.holdMs).toBeGreaterThanOrEqual(3000);
      expect(long.faults).toEqual([]);
    }
  });

  it('shows the hold’s cue, and the shoulder’s cue first when both are wrong', () => {
    const quick = run(sideTilt, movement([startHold(), ...tilt({ holdMs: 500 })]));
    expect(quick.cues).toEqual(['Stay in the tilt a little longer.']);
    const both = run(sideTilt, movement([startHold(), ...tilt({ holdMs: 500, lift: { side: 'opposite', by: 0.2 } })]));
    expect(both.reps[0].faults.map((fault) => fault.checkpointId)).toEqual(['shoulder-lift-opposite-side', 'hold']);
    expect(both.cues).toEqual(['Keep your shoulders low: only your head moves.']);
  });

  it('limit, shown and not hidden: a tilt that sinks deeper while held reads a short `holdMs`, and `tiltedMs` reads the whole of it', () => {
    // Over to 28 degrees, then slowly on to 36 during five seconds. The top band is the last part only.
    const sinking: Segment[] = [
      { ms: 1000, to: { faceTiltDeg: 28 } },
      { ms: 5000, to: { faceTiltDeg: 36 } },
      { ms: 1000, to: { faceTiltDeg: 0 } },
      { ms: 1500, to: {} },
    ];
    const rep = run(sideTilt, movement([startHold(), ...sinking])).reps[0];
    expect(rep.measurements.tiltedMs).toBeGreaterThan(5000);
    expect(rep.measurements.holdMs).toBeLessThan(3000);
    expect(rep.faults.map((fault) => fault.checkpointId)).toEqual(['hold']);
  });
});

describe('nothing is counted', () => {
  it('while the head stays upright, however long, with a little sway', () => {
    const sway: Segment[] = Array.from({ length: 10 }, (_, i) => ({ ms: 1000, to: { faceTiltDeg: i % 2 === 0 ? 7 : -7 } }));
    const { reps, last } = run(sideTilt, movement([startHold(), ...sway]));
    expect(reps).toEqual([]);
    expect(last.counted).toBe(0);
    expect(last.status).toBe('counting');
  });

  it('for a lean of the head that stays under the enter level', () => {
    const { reps } = run(sideTilt, movement([startHold(), { ms: 800, to: { faceTiltDeg: 18 } }, { ms: 2000, to: {} }, { ms: 800, to: { faceTiltDeg: 0 } }, { ms: 500, to: {} }]));
    expect(reps).toEqual([]);
  });

  it('before the starting position: a head that is already tilted when the exercise starts has to come upright first', () => {
    const frames = movement([{ ms: 3000, to: {} }, { ms: 1000, to: { faceTiltDeg: 0 } }, { ms: 500, to: {} }, { ms: 1200, to: {} }, ...tilt({ toDeg: LEFT })], { from: { faceTiltDeg: 35 } });
    const { reps, steps } = run(sideTilt, frames);
    // Three seconds held at 35 degrees are not a rep, and the way back up is not one either.
    expect(steps.filter((step, index) => frames[index].t < 4000).every((step) => step.status === 'waiting_for_start_position')).toBe(true);
    expect(reps).toHaveLength(1);
    expect(reps[0].measurements.tiltSide).toBe(-1);
  });

  it('between exercises: arm raises and band pulls, with the head upright, count no tilt', () => {
    const others = movement([startHold(), ...raise(), ...raise(), { ms: 300, to: HANDS_FRONT }, ...pull(), ...pull(), { ms: 800, to: { handSpread: 0 } }, startHold()]);
    const { reps, last } = run(sideTilt, others);
    expect(reps).toEqual([]);
    expect(last.status).toBe('counting');
  });

  it('between exercises: the tilts of the side tilt count nothing for the lateral raise', () => {
    const tilts = movement([startHold(), ...tilt({ toDeg: RIGHT }), ...tilt({ toDeg: LEFT })]);
    expect(run(exerciseById('shoulder-band-lateral-raise'), tilts).reps).toEqual([]);
  });

  it('when the face is not found: no frame is usable, the status says the person is not seen, and nothing counts', () => {
    const noFace = movement([startHold(), ...tilt()]).map((frame) => ({ ...frame, head: null }));
    const { reps, last, steps } = run(sideTilt, noFace);
    expect(reps).toEqual([]);
    expect(steps.every((step) => !step.usable)).toBe(true);
    expect(last.status).toBe('not_visible');
  });

  it('for a tilt during which the face is lost for more than a fifth of the frames: it is discarded, not judged', () => {
    const frames = movement([startHold(), ...tilt({ holdMs: 3000 })]).map((frame) => (frame.t > 3000 && frame.t < 4500 ? { ...frame, head: null } : frame));
    const { reps, discarded } = run(sideTilt, frames);
    expect(reps).toEqual([]);
    expect(discarded).toEqual(['low_visibility']);
  });
});

describe('the shoulders’ starting height', () => {
  it('is taken again between tilts: a person who sits up taller after the first tilt is not flagged on the later ones', () => {
    const taller: Segment[] = [{ ms: 600, to: { liftLeft: 0.2, liftRight: 0.2 } }, { ms: 1500, to: {} }];
    const settled = (toDeg: number): Segment[] => [
      { ms: 1000, to: { faceTiltDeg: toDeg } },
      { ms: 5000, to: {} },
      { ms: 1000, to: { faceTiltDeg: 0 } },
      { ms: 1500, to: {} },
    ];
    const { reps } = run(sideTilt, movement([startHold(), ...settled(RIGHT), ...taller, ...settled(LEFT), ...settled(RIGHT)]));
    expect(reps).toHaveLength(3);
    expect(reps.map((rep) => rep.faults)).toEqual([[], [], []]);
    expect(Math.abs(reps[1].measurements.shoulderLiftRatio)).toBeLessThan(0.01);
  });

  it('limit: a shoulder already lifted while upright, and kept there, is not seen as a lift', () => {
    const { reps } = run(sideTilt, movement([startHold(), ...tilt()], { from: { liftRight: 0.2 } }));
    expect(reps[0].faults).toEqual([]);
  });
});

describe('the run of 27 Nov 2026: ten tilts labelled by the person who did them (D-318)', () => {
  // The highest each shoulder came, in shoulder widths, as the scorer reported it at the camera.
  // One person, one run. Two more tilts she marked as done wrong are left out.
  const RUN = [
    { tilt: 1, to: 'right', did: 'clean', same: 0.003, opposite: 0.018 },
    { tilt: 2, to: 'left', did: 'clean', same: -0.011, opposite: 0.056 },
    { tilt: 3, to: 'right', did: 'same-side shoulder lifted', same: 0.06, opposite: 0.092 },
    { tilt: 4, to: 'left', did: 'same-side shoulder lifted', same: 0.109, opposite: 0.103 },
    { tilt: 5, to: 'right', did: 'opposite shoulder lifted', same: 0.004, opposite: 0.137 },
    { tilt: 6, to: 'left', did: 'opposite shoulder lifted', same: -0.002, opposite: 0.163 },
    { tilt: 7, to: 'right', did: 'clean, short hold', same: 0.03, opposite: 0.062 },
    { tilt: 8, to: 'left', did: 'clean, short hold', same: 0.026, opposite: 0.074 },
    { tilt: 9, to: 'right', did: 'clean', same: -0.007, opposite: 0.044 },
    { tilt: 10, to: 'left', did: 'clean', same: -0.015, opposite: 0.049 },
  ] as const;
  const measured = (row: (typeof RUN)[number]) => ({ shoulderLiftSameSide: row.same, shoulderLiftOppositeSide: row.opposite, shoulderLiftRatio: Math.max(row.same, row.opposite) });
  const shoulderFaults = (row: (typeof RUN)[number], exercise: Pick<Exercise, 'checkpoints'> = sideTilt) =>
    judgeRep(measured(row), exercise)
      .faults.map((fault) => fault.checkpointId)
      .filter((id) => id.startsWith('shoulder-lift'));

  it('tilts 3 to 6 are flagged for the shoulder, each on the shoulder she lifted, and the six others are not', () => {
    expect(RUN.map((row) => [row.tilt, shoulderFaults(row)])).toEqual([
      [1, []],
      [2, []],
      [3, ['shoulder-lift-same-side']],
      [4, ['shoulder-lift-same-side']],
      [5, ['shoulder-lift-opposite-side']],
      [6, ['shoulder-lift-opposite-side']],
      [7, []],
      [8, []],
      [9, []],
      [10, []],
    ]);
  });

  it('every flagged tilt shows the one shoulder cue, and a clean one shows none', () => {
    for (const row of RUN) {
      const cue = chooseCue(judgeRep(measured(row), sideTilt).faults, sideTilt);
      expect([row.tilt, cue?.text ?? null]).toEqual([row.tilt, row.did.includes('lifted') ? 'Keep your shoulders low: only your head moves.' : null]);
    }
  });

  it('under the one line of side-tilt-1 (the higher shoulder, flagged over 0.13) tilts 3 and 4 were missed', () => {
    const before: Pick<Exercise, 'checkpoints'> = { checkpoints: [{ ...sideTilt.checkpoints[0], id: 'shoulder-lift', measure: 'shoulderLiftRatio', threshold: 0.1, margin: 0.03 }] };
    expect(RUN.filter((row) => shoulderFaults(row, before).length > 0).map((row) => row.tilt)).toEqual([5, 6]);
  });

  it('how narrow it is: the distance from the line to the nearest tilt on each side of it', () => {
    const line = (id: string) => {
      const row = sideTilt.checkpoints.find((checkpoint) => checkpoint.id === id)!;
      return row.threshold + row.margin;
    };
    const sameLine = line('shoulder-lift-same-side');
    const oppositeLine = line('shoulder-lift-opposite-side');
    expect(sameLine).toBeCloseTo(0.045, 6);
    expect(oppositeLine).toBeCloseTo(0.105, 6);
    // Same side: the highest clean tilt read 0.030 and the lowest lifted one 0.060. 0.015 either way.
    expect(sameLine - Math.max(...RUN.filter((row) => row.did !== 'same-side shoulder lifted').map((row) => row.same))).toBeCloseTo(0.015, 6);
    expect(Math.min(...RUN.filter((row) => row.did === 'same-side shoulder lifted').map((row) => row.same)) - sameLine).toBeCloseTo(0.015, 6);
    // Opposite side: the highest clean tilt read 0.074 and the lowest lifted one 0.137.
    expect(oppositeLine - Math.max(...RUN.filter((row) => row.did.startsWith('clean')).map((row) => row.opposite))).toBeCloseTo(0.031, 6);
    expect(Math.min(...RUN.filter((row) => row.did === 'opposite shoulder lifted').map((row) => row.opposite)) - oppositeLine).toBeCloseTo(0.032, 6);
    // With the same-side shoulder lifted, the opposite one read 0.092 and 0.103: 0.002 under its own line on tilt 4.
    expect(oppositeLine - 0.103).toBeCloseTo(0.002, 6);
  });

  it('the hold as she did it: 400 and 634 ms are flagged, 4,230 and 5,733 ms are not', () => {
    const holdFault = (holdMs: number) => judgeRep({ holdMs }, sideTilt).faults.map((fault) => fault.checkpointId);
    expect([400, 634].map(holdFault)).toEqual([['hold'], ['hold']]);
    expect([4230, 5733].map(holdFault)).toEqual([[], []]);
  });
});

describe('what the rest of the app does with two shoulder rows (read-only checks of other lanes’ code)', () => {
  it('the seed’s and the stand-in’s reps: a good rep sits on both lines and is clean, a faulty one is past the first row', () => {
    const good = measurementsFor(sideTilt, 'good');
    expect(good).toEqual({ shoulderLiftOppositeSide: 0.09, shoulderLiftSameSide: 0.04, holdMs: 5000 });
    expect(judgeRep(good, sideTilt)).toEqual({ faults: [], metForm: true, notMeasured: [] });
    const faulty = judgeRep(measurementsFor(sideTilt, 'faulty'), sideTilt);
    // The id the seeded and the demo's faulty side tilts now carry. It was 'shoulder-lift'.
    expect(faulty.faults.map((fault) => fault.checkpointId)).toEqual(['shoulder-lift-opposite-side']);
    expect(faulty.faults[0].offBy).toBeCloseTo(0.0375, 6);
  });

  it('the physician log counts each shoulder under its own id, and a rep with both lifted once under each', () => {
    const rep = (id: string, same: number, opposite: number) => ({ id, exerciseId: sideTilt.id, measurements: { shoulderLiftSameSide: same, shoulderLiftOppositeSide: opposite, holdMs: 5000 }, hasTrace: false });
    const log = physicianLog({
      routine: { exercises: [{ exerciseId: sideTilt.id, sets: 1, reps: 6 }], status: 'validated', validatedBy: null },
      days: [{ day: '2026-11-28', isSample: false, reps: [rep('a', 0, 0.05), rep('b', 0.06, 0.092), rep('c', 0.109, 0.103), rep('d', 0.004, 0.137), rep('e', 0.2, 0.2), rep('f', 0, 0.05)] }],
      exercises: { [sideTilt.id]: sideTilt },
      traceOptIn: false,
    });
    const [exercise] = log.days[0].exercises;
    expect([exercise.detected, exercise.metForm]).toEqual([6, 2]);
    // Four reps had a shoulder fault; the two counts add up to five, because rep 'e' is in both.
    expect(exercise.faults.map((fault) => [fault.checkpointId, fault.count]).sort()).toEqual([
      ['shoulder-lift-opposite-side', 2],
      ['shoulder-lift-same-side', 3],
    ]);
  });

  it('a rep stored under side-tilt-1 already carries both measures, so it is judged again under side-tilt-2', () => {
    const stored = run(sideTilt, movement([startHold(), ...tilt({ toDeg: RIGHT, lift: { side: 'same', by: 0.08 } })])).reps[0].measurements;
    expect(Object.keys(stored)).toEqual(expect.arrayContaining(['shoulderLiftRatio', 'shoulderLiftSameSide', 'shoulderLiftOppositeSide']));
    // 0.08 on the same side: clean under the old line (0.13 on the higher shoulder), flagged under the new one.
    expect(stored.shoulderLiftRatio).toBeLessThan(0.13);
    expect(judgeStoredRep(stored, sideTilt).faults.map((fault) => fault.checkpointId)).toEqual(['shoulder-lift-same-side']);
  });
});
