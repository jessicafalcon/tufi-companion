import { describe, expect, it } from 'vitest';
import { correlation, formatReport, hold, percentile, rate, spread, sweep, type TiltReading } from './spikeStats';

const reading = (t: number, faceTilt: number | null, ear: number | null): TiltReading => ({
  t,
  face: faceTilt === null ? null : { tilt: faceTilt, turn: 0, nod: 0 },
  ear,
});

describe('spike arithmetic', () => {
  it('gives the mean and the jitter of a set of readings', () => {
    expect(spread([2, 4, 4, 4, 5, 5, 7, 9])).toMatchObject({ n: 8, mean: 5, sd: 2, min: 2, max: 9 });
    expect(spread([])).toBeNull();
  });

  it('gives percentiles', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile([], 50)).toBeNull();
  });

  it('gives the frame rate of a phase from its frames', () => {
    const result = rate('pose alone', Array.from({ length: 300 }, () => 12), 10);
    expect(result).toMatchObject({ frames: 300, fps: 30, medianMs: 12, p95Ms: 12 });
  });

  it('measures a hold only after the person has had time to get into position', () => {
    const readings = [reading(0, 0, 0), reading(1000, 10, 9), reading(3000, 30, 28), reading(4000, 32, 30), reading(5000, null, null)];
    const result = hold('tilted', readings, 3000);
    expect(result.face).toMatchObject({ n: 2, mean: 31, sd: 1 });
    expect(result.ear).toMatchObject({ n: 2, mean: 29 });
    expect(result.faceLostPct).toBeCloseTo(33.33, 1);
    expect(result.earLostPct).toBeCloseTo(33.33, 1);
  });

  it('compares the two readings over a sweep, whatever their signs', () => {
    const angles = Array.from({ length: 60 }, (_, i) => 30 * Math.sin(i / 6));
    const same = sweep(angles.map((a, i) => reading(i * 33, a, a * 0.9)));
    expect(same.correlation).toBeCloseTo(1, 5);
    expect(same.meanAbsDifference).toBeLessThan(3);
    const mirrored = sweep(angles.map((a, i) => reading(i * 33, a, -a)));
    expect(mirrored.correlation).toBeCloseTo(-1, 5);
    expect(mirrored.meanAbsDifference).toBeCloseTo(0, 5);
    expect(correlation([1, 1, 1], [1, 2, 3])).toBeNull();
  });

  it('writes a block that says so when it was not a person at the camera', () => {
    const base = {
      when: '2026-11-27T10:00:00.000Z',
      browser: 'test',
      camera: '1280x720',
      delegates: 'pose GPU, face GPU',
      rates: [rate('pose alone', [10, 12, 14], 0.1)],
      holds: [hold('upright', [reading(0, 1, 2)], 0)],
      sweep: null,
    };
    expect(formatReport({ ...base, source: 'clip' })).toContain('NOT a person at the camera');
    const text = formatReport({ ...base, source: 'camera' });
    expect(text).not.toContain('NOT a person');
    expect(text).toContain('pose alone');
    expect(text).toContain('30.0 fps');
  });
});
