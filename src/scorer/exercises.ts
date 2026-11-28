// The exercise files in data/exercises/, checked against the contract's shape.
// In the app the session screen receives the exercises from the server (POST /member/session/start).
// The harness and the tests read the files directly through this module.
import { Exercise } from '@/contract';
import sideTilt from '../../data/exercises/neck-side-tilt.json';
import lateralRaise from '../../data/exercises/shoulder-band-lateral-raise.json';
import pullApart from '../../data/exercises/shoulder-band-pull-apart.json';

/** In the order they are built and shown: lateral raise, pull-apart, side tilt. */
export const EXERCISES: Exercise[] = [lateralRaise, pullApart, sideTilt].map((file) => Exercise.parse(file));

export function exerciseById(id: string): Exercise {
  const found = EXERCISES.find((exercise) => exercise.id === id);
  if (!found) throw new Error(`No exercise file for "${id}".`);
  return found;
}
