// States, transitions and events. See docs/contract.md, sections 2 and 3.
// The tables here are data: src/domain/ reads them, and nothing else decides a transition.
import { z } from 'zod';
import { Ache, Day, Id, Instant } from './common';
import { RoutineExercise, SlotReason } from './data';
import { BerryBreakdown } from './reps';

// --- The session day -------------------------------------------------------

export const DayState = z.enum([
  'no_slot',
  'slot_proposed',
  'slot_skipped',
  'circle_suggested',
  'circle_invited',
  'session_active',
  'scored',
  'berries_awarded',
]);
export type DayState = z.infer<typeof DayState>;

/** Event type -> the states it may be written from, and the state it leads to. */
export const dayTransitions = {
  slot_proposed: { from: ['no_slot', 'slot_skipped'], to: 'slot_proposed' },
  slot_skipped: { from: ['slot_proposed'], to: 'slot_skipped' },
  slot_accepted: { from: ['slot_proposed'], to: 'circle_suggested' },
  circle_invited: { from: ['circle_suggested'], to: 'circle_invited' },
  /** From slot_proposed the member starts without accepting the slot (D-055). */
  session_started: { from: ['slot_proposed', 'circle_suggested', 'circle_invited', 'berries_awarded'], to: 'session_active' },
  session_scored: { from: ['session_active'], to: 'scored' },
  berries_awarded: { from: ['scored'], to: 'berries_awarded' },
} as const satisfies Record<string, { from: readonly DayState[]; to: DayState }>;

/** Written to the day's stream only while a session is active. They change no state. */
export const duringSessionEvents = ['set_recorded', 'cheer_sent'] as const;

// --- The invitation (folded from the day's stream, per circle member) -------

export const InvitationStatus = z.enum(['none', 'invited', 'joined', 'declined', 'expired']);
export type InvitationStatus = z.infer<typeof InvitationStatus>;

export const invitationTransitions = {
  circle_invited: { from: ['none'], to: 'invited' },
  circle_joined: { from: ['invited'], to: 'joined' },
  circle_declined: { from: ['invited'], to: 'declined' },
  circle_expired: { from: ['invited'], to: 'expired' },
} as const satisfies Record<string, { from: readonly InvitationStatus[]; to: InvitationStatus }>;

// --- The routine -----------------------------------------------------------

export const RoutineStatus = z.enum(['drafted', 'sent', 'validated', 'changed']);
export type RoutineStatus = z.infer<typeof RoutineStatus>;

export const routineTransitions = {
  routine_drafted: { from: ['none'], to: 'drafted' },
  routine_sent: { from: ['drafted'], to: 'sent' },
  routine_validated: { from: ['sent'], to: 'validated' },
  routine_changed: { from: ['sent'], to: 'changed' },
} as const satisfies Record<string, { from: readonly (RoutineStatus | 'none')[]; to: RoutineStatus }>;

// --- Events ----------------------------------------------------------------

/** The nudge (D-054): which fixed text, and where it went. */
export const NudgeKind = z.enum(['daily', 'missed']);
export type NudgeKind = z.infer<typeof NudgeKind>;
export const NudgeChannelName = z.enum(['page', 'whatsapp']);
export type NudgeChannelName = z.infer<typeof NudgeChannelName>;

/** Payload by event type. Payloads may gain optional fields; they never lose or rename one. */
export const eventPayloads = {
  history_entry_recorded: z.object({ ache: Ache, reportedOn: Day }),

  routine_drafted: z.object({ routineId: Id, exercises: z.array(RoutineExercise), databaseVersion: z.string() }),
  routine_sent: z.object({ routineId: Id, requestId: Id }),
  routine_validated: z.object({ routineId: Id, requestId: Id, reviewerId: Id }),
  routine_changed: z.object({
    routineId: Id,
    requestId: Id,
    reviewerId: Id,
    exercises: z.array(RoutineExercise),
    note: z.string().min(1),
  }),

  /** reason and energyRuleVersion are written only with SLOT_PICK=energy (D-053). */
  slot_proposed: z.object({
    start: Instant,
    end: Instant,
    ruleVersion: z.string(),
    reason: SlotReason.optional(),
    energyRuleVersion: z.string().optional(),
  }),
  slot_skipped: z.object({ start: Instant, reason: z.enum(['declined', 'passed']) }),
  slot_accepted: z.object({ start: Instant }),

  // The circle member who acted is the event's actorId, never a payload field.
  circle_invited: z.object({ invitationId: Id }),
  circle_joined: z.object({ invitationId: Id }),
  circle_declined: z.object({ invitationId: Id }),
  circle_expired: z.object({ invitationId: Id }),
  cheer_sent: z.object({ invitationId: Id, sessionId: Id }),

  session_started: z.object({
    sessionId: Id,
    routineId: Id,
    scorer: z.enum(['camera', 'standin']),
    rewarded: z.boolean(),
    /** True unless the session came through the nudge's link (D-249). Absent before D-249: read as false. */
    openedByMember: z.boolean().optional(),
  }),
  set_recorded: z.object({
    sessionId: Id,
    exerciseId: z.string(),
    setIndex: z.number().int().nonnegative(),
    repIds: z.array(Id),
    frameRate: z.number().positive().nullable(),
  }),
  session_scored: z.object({ sessionId: Id, reason: z.enum(['completed', 'ended_early']) }),
  /** Written with session_scored when at least one rep was detected. Carries no number. */
  showed_up: z.object({ sessionId: Id }),
  berries_awarded: z.object({ sessionId: Id, breakdown: BerryBreakdown, ruleVersion: z.string() }),

  /** Written to the day's stream in any state; changes none. No text and no phone number (D-054). */
  nudge_sent: z.object({ kind: NudgeKind, energy: z.boolean(), channel: NudgeChannelName, delivered: z.boolean() }),

  trace_opt_in_set: z.object({ enabled: z.boolean() }),
  physician_log_sent: z.object({ recipient: z.literal('simulated') }),
} as const;

export type EventType = keyof typeof eventPayloads;
export const EventType = z.enum(Object.keys(eventPayloads) as [EventType, ...EventType[]]);
export type EventPayload<T extends EventType> = z.infer<(typeof eventPayloads)[T]>;

export const Stream = z.enum(['day', 'routine', 'member']);
export type Stream = z.infer<typeof Stream>;

export const Actor = z.enum(['member', 'circle', 'reviewer', 'system', 'seed']);
export type Actor = z.infer<typeof Actor>;

/** Which stream each event type is written to. */
export const eventStream: Record<EventType, Stream> = {
  history_entry_recorded: 'member',
  trace_opt_in_set: 'member',
  physician_log_sent: 'member',
  routine_drafted: 'routine',
  routine_sent: 'routine',
  routine_validated: 'routine',
  routine_changed: 'routine',
  slot_proposed: 'day',
  slot_skipped: 'day',
  slot_accepted: 'day',
  circle_invited: 'day',
  circle_joined: 'day',
  circle_declined: 'day',
  circle_expired: 'day',
  cheer_sent: 'day',
  session_started: 'day',
  set_recorded: 'day',
  session_scored: 'day',
  showed_up: 'day',
  berries_awarded: 'day',
  nudge_sent: 'day',
};

/** The only event types the circle's view may read, and only their type, time and actorId. */
export const circleVisibleEvents = [
  'circle_invited',
  'circle_joined',
  'circle_declined',
  'circle_expired',
  'cheer_sent',
  'session_started',
  'session_scored',
  'showed_up',
] as const satisfies readonly EventType[];

/** One row of the append-only events table. */
export const Event = z.object({
  seq: z.number().int().positive(),
  id: Id,
  stream: Stream,
  /** day: `${memberId}:${Day}`; routine: the routine's id; member: the member's id. */
  streamId: z.string().min(1),
  type: EventType,
  payload: z.record(z.string(), z.unknown()),
  actor: Actor,
  actorId: Id.nullable(),
  occurredAt: Instant,
  /** True for seeded earlier days. Shown on screen as sample data. */
  isSample: z.boolean(),
});
export type Event = z.infer<typeof Event>;

export const dayStreamId = (memberId: string, day: Day) => `${memberId}:${day}`;
