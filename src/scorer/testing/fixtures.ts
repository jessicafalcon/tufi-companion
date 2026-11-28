// Helpers shared by the scorer's tests.
import type { Exercise, RepResult } from '@/contract';
import { createPipeline, type StepResult } from '../pipeline';
import { SETTINGS, type ScorerSettings } from '../settings';
import type { Frame } from '../types';

/** An exercise made up for the core's tests, so they do not depend on the real files' thresholds. */
export const TEST_RAISE: Exercise = {
  id: 'test-raise',
  name: 'Test raise',
  version: 'test-raise-1',
  model: 'pose',
  facing: 'front',
  equipment: null,
  start: { description: 'Arms down by the sides.', measure: 'armRaiseDeg', max: 25, holdMs: 1000 },
  repSignal: { measure: 'armRaiseDeg', enter: 50, exit: 30 },
  checkpoints: [
    {
      id: 'range',
      measure: 'wristRaiseDegPeak',
      limit: 'max',
      threshold: 100,
      margin: 5,
      chosenBy: 'made up for the test',
      priority: 2,
      cue: { text: 'Stop at shoulder height.', sourceName: 'Test', sourceUrl: 'https://example.org/range' },
    },
  ],
  target: { sets: 1, reps: 6 },
};

/** Ids in the shape the contract asks for, without a random source. */
export function testIds(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

export type Run = {
  steps: StepResult[];
  reps: RepResult[];
  discarded: string[];
  /** Each kept rep's own cue, in order (the verdict; what the screen is told is `shown`). */
  cues: (string | null)[];
  /** The cues that showed during a rep, before it ended (D-317), with the frame's time. */
  liveCues: { t: number; checkpointId: string; text: string }[];
  /** Every cue call the screen would get, in order, with the frame's time. Null is a clear (D-322). */
  shown: { t: number; cue: string | null }[];
  last: StepResult;
};

/** Feeds frames through a fresh pipeline and collects what came out. */
export function run(exercise: Exercise, frames: Frame[], settings: ScorerSettings = SETTINGS): Run {
  const pipeline = createPipeline(exercise, settings, { newId: testIds() });
  const steps = frames.map((frame) => pipeline.step(frame));
  return {
    steps,
    reps: steps.flatMap((s) => (s.rep ? [s.rep] : [])),
    discarded: steps.flatMap((s) => (s.discarded ? [s.discarded] : [])),
    cues: steps.flatMap((s) => (s.cue !== undefined ? [s.cue?.text ?? null] : [])),
    liveCues: steps.flatMap((s) => (s.liveCue ? [{ t: s.t, ...s.liveCue }] : [])),
    shown: steps.flatMap((s) => (s.show ?? []).map((cue) => ({ t: s.t, cue: cue?.text ?? null }))),
    last: steps[steps.length - 1],
  };
}
