import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Exercise } from '@/contract';
import { CALIBRATING_FILES } from './calibrating';
import { exerciseById, EXERCISES } from './exercises';
import { run } from './testing/fixtures';
import { movement, raise, startHold } from './testing/synthetic';

const dataDir = resolve(__dirname, '../../data');
const database = JSON.parse(readFileSync(resolve(dataDir, 'exercise-database.json'), 'utf8'));
type Researched = { id: string; sources: { url: string }[] };
const researched: Researched[] = (Object.values(database.aches) as Researched[][]).flat();
const locked: { exerciseId: string; sets: number; reps: number }[] = database.locked.routine;

// The top level is what the app loads; data/exercises/calibrating/ is only the harness's (D-324).
// Each file with its path under data/exercises/, so the same checks apply to both.
const ALL_FILES = [
  ...EXERCISES.map((exercise) => ({ path: `${exercise.id}.json`, exercise })),
  ...CALIBRATING_FILES.map(({ file, exercise }) => ({ path: `calibrating/${file}`, exercise })),
];

describe('the exercise files', () => {
  it('are exactly the three exercises Jessica locked, with the locked sets and reps', () => {
    const files = readdirSync(resolve(dataDir, 'exercises')).filter((name) => name.endsWith('.json'));
    expect(files.sort()).toEqual(locked.map((item) => `${item.exerciseId}.json`).sort());
    for (const item of locked) {
      expect(exerciseById(item.exerciseId).target).toEqual({ sets: item.sets, reps: item.reps });
    }
  });

  it('the calibrating folder holds only exercises the app does not have, each named by its id', () => {
    const dir = resolve(dataDir, 'exercises', 'calibrating');
    const onDisk = (() => {
      try {
        return readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
      } catch {
        return [];
      }
    })();
    expect(CALIBRATING_FILES.map((item) => item.file).sort()).toEqual(onDisk);
    for (const { file, exercise } of CALIBRATING_FILES) {
      expect(file).toBe(`${exercise.id}.json`);
      expect(EXERCISES.map((e) => e.id)).not.toContain(exercise.id);
    }
  });

  it.each(ALL_FILES.map(({ path, exercise }) => [path, exercise] as const))('%s has the shape the contract asks for', (path, exercise) => {
    const raw = JSON.parse(readFileSync(resolve(dataDir, 'exercises', path), 'utf8'));
    expect(Exercise.safeParse(raw).success).toBe(true);
    expect(exercise.facing).toBe('front');
    expect(exercise.version.length).toBeGreaterThan(0);
  });

  it.each(ALL_FILES.map((item) => item.exercise).flatMap((exercise) => exercise.checkpoints.map((checkpoint) => [`${exercise.id} / ${checkpoint.id}`, exercise, checkpoint] as const)))(
    '%s: the cue names a source that the research read for this exercise',
    (_label, exercise, checkpoint) => {
      const sources = researched.find((item) => item.id === exercise.id)?.sources.map((source) => source.url) ?? [];
      expect(sources).toContain(checkpoint.cue.sourceUrl);
      expect(checkpoint.cue.sourceName.length).toBeGreaterThan(10);
      // A cue is one short sentence about the movement.
      expect(checkpoint.cue.text.length).toBeLessThanOrEqual(70);
      expect(checkpoint.cue.text).not.toMatch(/pain|injur|heal|cure|treat|diagnos|because/i);
      // Every threshold says how it was chosen.
      expect(checkpoint.chosenBy.length).toBeGreaterThan(20);
    },
  );

  it('give each cue of an exercise its own priority: shrug, then range, then tempo', () => {
    // Two rows may share a priority only when they show the same cue (the side tilt's two shoulders, D-318):
    // which of them is "first" then changes nothing on screen.
    for (const { exercise } of ALL_FILES) {
      const cueOfPriority = new Map<number, string>();
      for (const checkpoint of exercise.checkpoints) {
        expect([exercise.id, checkpoint.priority, cueOfPriority.get(checkpoint.priority) ?? checkpoint.cue.text]).toEqual([exercise.id, checkpoint.priority, checkpoint.cue.text]);
        cueOfPriority.set(checkpoint.priority, checkpoint.cue.text);
      }
      const ids = exercise.checkpoints.map((checkpoint) => checkpoint.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    const order = [...exerciseById('shoulder-band-lateral-raise').checkpoints].sort((a, b) => a.priority - b.priority).map((c) => c.id);
    expect(order).toEqual(['shrug', 'range', 'tempo']);
  });

  it('say so in the source name where the support is weak or partial', () => {
    for (const checkpoint of exerciseById('shoulder-band-pull-apart').checkpoints) {
      expect(checkpoint.cue.sourceName).toContain('weak support');
    }
    const range = exerciseById('shoulder-band-lateral-raise').checkpoints.find((c) => c.id === 'range');
    expect(range?.cue.sourceName).toContain('partial support');
  });
});

describe('changing a row changes the cue', () => {
  const lateralRaise = exerciseById('shoulder-band-lateral-raise');
  // Two clean raises, then one well above shoulder height.
  const frames = movement([startHold(), ...raise(), ...raise(), ...raise({ peakDeg: 125 })]);
  const withRange = (change: (row: Exercise['checkpoints'][number]) => Exercise['checkpoints'][number]): Exercise => ({
    ...lateralRaise,
    checkpoints: lateralRaise.checkpoints.map((row) => (row.id === 'range' ? change(row) : row)),
  });

  it('shows the cue text that is in the file', () => {
    const { cues, reps } = run(lateralRaise, frames);
    const row = lateralRaise.checkpoints.find((c) => c.id === 'range');
    expect(cues).toEqual([null, null, row?.cue.text]);
    expect(reps[2].faults.map((f) => f.checkpointId)).toEqual(['range']);
  });

  it('shows the new text when the row is reworded', () => {
    const edited = withRange((row) => ({ ...row, cue: { ...row.cue, text: 'Hands no higher than your shoulders.' } }));
    expect(run(edited, frames).cues).toEqual([null, null, 'Hands no higher than your shoulders.']);
  });

  it('shows no cue when the threshold in the row is raised above what was done', () => {
    const edited = withRange((row) => ({ ...row, threshold: 130 }));
    const { cues, reps } = run(edited, frames);
    expect(cues).toEqual([null, null, null]);
    expect(reps[2].metForm).toBe(true);
  });

  it('flags the clean raises too when the threshold in the row is lowered', () => {
    const edited = withRange((row) => ({ ...row, threshold: 70 }));
    expect(run(edited, frames).cues).toEqual([row().cue.text, row().cue.text, row().cue.text]);
    function row() {
      return edited.checkpoints.find((c) => c.id === 'range') as Exercise['checkpoints'][number];
    }
  });
});
