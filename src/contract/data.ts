// Shapes of the data files in data/. See docs/contract.md, section 5.
import { z } from 'zod';
import { Day, Instant } from './common';

export const RoutineExercise = z.object({
  exerciseId: z.string().min(1),
  sets: z.number().int().positive(),
  reps: z.number().int().positive(),
});
export type RoutineExercise = z.infer<typeof RoutineExercise>;

/** data/berry-rules.json */
export const BerryRules = z.object({
  version: z.string().min(1),
  showedUp: z.number().int().nonnegative(),
  formMax: z.number().int().nonnegative(),
  finished: z.number().int().nonnegative(),
  cap: z.number().int().positive(),
  circleBoost: z.number().min(0).max(1),
  /** Multiplies a session the member opened themselves, after the circle's boost (D-249). */
  openedByMemberMultiplier: z.number().min(1).optional(),
  rewardedSessionsPerDay: z.number().int().positive(),
});
export type BerryRules = z.infer<typeof BerryRules>;

const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** A day's hours for exercise, Europe/Paris clock times (D-064). */
export const Hours = z
  .object({ earliest: TimeOfDay, latest: TimeOfDay })
  .refine((h) => h.earliest < h.latest, { message: 'earliest must be before latest' });
export type Hours = z.infer<typeof Hours>;

export const Weekday = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
export type Weekday = z.infer<typeof Weekday>;

/** data/slot-rules.json */
export const SlotRules = z
  .object({
    version: z.string().min(1),
    lengthMinutes: z.number().int().positive(),
    earliest: TimeOfDay,
    latest: TimeOfDay,
    gridMinutes: z.number().int().positive(),
    timezone: z.literal('Europe/Paris'),
    /**
     * D-064: the member's hours per weekday. A day with an entry has that window; a day without
     * one, and every day when `hours` is absent, has `earliest` to `latest`.
     */
    hours: z.partialRecord(Weekday, Hours).optional(),
  })
  .refine(
    (r) =>
      Object.values(r.hours ?? {}).every((h) => {
        const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
        return h === undefined || minutes(h.latest) - minutes(h.earliest) >= r.lengthMinutes;
      }),
    { message: 'each day of hours must hold at least one slot of lengthMinutes' },
  );
export type SlotRules = z.infer<typeof SlotRules>;

/** data/energy-rules.json (D-053). The parameters of the rule that turns nights into low-energy windows. */
export const EnergyRules = z.object({
  version: z.string().min(1),
  baselineNights: z.number().int().positive(),
  minValidNights: z.number().int().positive(),
  wakeLowMinutes: z.number().int().nonnegative(),
  dipStart: TimeOfDay,
  dipMinutes: z.number().int().nonnegative(),
  dipMaxExtraMinutes: z.number().int().nonnegative(),
  eveningLowMinutesBeforeBedtime: z.number().int().nonnegative(),
  /** The fixture driver answers for a day with the night of the day this many weeks earlier. */
  fixtureShiftWeeks: z.number().int().nonnegative(),
});
export type EnergyRules = z.infer<typeof EnergyRules>;

/** One night as the wearable adapter returns it. `day` is the day the night ends on. */
export const Night = z.object({ day: Day, start: Instant, end: Instant, minutesAsleep: z.number().int().nonnegative() });
export type Night = z.infer<typeof Night>;

const LocalMinute = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

/**
 * data/fixtures/wearable.json (D-053), built by scripts/wearable/preprocess.py and git-ignored.
 * The dataset's own dates, and local clock times without a zone.
 */
export const WearableFixture = z.object({
  version: z.string().min(1),
  nights: z.array(z.object({ day: Day, start: LocalMinute, end: LocalMinute, minutesAsleep: z.number().int().nonnegative() })),
});
export type WearableFixture = z.infer<typeof WearableFixture>;

/** Why a slot was proposed, with SLOT_PICK=energy (D-053). 'free_and_energy' is shown as "Free and with energy". */
export const SlotReason = z.enum(['free', 'free_and_energy']);
export type SlotReason = z.infer<typeof SlotReason>;

export const Checkpoint = z.object({
  /** For example 'shrug', 'range', 'tempo'. */
  id: z.string().min(1),
  /** A named output of a detector, for example 'shrugRatio'. */
  measure: z.string().min(1),
  /** 'max': the measure must stay at or below the threshold. 'min': at or above. */
  limit: z.enum(['max', 'min']),
  threshold: z.number(),
  margin: z.number().nonnegative(),
  /** How the threshold was chosen: 'source', or 'measured on clip <name>'. */
  chosenBy: z.string().min(1),
  /** 1 is shown first when a rep has several faults. */
  priority: z.number().int().positive(),
  cue: z.object({
    text: z.string().min(1),
    sourceName: z.string().min(1),
    sourceUrl: z.url(),
  }),
});
export type Checkpoint = z.infer<typeof Checkpoint>;

/** data/exercises/<id>.json */
export const Exercise = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  model: z.enum(['pose', 'face']),
  facing: z.enum(['front', 'side']),
  equipment: z.string().nullable(),
  start: z.object({
    description: z.string().min(1),
    measure: z.string().min(1),
    min: z.number().optional(),
    max: z.number().optional(),
    holdMs: z.number().int().nonnegative(),
  }),
  /** One rep = the measure crossing `enter`, then coming back past `exit`. */
  repSignal: z.object({
    measure: z.string().min(1),
    enter: z.number(),
    exit: z.number(),
  }),
  checkpoints: z.array(Checkpoint),
  target: z.object({
    sets: z.number().int().positive(),
    reps: z.number().int().positive(),
  }),
});
export type Exercise = z.infer<typeof Exercise>;

/** A busy interval from the calendar adapter. Free and busy times only, never titles. */
export const Interval = z.object({ start: z.iso.datetime(), end: z.iso.datetime() });
export type Interval = z.infer<typeof Interval>;
