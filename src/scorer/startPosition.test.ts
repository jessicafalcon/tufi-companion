// The pull-apart's starting position, seen through a lens.
// With the arms pointing at the camera the hands are nearer the lens than the shoulders, so in
// the picture they look further apart and lower (or higher) than they are. This works out what
// the start measure reads for a person at 1 to 2 m, checks the values approved on 27 Nov 2026
// against it (D-313: start 0.5 to 2.6, enter 3.2, exit 2.8, hands no lower than 1.0), and shows
// that the page tells what is wrong.
import { describe, expect, it } from 'vitest';
import { exerciseById } from './exercises';
import { FRAME_MEASURES, wristDrop } from './measures';
import { run } from './testing/fixtures';
import { HANDS_FRONT, movement, pull, startHold } from './testing/synthetic';
import { ARM, seen, SHOULDERS } from './testing/lens';
import { POSE, type Landmark } from './types';

const pullApart = exerciseById('shoulder-band-pull-apart');
// The measure without the "hands too low" rule, to see the two effects apart.
const spread = (points: Landmark[]) => FRAME_MEASURES.wristSpread.compute(points, 1);

describe('what the start measure reads at each distance, hands truly shoulder-width apart', () => {
  it('reads the distance to the shoulders over the distance to the hands: 2.33 at 1 m, 1.61 at 1.5 m, 1.40 at 2 m', () => {
    expect(spread(seen(1))).toBeCloseTo(1 / (1 - ARM), 2);
    expect(spread(seen(1))).toBeCloseTo(2.33, 2);
    expect(spread(seen(1.25))).toBeCloseTo(1.84, 2);
    expect(spread(seen(1.5))).toBeCloseTo(1.61, 2);
    expect(spread(seen(2))).toBeCloseTo(1.4, 2);
  });

  it('the old range (0.5 to 1.6) was met only from about 1.55 m; the new one (0.5 to 2.6) is met from 1 m', () => {
    expect(spread(seen(1.5))).toBeGreaterThan(1.6);
    expect(spread(seen(1.6))).toBeLessThan(1.6);
    expect(pullApart.start).toMatchObject({ measure: 'chestWristSpread', min: 0.5, max: 2.6, holdMs: 1000 });
    for (const distance of [1.0, 1.25, 1.5, 2.0]) {
      expect(spread(seen(distance)), `${distance} m`).toBeLessThan(2.6);
      expect(spread(seen(distance)), `${distance} m`).toBeGreaterThan(0.5);
    }
    // With the hands a fifth wider than the shoulders: from about 1.1 m.
    expect(spread(seen(1.05, { hands: 1.2 }))).toBeGreaterThan(2.6);
    expect(spread(seen(1.1, { hands: 1.2 }))).toBeLessThan(2.6);
  });

  it("the hands coming back to the front read under the rep's exit level (2.8) from 1 m, and the stretch on a person (4.13 to 4.29) is well over the enter level (3.2)", () => {
    const { enter, exit } = pullApart.repSignal;
    expect([enter, exit]).toEqual([3.2, 2.8]);
    for (const distance of [1.0, 1.25, 1.5, 2.0]) expect(spread(seen(distance))).toBeLessThan(exit);
    expect(exit).toBeGreaterThan(pullApart.start.max as number); // nothing the start accepts can be past the exit level
    expect(4.13).toBeGreaterThan(enter + 0.9);
  });

  it('how low the hands look depends on where the lens is: lower than the shoulders, level, or higher', () => {
    // Hands at chest height, 0.12 m below the shoulders. The limit for "held up in front" is 1.0 (was 0.7).
    expect(wristDrop(seen(1, { lens: -0.3 }), 1)).toBeCloseTo(-0.31, 2); // a laptop on a desk: the hands look above the shoulders
    expect(wristDrop(seen(1, { lens: 0 }), 1)).toBeCloseTo(0.73, 2); // lens level with the shoulders: was over the old limit at 1 m
    expect(wristDrop(seen(1.5, { lens: 0 }), 1)).toBeCloseTo(0.51, 2);
    expect(wristDrop(seen(1, { lens: 0.2 }), 1)).toBeCloseTo(1.43, 2); // lens above the shoulders: still over the limit at 1 m
    expect(wristDrop(seen(1.5, { lens: 0.2 }), 1)).toBeCloseTo(0.83, 2);
    expect(wristDrop(seen(2, { lens: 0.2 }), 1)).toBeCloseTo(0.65, 2);
  });

  it('the arms out to the sides are level with the shoulders in depth, so the stretched reading does not depend on distance', () => {
    // Which is why the peak on a person (4.1 to 4.3) says nothing about the distance.
    const out = (distance: number) => {
      const points = seen(distance);
      const scale = 0.8 / distance;
      points[POSE.leftWrist] = { x: 0.5 + scale * (SHOULDERS / 2 + ARM), y: points[POSE.leftShoulder].y, visibility: 1 };
      points[POSE.rightWrist] = { x: 0.5 - scale * (SHOULDERS / 2 + ARM), y: points[POSE.rightShoulder].y, visibility: 1 };
      return spread(points);
    };
    expect(out(1)).toBeCloseTo(4, 2);
    expect(out(2)).toBeCloseTo(4, 2);
  });
});

describe('the start is accepted where the table says, and refused for hands that are not held up', () => {
  const holding = (points: Landmark[]) => Array.from({ length: 60 }, (_, i) => ({ t: i * 33, landmarks: points, aspect: 1 }));
  const after2s = (points: Landmark[]) => run(pullApart, holding(points)).last;

  it.each([
    [1.0, 2.33],
    [1.25, 1.84],
    [1.5, 1.61],
    [2.0, 1.4],
  ])('at %s m, shoulder-width hands read %s and counting begins after the hold', (distance, reading) => {
    const { steps } = run(pullApart, holding(seen(distance)));
    expect(steps[5].start?.value).toBeCloseTo(reading, 2);
    expect(steps[5].start?.reason).toBeNull();
    expect(steps[steps.length - 1].status).toBe('counting');
  });

  it.each([
    ['a lens 0.3 m below the shoulders', -0.3],
    ['a lens level with the shoulders', 0],
  ])('with %s, accepted at 1 m', (_label, lens) => {
    expect(after2s(seen(1, { lens })).status).toBe('counting');
  });

  it('with a lens 0.2 m above the shoulders, the hands look too low at 1 m and are accepted from 1.5 m', () => {
    expect(after2s(seen(1, { lens: 0.2 })).start).toMatchObject({ reason: 'not_met', detail: 'hands too low: 1.43 shoulder widths below the shoulders, the limit is 1' });
    expect(after2s(seen(1.5, { lens: 0.2 })).status).toBe('counting');
  });

  it('hands hanging by the sides are refused, at any distance and lens height', () => {
    // Wrists straight under the shoulders, an arm's length down, at the shoulders' own distance.
    for (const distance of [1, 1.5, 2]) {
      for (const lens of [-0.3, 0, 0.2]) {
        const points = seen(distance, { lens });
        const scale = 0.8 / distance;
        for (const [wrist, shoulder] of [[POSE.leftWrist, POSE.leftShoulder], [POSE.rightWrist, POSE.rightShoulder]]) {
          points[wrist] = { x: points[shoulder].x, y: points[shoulder].y + scale * ARM, visibility: 1 };
        }
        const step = after2s(points);
        expect(step.status).toBe('waiting_for_start_position');
        expect(step.start?.reason).toBe('not_met');
        expect(wristDrop(points, 1)).toBeCloseTo(1.5, 2);
      }
    }
  });

  it('hands resting in the lap are refused', () => {
    // 0.4 m below the shoulders and 0.3 m nearer the lens, close together.
    for (const distance of [1, 1.5, 2]) {
      for (const lens of [-0.3, 0, 0.2]) {
        const step = after2s(seenLap(distance, lens));
        expect(step.status, `${distance} m, lens ${lens}`).toBe('waiting_for_start_position');
        expect(step.start?.reason).toBe('not_met');
      }
    }
  });

  it('limit: hands held at the belly, elbows bent, are taken for the starting position when the lens is below the shoulders', () => {
    // 0.3 m below the shoulders and 0.25 m nearer the lens: with a laptop on a desk they look only 0.8 below.
    const points = seen(1.5, { below: 0.3, lens: -0.3 });
    const nearer = seenAt(1.5, 0.25, 0.3, -0.3);
    points[POSE.leftWrist] = nearer.left;
    points[POSE.rightWrist] = nearer.right;
    expect(wristDrop(points, 1)).toBeLessThan(1);
    expect(after2s(points).status).toBe('counting');
  });
});

/** Wrists at a given depth in front of the shoulders and height below them, shoulder-width apart. */
function seenAt(distance: number, forward: number, below: number, lens: number): { left: Landmark; right: Landmark } {
  const z = distance - forward;
  const y = -lens - below;
  const project = (x: number): Landmark => ({ x: 0.5 + (0.8 * x) / z, y: 0.5 - (0.8 * y) / z, visibility: 1 });
  return { left: project(SHOULDERS / 2), right: project(-SHOULDERS / 2) };
}

function seenLap(distance: number, lens: number): Landmark[] {
  const points = seen(distance, { lens });
  const lap = seenAt(distance, 0.3, 0.4, lens);
  points[POSE.leftWrist] = { ...lap.left, x: 0.5 + (lap.left.x - 0.5) * 0.4 };
  points[POSE.rightWrist] = { ...lap.right, x: 0.5 + (lap.right.x - 0.5) * 0.4 };
  return points;
}

describe('the page says why the start is not accepted', () => {
  const holding = (points: Landmark[]) => Array.from({ length: 60 }, (_, i) => ({ t: i * 33, landmarks: points, aspect: 1 }));
  const lastStart = (points: Landmark[]) => run(pullApart, holding(points)).last;

  it('too near: the hands read too far apart', () => {
    const step = lastStart(seen(0.9));
    expect(step.status).toBe('waiting_for_start_position');
    expect(step.start).toMatchObject({ reason: 'above_max', detail: 'reads over 2.6' });
    expect(step.start?.value).toBeCloseTo(2.73, 2);
  });

  it('far enough: accepted, and counting begins after the hold', () => {
    const steps = run(pullApart, holding(seen(1.8))).steps;
    expect(steps[5].start).toMatchObject({ reason: null, detail: null });
    expect(steps[5].start?.value).toBeCloseTo(1.46, 2);
    expect(steps[steps.length - 1].status).toBe('counting');
    expect(steps[steps.length - 1].start).toBeNull();
  });

  it('the hands looking too low, with the lens above the shoulders', () => {
    const step = lastStart(seen(1.2, { lens: 0.2 }));
    expect(step.start?.reason).toBe('not_met');
    expect(step.start?.detail).toBe('hands too low: 1.08 shoulder widths below the shoulders, the limit is 1');
  });

  it('a wrist that is not seen, for example hidden behind the hand', () => {
    const points = seen(1.8);
    points[POSE.rightWrist] = { ...points[POSE.rightWrist], visibility: 0.2 };
    expect(lastStart(points).start).toMatchObject({ reason: 'not_met', detail: 'the right wrist is not seen', value: 0 });
    points[POSE.leftWrist] = { ...points[POSE.leftWrist], visibility: 0.2 };
    expect(lastStart(points).start?.detail).toBe('both wrists are not seen');
  });

  it('hands together: too narrow', () => {
    expect(lastStart(seen(2, { hands: 0.2 })).start).toMatchObject({ reason: 'below_min', detail: 'reads under 0.5' });
  });

  it('says nothing once counting, and nothing for a frame where the shoulders are not seen', () => {
    const { steps } = run(pullApart, movement([startHold(), ...pull()], { from: HANDS_FRONT }));
    expect(steps.filter((s) => s.status === 'counting').every((s) => s.start === null)).toBe(true);
    const unseen = seen(1.8).map((p, i) => (i === POSE.leftShoulder ? { ...p, visibility: 0.1 } : p));
    expect(lastStart(unseen).start).toBeNull();
  });
});
