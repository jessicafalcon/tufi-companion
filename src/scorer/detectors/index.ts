// The shared detectors. A new one is added to this list.
import type { Exercise } from '@/contract';
import { armShapeDetector } from './armShape';
import { handsBackDetector } from './handsBack';
import { peakDetector } from './peak';
import { shoulderLiftDetector } from './shoulderLift';
import { shrugDetector } from './shrug';
import { tempoDetector } from './tempo';
import type { Detector } from './types';
import { yRaiseDetector } from './yRaise';

export const DETECTORS: readonly Detector[] = [shrugDetector, peakDetector, tempoDetector, handsBackDetector, armShapeDetector, shoulderLiftDetector, yRaiseDetector];

/** Checkpoints whose measure no detector produces yet. They are not judged, and the harness says so. */
export function unmeasuredCheckpoints(exercise: Exercise): string[] {
  return exercise.checkpoints
    .filter((checkpoint) => !DETECTORS.some((detector) => detector.provides(checkpoint.measure, exercise)))
    .map((checkpoint) => checkpoint.id);
}
