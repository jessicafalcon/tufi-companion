import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/contract';
import { CALIBRATING_EXERCISES } from './calibrating';
import { exerciseById } from './exercises';
import { referenceMotion, type ReferenceMotion } from './index';
import { FRAME_MEASURES } from './measures';
import { run } from './testing/fixtures';
import { TRACE_POINTS } from './trace';
import { POSE, POSE_POINT_COUNT, type Frame, type Landmark } from './types';

const ASPECT = 16 / 9;
const yRaise = CALIBRATING_EXERCISES.find((exercise) => exercise.id === 'standing-y-raise') as Exercise;
const CASES: [Exercise, number][] = [
  [exerciseById('shoulder-band-lateral-raise'), 1],
  [exerciseById('shoulder-band-pull-apart'), 1],
  [exerciseById('neck-side-tilt'), 2],
  [yRaise, 1],
];

/**
 * The motion turned back into frames for the pipeline: the eleven points as seen landmarks, the
 * other pose points unseen. The trace has no head angles; the figure turns the ears by the face
 * tilt, the other way round, so the tilt is read back from the line between the ears (D-327).
 */
function toFrames(motion: ReferenceMotion, startT = 0): Frame[] {
  return motion.frames.map((frame) => {
    const landmarks: Landmark[] = Array.from({ length: POSE_POINT_COUNT }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
    TRACE_POINTS.forEach((name, i) => {
      const [x, y] = frame.points[i];
      landmarks[POSE[name]] = { x: x / ASPECT, y, z: 0, visibility: 0.98 };
    });
    const tilt = -FRAME_MEASURES.earLineTiltDeg.compute(landmarks, ASPECT);
    return { t: startT + frame.t, landmarks, aspect: ASPECT, head: { tilt, turn: 0, nod: 0 } };
  });
}

describe('the reference motion of each exercise (D-071)', () => {
  it('is null for an exercise with no motion', () => {
    expect(referenceMotion('no-such-exercise')).toBeNull();
    expect(referenceMotion('toString')).toBeNull();
  });

  it.each(CASES.map(([exercise, reps]) => [exercise.id, exercise, reps] as const))('%s: counted by the real pipeline with its file, every rep meeting the form, no cue', (_id, exercise, reps) => {
    const motion = referenceMotion(exercise.id) as ReferenceMotion;
    const result = run(exercise, toFrames(motion));
    expect(result.discarded).toEqual([]);
    expect(result.reps).toHaveLength(reps);
    for (const rep of result.reps) {
      expect(rep.faults).toEqual([]);
      expect(rep.metForm).toBe(true);
    }
    expect(result.cues).toEqual(Array(reps).fill(null));
    expect(result.liveCues).toEqual([]);
    expect(result.shown.filter((call) => call.cue !== null)).toEqual([]);
  });

  it.each(CASES.map(([exercise, reps]) => [exercise.id, exercise, reps] as const))('%s: played twice in a row, it counts twice as many clean reps', (_id, exercise, reps) => {
    const motion = referenceMotion(exercise.id) as ReferenceMotion;
    const result = run(exercise, [...toFrames(motion), ...toFrames(motion, motion.durationMs)]);
    expect(result.reps).toHaveLength(2 * reps);
    expect(result.reps.every((rep) => rep.metForm)).toBe(true);
  });

  it.each(CASES.map(([exercise]) => [exercise.id] as const))('%s: eleven finite points inside the picture on every frame, 30 frames a second, and it loops without a jump', (id) => {
    const motion = referenceMotion(id) as ReferenceMotion;
    expect(motion.exerciseId).toBe(id);
    expect(motion.fps).toBe(30);
    expect(motion.durationMs).toBe(Math.round((motion.frames.length * 1000) / 30));
    expect(motion.frames[0].t).toBe(0);
    for (const [i, frame] of motion.frames.entries()) {
      if (i > 0) expect(frame.t).toBeGreaterThan(motion.frames[i - 1].t);
      expect(frame.t).toBeLessThan(motion.durationMs);
      expect(frame.points).toHaveLength(11);
      for (const [x, y] of frame.points) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(ASPECT);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(1);
      }
    }
    expect(motion.frames.at(-1)?.points).toEqual(motion.frames[0].points);
  });

  it('gives each caller its own copy', () => {
    const first = referenceMotion('shoulder-band-lateral-raise') as ReferenceMotion;
    first.frames[0].points[0][0] = 99;
    expect(referenceMotion('shoulder-band-lateral-raise')?.frames[0].points[0][0]).not.toBe(99);
  });

  it('keeps @/scorer free of the MediaPipe library at import: no static import of it in the graph of index.ts', () => {
    const seen = new Set<string>();
    const offenders: string[] = [];
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = readFileSync(file, 'utf8');
      // Static imports and re-exports only: `import('…')` loads later, in the browser, and `import type` is erased.
      for (const match of source.matchAll(/^\s*(?:import|export)\s(?!type\s)[^;]*?from\s+['"]([^'"]+)['"]/gm)) {
        const target = match[1];
        if (target.startsWith('@mediapipe/')) offenders.push(file);
        const base = target.startsWith('@/') ? resolve(__dirname, '..', target.slice(2)) : target.startsWith('.') ? resolve(dirname(file), target) : null;
        if (!base) continue;
        const found = [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')].find((path) => existsSync(path) && !path.endsWith('/'));
        if (found && /\.tsx?$/.test(found)) visit(found);
      }
    };
    visit(resolve(__dirname, 'index.ts'));
    expect(seen.has(resolve(__dirname, 'reference.ts'))).toBe(true);
    expect(offenders).toEqual([]);
  });
});
