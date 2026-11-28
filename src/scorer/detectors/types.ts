// A detector turns the frames of one rep into named measurements, for example 'shrugRatio'.
// Detectors are shared between exercises: an exercise file asks for one by naming its output
// as a checkpoint's measure.
import type { Exercise } from '@/contract';
import type { ScorerSettings } from '../settings';
import type { HeadAngles, Landmark } from '../types';

/** One usable frame, as a detector sees it. */
export type FrameSample = {
  t: number;
  landmarks: Landmark[];
  aspect: number;
  /** The model's world landmarks for this frame, when the source gives them. */
  world: Landmark[] | null;
  /** The head's angles from the face model on this frame, when the exercise reads them. */
  head: HeadAngles | null;
  /** The smoothed rep signal. */
  signal: number;
  /** True when every one of these points is seen well enough. */
  visible(indices: readonly number[]): boolean;
};

/** What the pipeline knows about a rep when it ends. */
export type RepSummary = {
  startT: number;
  endT: number;
  /** The smoothed signal on each usable frame of the rep. */
  samples: { t: number; signal: number }[];
  /** True when the signal rises to enter a rep (enter above exit). */
  rising: boolean;
  exit: number;
};

export type DetectorInstance = {
  /** Points that must be seen on a frame for the rep to be trusted. A rep with too many frames without them is discarded. */
  required: readonly number[];
  /** True when the detector reads the head's angles: a frame without them is not usable. */
  needsHead?: boolean;
  /** A frame of the starting position, while it is being held. */
  startFrame?(sample: FrameSample): void;
  /** The starting position was broken before the hold completed. */
  startReset?(): void;
  /** The starting position was held: counting begins. Returning false refuses it (what was seen cannot be judged), and the person has to settle again. */
  startConfirmed?(): boolean | void;
  /** Every usable frame once counting has begun. */
  frame?(sample: FrameSample, inRep: boolean): void;
  repBegin?(t: number): void;
  /** The measurements this detector gives for the rep that just ended. */
  repEnd(rep: RepSummary): Record<string, number>;
  /** Values to show while moving, for tuning at the camera. */
  live?(): Record<string, number>;
  /**
   * During a rep, after `frame`: what this frame alone reads for each rep measurement that is a
   * peak over the rep, under the rep measurement's own name. The rep's value is the highest of
   * these, so it can only end at or above what is given here: a `max` checkpoint this breaks is
   * broken for the rep, whatever comes after (D-317). Empty when the frame was not read.
   * A measurement known only when the rep ends (a hold, a tempo, a median) is never given.
   */
  peakingNow?(): Record<string, number>;
};

export type Detector = {
  /** Whether this detector produces the named rep measurement for this exercise. */
  provides(measure: string, exercise: Exercise): boolean;
  /**
   * True when this detector reports measurements for the exercise although no checkpoint names
   * them. They are stored with the rep and judged by nothing: numbers to look at before a
   * checkpoint is proposed.
   */
  reportsFor?(exercise: Exercise): boolean;
  create(exercise: Exercise, settings: ScorerSettings): DetectorInstance;
};
