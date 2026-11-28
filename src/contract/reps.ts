// What the browser sends per rep, and the numbers computed from reps.
// See docs/contract.md, sections 3 and 6.
import { z } from 'zod';
import { Id } from './common';

export const Fault = z.object({
  checkpointId: z.string().min(1),
  value: z.number(),
  threshold: z.number(),
  offBy: z.number(),
});
export type Fault = z.infer<typeof Fault>;

/** Joint positions per frame. Never an image. Present only when the member opted in and the rep has a fault. */
export const Trace = z.object({
  fps: z.number().positive(),
  frames: z.array(
    z.object({
      t: z.number().nonnegative(),
      points: z.array(z.tuple([z.number(), z.number()])),
    }),
  ),
});
export type Trace = z.infer<typeof Trace>;

export const RepResult = z.object({
  /** Generated in the browser. A repeated id is ignored by the server. */
  repId: Id,
  exerciseId: z.string().min(1),
  setIndex: z.number().int().nonnegative(),
  repIndex: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  /** Peak or mean of each measure over the rep. The server judges these. */
  measurements: z.record(z.string(), z.number()),
  /** The browser's own judgement. It chooses the cue on screen and is kept only for comparison. */
  faults: z.array(Fault),
  metForm: z.boolean(),
  exerciseVersion: z.string().min(1),
  trace: Trace.optional(),
});
export type RepResult = z.infer<typeof RepResult>;

/** Computed on every read from the reps and the exercise files. Never stored in an event. */
export const ExerciseTotal = z.object({
  exerciseId: z.string().min(1),
  detected: z.number().int().nonnegative(),
  metForm: z.number().int().nonnegative(),
  target: z.number().int().positive(),
});
export type ExerciseTotal = z.infer<typeof ExerciseTotal>;

/** Stored on `berries_awarded`. Frozen once given (D-037). */
export const BerryBreakdown = z.object({
  showedUp: z.number().int().nonnegative(),
  form: z.number().int().nonnegative(),
  finished: z.number().int().nonnegative(),
  /** After the cap. */
  base: z.number().int().nonnegative(),
  /** Berries added by the circle and by opening the app yourself (D-249). */
  boost: z.number().int().nonnegative(),
  /** The part of `boost` from opening the app yourself (D-249). Absent when none. */
  openedByMemberBonus: z.number().int().nonnegative().optional(),
  total: z.number().int().nonnegative(),
  /** False for a further session the same day: every number is 0. */
  rewarded: z.boolean(),
});
export type BerryBreakdown = z.infer<typeof BerryBreakdown>;
