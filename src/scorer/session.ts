// Joins the pipeline to the callbacks of the contract's Scorer interface. Pure: frames in,
// callbacks out. The camera scorer, the clip replay and the tests all drive this same object.
import type { Exercise, Scorer, ScorerStatus } from '@/contract';
import { createPipeline, type PipelineOptions, type StepResult } from './pipeline';
import { SETTINGS, type ScorerSettings } from './settings';
import type { Frame } from './types';

export type ScorerCallbacks = Parameters<Scorer['start']>[1];

export function createSession(
  exercise: Exercise,
  on: ScorerCallbacks,
  options: PipelineOptions & { settings?: ScorerSettings },
) {
  const pipeline = createPipeline(exercise, options.settings ?? SETTINGS, options);
  let status: ScorerStatus | null = null;

  const setStatus = (next: ScorerStatus) => {
    if (next === status) return;
    status = next;
    on.status(next);
  };

  return {
    required: pipeline.required,
    /** True when the frames must carry the head's angles, so the face model has to run. */
    needsHead: pipeline.needsHead,
    /** For the statuses the pipeline cannot know: 'loading', 'camera_refused' and 'failed'. */
    setStatus,
    frame(frame: Frame): StepResult {
      const step = pipeline.step(frame);
      setStatus(step.status);
      if (step.rep) on.rep(step.rep);
      // A cue during a rep as soon as a fault is seen (D-317), the finished rep's own cue, and
      // null when the cue on screen is cleared (D-322). The pipeline decides; this only passes it on.
      for (const cue of step.show ?? []) on.cue(cue);
      return step;
    },
  };
}

export type Session = ReturnType<typeof createSession>;
