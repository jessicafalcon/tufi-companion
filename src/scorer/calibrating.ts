// The exercises being calibrated in the harness, from data/exercises/calibrating/ (D-324).
// The app does not read that folder: `loadExercises` reads only the top level of data/exercises/,
// and moving a file up there is the step that puts it in the app.
//
// This module uses Vite's `import.meta.glob`, which the harness and Vitest have and Next.js does
// not: only the harness and the tests may import it, never anything the app imports.
import { Exercise } from '@/contract';

// No type for `import.meta.glob` is declared here or anywhere in src/: its type is Vite's own,
// which the typecheck already has through Vitest (review of D-324).
const raw: Record<string, unknown> = import.meta.glob('../../data/exercises/calibrating/*.json', { eager: true, import: 'default' });

/** Each calibrating file, by its file name, checked against the contract's shape. */
export const CALIBRATING_FILES: { file: string; exercise: Exercise }[] = Object.entries(raw)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, data]) => ({ file: path.split('/').at(-1) as string, exercise: Exercise.parse(data) }));

export const CALIBRATING_EXERCISES: Exercise[] = CALIBRATING_FILES.map((item) => item.exercise);
