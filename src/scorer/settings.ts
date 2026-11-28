// Tuning values of the scorer that are not part of an exercise. They are data, in settings.json,
// with a version. How each was chosen is in docs/decisions.md (D-302, D-305, D-317, D-322, D-323).
import { z } from 'zod';
import raw from './settings.json';

export const ScorerSettings = z.object({
  version: z.string().min(1),
  /** Each measure is averaged over the frames of the last this many milliseconds. */
  smoothingMs: z.number().nonnegative(),
  /** A point below this visibility is treated as not seen. */
  minVisibility: z.number().min(0).max(1),
  /** A rep is discarded when more than this share of its frames had a needed point not seen. */
  maxUnusableFraction: z.number().min(0).max(1),
  /** A rep shorter than this is a glitch, and is discarded. */
  minRepMs: z.number().nonnegative(),
  /** The status becomes 'not_visible' after this long without a usable frame. */
  notVisibleAfterMs: z.number().nonnegative(),
  /** After this long without a usable frame, counting waits for the starting position again. */
  restartAfterNotVisibleMs: z.number().nonnegative(),
  /** The "top" of a rep is where the signal is within this share of its peak, measured from the exit level. */
  topBandFraction: z.number().gt(0).lte(1),
  /** After this many frames in a row that threw, the camera scorer gives up and says so. */
  maxFrameFailures: z.number().int().positive(),
  /** A jump of the shoulders' midpoint by more than this many shoulder widths between two frames means another person is being tracked. */
  maxPersonJump: z.number().positive(),
  /** Two frames are compared for a jump only when they are at most this far apart. */
  personJumpWindowMs: z.number().positive(),
  /** Shrug: a baseline shoulder-to-ear distance under this (in shoulder widths) cannot be judged, and the starting position is not accepted. */
  minShrugBaseline: z.number().positive(),
  /** Shrug: frames where the head is tilted by more than this from the starting position are not read. */
  shrugMaxHeadTiltDeg: z.number().positive(),
  /** Shrug: between reps, shoulders seen this much lower than the baseline (as a share of it) move the baseline down. */
  shrugRebaselineDrop: z.number().positive(),
  /** Shrug: for how long they must be seen lower. */
  shrugRebaselineMs: z.number().positive(),
  /** Shrug: the ears must have stayed within this many shoulder widths of their starting height for that to count. */
  shrugRebaselineEarTolerance: z.number().positive(),
  /** Hands count as "held up in front" while both wrists are no lower than this many shoulder widths below the shoulders. */
  chestHeightDrop: z.number().positive(),
  /** Shoulder lift: between reps the shoulders' resting height is read up to this long before now, and not later, so that a shoulder starting to rise just before the head tilts is left out. */
  shoulderBaselineGuardMs: z.number().nonnegative(),
  /** Reported only: the dip in the rep signal is looked for between the first and the last time it was within this share of its peak. */
  dipPeakFraction: z.number().gt(0).lte(1),
  /** The "sit further back" hint shows once the start has been refused as too wide for this long without a break. */
  startHintAfterMs: z.number().nonnegative(),
  /**
   * A cue shows during a rep once a `max` checkpoint has read past its line on every frame for
   * this long. Longer than `smoothingMs`, so that one wild frame, which stays in the smoothed
   * value for that long, cannot show a cue on its own (D-317).
   */
  liveCueAfterMs: z.number().nonnegative(),
  /**
   * A cue stays on screen at least this long before the next rep's beginning may clear it. It
   * covers the voice saying the sentence, which a clear would cut short (D-322).
   */
  cueMinShowMs: z.number().nonnegative(),
  /**
   * Skeleton trace of a flagged rep (D-323): a frame's joint positions are kept only when it is at
   * least this long after the last kept one. 60 ms keeps every second frame at 30 frames a second.
   */
  traceMinFrameGapMs: z.number().positive(),
  /** Skeleton trace: never more frames than this for one rep; past it, every second one is dropped. */
  traceMaxFrames: z.number().int().min(2),
  /** The camera stays on this long after stop(), so the next exercise starts without the camera restarting. */
  releaseCameraAfterMs: z.number().nonnegative(),
});
export type ScorerSettings = z.infer<typeof ScorerSettings>;

export const SETTINGS: ScorerSettings = ScorerSettings.parse(raw);
