// Between two exercises (task 3.6). The session screen stops the scorer when a set ends and
// starts it with the next exercise. From then on nothing is counted until that exercise's own
// starting position has been held, so picking up or putting down the band adds no rep. This
// file is the words shown while waiting: what comes next, and how to begin.
import type { Exercise } from '@/contract';
import { FRAME_MEASURES } from './measures';
import type { StartReading } from './pipeline';
import type { ScorerSettings } from './settings';

/**
 * The words the camera panel shows to the member. A wording here is Jessica's to approve:
 * `sitFurtherBack` was approved on 27 Nov 2026 (D-314), `next` is in use since task 3.6.
 */
export const PANEL_TEXTS = {
  next: (exerciseName: string) => `Next: ${exerciseName}`,
  sitFurtherBack: 'Sit a little further back',
} as const;

export type WaitingView = {
  /** "Next: Band pull-apart" */
  title: string;
  /** The exercise file's description of the starting position. */
  instruction: string;
  /** What is needed before counting starts, for example "elastic band". Null when nothing. */
  equipment: string | null;
  /** 0 to 1: how much of the starting position's hold has been done. */
  held: number;
};

export function waitingView(exercise: Exercise, startHeldMs: number): WaitingView {
  const holdMs = exercise.start.holdMs;
  return {
    title: PANEL_TEXTS.next(exercise.name),
    instruction: exercise.start.description,
    equipment: exercise.equipment,
    held: holdMs <= 0 ? 1 : Math.max(0, Math.min(1, startHeldMs / holdMs)),
  };
}

/**
 * The hint under the hold bar while the starting position is awaited (D-314). Only one exists:
 * "Sit a little further back", when the start measure reads over its maximum and that measure is
 * one that widens with nearness (the pull-apart's hands held out towards the lens). A person
 * moving into position passes through "too wide" for a moment, so the hint shows only once that
 * reason has held without a break for `startHintAfterMs`, and goes the moment the reason changes
 * or the start is accepted. Other reasons have no words and show nothing.
 */
export function createStartHint(exercise: Exercise, settings: Pick<ScorerSettings, 'startHintAfterMs'>) {
  const applies = FRAME_MEASURES[exercise.start.measure]?.widensWhenNear === true && exercise.start.max !== undefined;
  let since: number | null = null;
  return {
    /** Feed every frame's time and start reading (null when not waiting or not usable). Returns the hint to show, or null. */
    update(t: number, start: StartReading | null): string | null {
      if (!applies || start?.reason !== 'above_max') {
        since = null;
        return null;
      }
      if (since === null) since = t;
      return t - since >= settings.startHintAfterMs ? PANEL_TEXTS.sitFurtherBack : null;
    },
  };
}
