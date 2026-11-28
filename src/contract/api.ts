// Request and response shapes of the API. See docs/contract.md, section 7.
import { z } from 'zod';
import { Ache, Day, Id, Instant, Sentence } from './common';
import { Exercise, RoutineExercise, SlotReason } from './data';
import { DayState, Event, InvitationStatus, NudgeChannelName, NudgeKind, RoutineStatus } from './events';
import { BerryBreakdown, ExerciseTotal, RepResult } from './reps';

// --- Member ----------------------------------------------------------------

/** GET /api/member/today. Polled once a second. Never waits for a model. */
export const MemberToday = z.object({
  member: z.object({ firstName: z.string() }),
  history: z.array(z.object({ ache: Ache, reportedOn: Day })),
  day: z.object({
    state: DayState,
    skippedSlots: z.array(z.object({ start: Instant })),
    /** reason only with SLOT_PICK=energy; 'free_and_energy' is shown as "Free and with energy" (D-053). */
    proposedSlot: z.object({ start: Instant, end: Instant, reason: SlotReason.optional() }).nullable(),
    slotSentence: Sentence.nullable(),
  }),
  routine: z.object({
    id: Id,
    status: RoutineStatus,
    decidedAt: Instant.nullable(),
    note: z.string().nullable(),
    exercises: z.array(z.object({ exerciseId: z.string(), name: z.string(), sets: z.number(), reps: z.number() })),
    traceOptIn: z.boolean(),
  }),
  /** Three people. Empty when CIRCLE_ENABLED=false (D-053). */
  circle: z.array(z.object({ firstName: z.string(), status: InvitationStatus })),
  session: z
    .object({
      id: Id,
      lastCheer: z.object({ at: Instant, fromFirstName: z.string() }).nullable(),
    })
    .nullable(),
  /** Today's last nudge. Absent when NUDGE_DRIVER=none (D-054). */
  nudge: z.object({ text: z.string(), at: Instant, channel: NudgeChannelName, delivered: z.boolean() }).nullable().optional(),
  /** Only when DEMO_RESET_ENABLED. The main screen shows the first address, the juror's phone page, in a frame. */
  demo: z.object({ circlePageUrls: z.array(z.string()) }).nullable(),
});
export type MemberToday = z.infer<typeof MemberToday>;

/** Start and end only: a title, guest, place or calendar name cannot pass (D-051). */
export const CalendarInterval = z.strictObject({ start: Instant, end: Instant });

/** GET /api/member/calendar. Not polled: read when the slot screen opens and after a skip (D-051). */
export const MemberCalendar = z.strictObject({
  now: Instant,
  /** 'fixture' is shown as sample data, also when it stood in for Google. */
  answeredBy: z.enum(['fixture', 'google']),
  /** Seven days, today in Europe/Paris first. */
  days: z
    .array(
      z.strictObject({
        day: Day,
        /** earliest to latest of data/slot-rules.json, that day. */
        window: CalendarInterval,
        /** Clipped to the window. */
        busy: z.array(CalendarInterval),
        /** The rest of the window after now, in gaps of at least lengthMinutes. */
        free: z.array(CalendarInterval),
        /** Only with SLOT_PICK=energy and a day that has windows. Clipped to the window (D-053). */
        lowEnergy: z.array(CalendarInterval).optional(),
        /** Only with SLOT_PICK=energy: the first free slot of the day that touches no low-energy window (D-054). */
        plannedSlot: CalendarInterval.optional(),
      }),
    )
    .length(7),
});
export type MemberCalendar = z.infer<typeof MemberCalendar>;

export const TraceOptInBody = z.object({ enabled: z.boolean() });

/** `via: 'tufi'` when the member came in through the nudge's link (D-249); absent when they opened the app themselves. */
export const SessionStartBody = z.object({ scorer: z.enum(['camera', 'standin']), via: z.literal('tufi').optional() });
export const SessionStartResponse = z.object({ sessionId: Id, exercises: z.array(Exercise) });
export type SessionStartResponse = z.infer<typeof SessionStartResponse>;

/**
 * GET /api/member/session. The session that is running now, or null. Read once when the session
 * screen opens, so a reloaded screen can carry on at the first set not yet recorded.
 */
export const MemberSession = z
  .object({
    sessionId: Id,
    scorer: z.enum(['camera', 'standin']),
    exercises: z.array(Exercise),
    recordedSets: z.array(z.object({ exerciseId: z.string(), setIndex: z.number().int().nonnegative() })),
  })
  .nullable();
export type MemberSession = z.infer<typeof MemberSession>;

/** POST /api/member/session/sets. One request per set. Safe to retry. */
export const SessionSetBody = z.object({
  sessionId: Id,
  exerciseId: z.string().min(1),
  setIndex: z.number().int().nonnegative(),
  frameRate: z.number().positive().nullable(),
  reps: z.array(RepResult),
});
export type SessionSetBody = z.infer<typeof SessionSetBody>;

export const SessionFinishBody = z.object({ sessionId: Id, reason: z.enum(['completed', 'ended_early']) });

export const Scorecard = z.object({
  today: z
    .object({ totals: z.array(ExerciseTotal), berries: BerryBreakdown, circleJoined: z.boolean() })
    .nullable(),
  earlierDays: z.array(
    z.object({
      day: Day,
      detected: z.number().int(),
      metForm: z.number().int(),
      target: z.number().int(),
      berries: z.number().int(),
      isSample: z.boolean(),
    }),
  ),
  berryBalance: z.number().int(),
  comparison: Sentence.nullable(),
  physicianLogReady: z.boolean(),
  physicianLogSentAt: Instant.nullable(),
});
export type Scorecard = z.infer<typeof Scorecard>;

export const ModelCall = z.object({
  id: Id,
  task: z.string(),
  provider: z.string(),
  model: z.string(),
  facts: z.unknown(),
  output: z.string().nullable(),
  checkPassed: z.boolean(),
  checkReason: z.string().nullable(),
  usedTemplate: z.boolean(),
  latencyMs: z.number().int().nullable(),
  createdAt: Instant,
});
export type ModelCall = z.infer<typeof ModelCall>;

/** GET /api/member/provenance?subject=... The "where this came from" view. */
export const ProvenanceSubject = z.enum(['berries', 'totals', 'slot', 'comparison']);
export const Provenance = z.object({
  events: z.array(Event),
  rule: z.object({ name: z.string(), versionId: z.string() }).nullable(),
  modelCall: ModelCall.nullable(),
});
export type Provenance = z.infer<typeof Provenance>;

/** States what was measured. No sentence about a cause, and no model writes any of it. */
export const PhysicianLog = z.object({
  routine: z.object({
    exercises: z.array(RoutineExercise),
    status: RoutineStatus,
    validatedBy: z.string().nullable(),
  }),
  days: z.array(
    z.object({
      day: Day,
      isSample: z.boolean(),
      done: z.boolean(),
      exercises: z.array(
        z.object({
          exerciseId: z.string(),
          detected: z.number().int(),
          metForm: z.number().int(),
          target: z.number().int(),
          faults: z.array(z.object({ checkpointId: z.string(), count: z.number().int(), meanOffBy: z.number() })),
        }),
      ),
    }),
  ),
  /** Only when the member has opted in to traces. */
  flaggedRepIds: z.array(Id),
});
export type PhysicianLog = z.infer<typeof PhysicianLog>;

// --- Circle ----------------------------------------------------------------

/**
 * GET /api/circle/[token]. Polled once a second. Reads circle_view only.
 * `.strict()` so that no field can be added without changing this schema:
 * the circle sees no ache, exercise, count or berry number.
 */
export const CircleView = z
  .object({
    memberFirstName: z.string(),
    invitation: InvitationStatus,
    session: z.enum(['not_started', 'started', 'finished']),
    /** The session finished with at least one rep. */
    showedUp: z.boolean(),
    canCheer: z.boolean(),
  })
  .strict();
export type CircleView = z.infer<typeof CircleView>;

/** The only texts the circle sees, and the one the member sees for a cheer. */
export const circleTexts = {
  invitation: (memberFirstName: string) => `Free for ten minutes with ${memberFirstName}?`,
  joined: (memberFirstName: string) => `You joined. ${memberFirstName} will see you are there.`,
  /** The button under the invitation. After it, the page shows nothing, as before an invitation. */
  declineButton: 'Not now',
  cheerButton: 'Cheer',
  cheerOnMemberScreen: (circleFirstName: string) => `${circleFirstName} is cheering you on.`,
  showedUp: (memberFirstName: string) => `${memberFirstName} showed up today.`,
} as const;

/**
 * The nudge's fixed texts (D-054). `energy` is true only when the day's proposed slot has the reason
 * 'free_and_energy'. No ache, exercise, count, sleep time or number.
 */
export const nudgeText = (kind: NudgeKind, energy: boolean, link: string): string => {
  const free = energy ? 'free and with energy' : 'free';
  return kind === 'missed'
    ? `Tufi: this morning slipped by. You're ${free} now. Ten minutes? ${link}`
    : `Tufi: you're ${free} right now. Ten minutes? ${link}`;
};

/** POST /api/demo/nudge. */
export const NudgeResult = z.object({ kind: NudgeKind, energy: z.boolean(), channel: NudgeChannelName, delivered: z.boolean(), text: z.string() });
export type NudgeResult = z.infer<typeof NudgeResult>;

/** A circle member may cheer at most once in this many seconds. */
export const CHEER_INTERVAL_SECONDS = 5;

// --- Reviewer --------------------------------------------------------------

export const ValidationRequest = z.object({
  id: Id,
  routineId: Id,
  status: z.enum(['pending', 'approved', 'changed']),
  requestedAt: Instant,
  decidedAt: Instant.nullable(),
  reviewerId: Id.nullable(),
  note: z.string().nullable(),
  exercises: z.array(z.object({ exerciseId: z.string(), name: z.string(), sets: z.number(), reps: z.number() })),
});
export type ValidationRequest = z.infer<typeof ValidationRequest>;

/** A reviewer may only remove an exercise or lower its reps. */
export const ReviewerChangeBody = z.object({ exercises: z.array(RoutineExercise), note: z.string().min(1) });

export const FlaggedRep = z.object({
  repId: Id,
  exerciseId: z.string(),
  checkpointId: z.string(),
  offBy: z.number(),
  /** The checkpoint's cue from the current exercise file; absent when the file no longer has the checkpoint (D-051). */
  cue: z.string().optional(),
});
export type FlaggedRep = z.infer<typeof FlaggedRep>;

// --- Other -----------------------------------------------------------------

export const Health = z.object({ status: z.enum(['ok', 'unavailable']) });
/** The key may be left out while MEMBER_OPEN=true (D-074). */
export const DemoResetBody = z.object({ key: z.string().min(1).optional() });

/** POST /api/demo/sign-in. Sets the signed sign-in cookie for the member or the reviewer. */
export const DemoSignInBody = z.object({ key: z.string().min(1), role: z.enum(['member', 'reviewer']) });
export const DemoSignInResponse = z.object({ role: z.enum(['member', 'reviewer']), firstName: z.string() });
export type DemoSignInResponse = z.infer<typeof DemoSignInResponse>;

/** POST /api/demo/accounts. What the /demo page offers, given the demo key. */
/** The key may be left out while MEMBER_OPEN=true (D-074). */
export const DemoAccountsBody = z.object({ key: z.string().min(1).optional() });
export const DemoAccounts = z.object({
  member: z.object({ firstName: z.string() }),
  reviewer: z.object({ firstName: z.string() }),
  circle: z.array(z.object({ firstName: z.string(), url: z.string() })),
});
export type DemoAccounts = z.infer<typeof DemoAccounts>;
