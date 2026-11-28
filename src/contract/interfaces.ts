// Interfaces between lanes. See docs/contract.md, section 8.
import type { Day, Instant, Sentence } from './common';
import type { Exercise, Interval, Night, RoutineExercise } from './data';
import type { ValidationRequest } from './api';
import type { ComparisonFacts, SlotFacts } from './model';
import type { RepResult } from './reps';

/** src/model/ implements this. It is the only way to call a model. */
export interface Interpret {
  (task: 'slot_sentence', facts: SlotFacts): Promise<Sentence>;
  (task: 'day_comparison', facts: ComparisonFacts): Promise<Sentence>;
}

/** Calendar adapter. Driver chosen by CALENDAR_DRIVER: 'fixture' | 'google'. */
export interface CalendarAdapter {
  getBusy(memberId: string, from: Instant, to: Instant): Promise<Interval[]>;
}

/** The calendar adapter that also says which driver answered (D-051): 'fixture' when the fixture is the driver or stood in for Google. */
export interface CalendarReader extends CalendarAdapter {
  readBusy(memberId: string, from: Instant, to: Instant): Promise<{ busy: Interval[]; answeredBy: 'fixture' | 'google' }>;
}

/** Wearable adapter (D-053). Driver chosen by WEARABLE_DRIVER: 'none' | 'fixture'. 'none' returns no nights. */
export interface WearableAdapter {
  /** The nights whose day is from `from` to `to`, both included. */
  readNights(memberId: string, from: Day, to: Day): Promise<Night[]>;
}

/**
 * Nudge channel (D-054). Driver chosen by NUDGE_DRIVER: 'none' | 'page' | 'whatsapp'.
 * 'page': nothing leaves the app. 'whatsapp': the text and the phone number of NUDGE_TO go to Twilio.
 * A failed or refused send returns { channel: 'page', delivered: false } and never throws.
 */
export interface NudgeChannel {
  sendNudge(memberId: string, text: string): Promise<{ channel: 'page' | 'whatsapp'; delivered: boolean }>;
}

/** Validation channel adapter. One driver: the validation_requests table. */
export interface ValidationChannel {
  requestValidation(routineId: string): Promise<{ requestId: string }>;
  listRequests(): Promise<ValidationRequest[]>;
  decide(
    requestId: string,
    decision: { kind: 'approve' } | { kind: 'change'; exercises: RoutineExercise[]; note: string },
  ): Promise<void>;
}

export type ScorerStatus = 'loading' | 'waiting_for_start_position' | 'counting' | 'not_visible' | 'camera_refused' | 'failed';

/** The scorer, as the session screen sees it. Two implementations: 'standin' (buttons) and 'camera'. */
export interface Scorer {
  start(
    exercise: Exercise,
    on: {
      status(status: ScorerStatus): void;
      rep(rep: RepResult): void;
      /** One cue at a time, for the fault with the highest priority. Null clears it. */
      cue(cue: { checkpointId: string; text: string } | null): void;
    },
  ): Promise<void>;
  stop(): void;
}
