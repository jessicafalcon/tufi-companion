// Folds a stream's events into its current state. Pure: events in, state out.
// Nothing else computes a status; the tables store none.
import {
  dayTransitions,
  eventPayloads,
  routineTransitions,
  type BerryBreakdown,
  type DayState,
  type Event,
  type EventPayload,
  type EventType,
  type Instant,
  type InvitationStatus,
  type NudgeChannelName,
  type NudgeKind,
  type RoutineExercise,
  type RoutineStatus,
  type SlotReason,
} from "@/contract";

/** What a fold needs of an event. A stored `Event` fits, and so does one about to be written. */
export type FoldEvent = Pick<Event, "type" | "payload" | "actorId" | "occurredAt">;

function payloadOf<T extends EventType>(type: T, event: FoldEvent): EventPayload<T> {
  return eventPayloads[type].parse(event.payload) as EventPayload<T>;
}

// --- The session day ---------------------------------------------------------

export type SessionState = {
  sessionId: string;
  routineId: string;
  scorer: "camera" | "standin";
  rewarded: boolean;
  openedByMember?: boolean;
  startedAt: Instant;
  /** Null while the session is active. */
  scoredAt: Instant | null;
  reason: "completed" | "ended_early" | null;
  showedUp: boolean;
  /** Whether at least one circle member had joined when the session was scored. */
  circleJoined: boolean;
  /** The frozen breakdown, once `berries_awarded` is written. */
  berries: BerryBreakdown | null;
  berryRuleVersion: string | null;
  lastCheer: { at: Instant; actorId: string | null } | null;
};

export type DayView = {
  state: DayState;
  /**
   * `isNow`: the slot was proposed because the member was free at that moment (D-123). It is told
   * from the stored event alone: a "now" slot starts at the minute it was proposed in, so its start
   * is not after the event's time; a slot found on the grid always starts later than its event.
   */
  proposedSlot: {
    start: Instant;
    end: Instant;
    ruleVersion: string;
    isNow: boolean;
    /** Only when the slot was proposed with SLOT_PICK=energy (D-053). */
    reason?: SlotReason;
    energyRuleVersion?: string;
  } | null;
  skippedSlots: { start: Instant; reason: "declined" | "passed" }[];
  acceptedSlot: { start: Instant } | null;
  /** Null until the member invites the circle. */
  invitationId: string | null;
  /** By circle account id. Only those who answered; see `invitationStatus`. */
  answers: Record<string, InvitationStatus>;
  /** Every session of the day, oldest first. */
  sessions: SessionState[];
  /** The day's last nudge (D-054). The key is absent until one was sent. No text and no phone number: the event has neither. */
  lastNudge?: { kind: NudgeKind; energy: boolean; channel: NudgeChannelName; delivered: boolean; at: Instant };
};

export const emptyDay = (): DayView => ({
  state: "no_slot",
  proposedSlot: null,
  skippedSlots: [],
  acceptedSlot: null,
  invitationId: null,
  answers: {},
  sessions: [],
});

export function foldDay(events: readonly FoldEvent[]): DayView {
  const day = emptyDay();
  for (const event of events) applyDayEvent(day, event);
  return day;
}

/** The session that is active, or the last one. Null before the first. */
export function currentSession(day: DayView): SessionState | null {
  return day.sessions.at(-1) ?? null;
}

/** One circle member's status. Everyone is `invited` by the single `circle_invited` event. */
export function invitationStatus(day: DayView, circleAccountId: string): InvitationStatus {
  return day.answers[circleAccountId] ?? (day.invitationId ? "invited" : "none");
}

export function anyoneJoined(day: DayView): boolean {
  return Object.values(day.answers).includes("joined");
}

function applyDayEvent(day: DayView, event: FoldEvent): void {
  if (event.type in dayTransitions) {
    day.state = dayTransitions[event.type as keyof typeof dayTransitions].to;
  }
  const session = day.sessions.find((s) => s.sessionId === (event.payload as { sessionId?: string }).sessionId);
  switch (event.type) {
    case "slot_proposed": {
      const { start, end, ruleVersion, reason, energyRuleVersion } = payloadOf("slot_proposed", event);
      day.proposedSlot = {
        start,
        end,
        ruleVersion,
        isNow: Date.parse(start) <= Date.parse(event.occurredAt),
        ...(reason && { reason }),
        ...(energyRuleVersion && { energyRuleVersion }),
      };
      break;
    }
    case "slot_skipped": {
      const { start, reason } = payloadOf("slot_skipped", event);
      day.skippedSlots.push({ start, reason });
      day.proposedSlot = null;
      break;
    }
    case "nudge_sent":
      // Changes no state: `nudge_sent` is not in the transition table.
      day.lastNudge = { ...payloadOf("nudge_sent", event), at: event.occurredAt };
      break;
    case "slot_accepted":
      day.acceptedSlot = { start: payloadOf("slot_accepted", event).start };
      break;
    case "circle_invited":
      day.invitationId = payloadOf("circle_invited", event).invitationId;
      break;
    case "circle_joined":
      if (event.actorId) day.answers[event.actorId] = "joined";
      break;
    case "circle_declined":
      if (event.actorId) day.answers[event.actorId] = "declined";
      break;
    case "circle_expired":
      if (event.actorId) day.answers[event.actorId] = "expired";
      break;
    case "session_started": {
      const { sessionId, routineId, scorer, rewarded } = payloadOf("session_started", event);
      day.sessions.push({
        sessionId,
        routineId,
        scorer,
        rewarded,
        openedByMember: payloadOf("session_started", event).openedByMember ?? false,
        startedAt: event.occurredAt,
        scoredAt: null,
        reason: null,
        showedUp: false,
        circleJoined: false,
        berries: null,
        berryRuleVersion: null,
        lastCheer: null,
      });
      break;
    }
    case "cheer_sent":
      if (session) session.lastCheer = { at: event.occurredAt, actorId: event.actorId };
      break;
    case "session_scored":
      if (session) {
        session.scoredAt = event.occurredAt;
        session.reason = payloadOf("session_scored", event).reason;
        session.circleJoined = anyoneJoined(day);
      }
      break;
    case "showed_up":
      if (session) session.showedUp = true;
      break;
    case "berries_awarded":
      if (session) {
        const { breakdown, ruleVersion } = payloadOf("berries_awarded", event);
        session.berries = breakdown;
        session.berryRuleVersion = ruleVersion;
      }
      break;
    default:
      break;
  }
}

// --- The routine -------------------------------------------------------------

export type RoutineView = {
  status: RoutineStatus | "none";
  routineId: string | null;
  /** The drafted list, or the reviewer's list once the routine is `changed`. */
  exercises: RoutineExercise[];
  databaseVersion: string | null;
  requestId: string | null;
  reviewerId: string | null;
  note: string | null;
  decidedAt: Instant | null;
};

export function foldRoutine(events: readonly FoldEvent[]): RoutineView {
  const routine: RoutineView = {
    status: "none",
    routineId: null,
    exercises: [],
    databaseVersion: null,
    requestId: null,
    reviewerId: null,
    note: null,
    decidedAt: null,
  };
  for (const event of events) {
    if (event.type in routineTransitions) {
      routine.status = routineTransitions[event.type as keyof typeof routineTransitions].to;
    }
    switch (event.type) {
      case "routine_drafted": {
        const payload = payloadOf("routine_drafted", event);
        routine.routineId = payload.routineId;
        routine.exercises = payload.exercises;
        routine.databaseVersion = payload.databaseVersion;
        break;
      }
      case "routine_sent":
        routine.requestId = payloadOf("routine_sent", event).requestId;
        break;
      case "routine_validated":
        routine.reviewerId = payloadOf("routine_validated", event).reviewerId;
        routine.decidedAt = event.occurredAt;
        break;
      case "routine_changed": {
        const payload = payloadOf("routine_changed", event);
        routine.reviewerId = payload.reviewerId;
        routine.exercises = payload.exercises;
        routine.note = payload.note;
        routine.decidedAt = event.occurredAt;
        break;
      }
      default:
        break;
    }
  }
  return routine;
}

// --- The member --------------------------------------------------------------

export type MemberView = {
  history: { ache: "neck" | "shoulder"; reportedOn: string }[];
  traceOptIn: boolean;
  physicianLogSentAt: Instant | null;
};

export function foldMember(events: readonly FoldEvent[]): MemberView {
  const member: MemberView = { history: [], traceOptIn: false, physicianLogSentAt: null };
  for (const event of events) {
    switch (event.type) {
      case "history_entry_recorded":
        member.history.push(payloadOf("history_entry_recorded", event));
        break;
      case "trace_opt_in_set":
        member.traceOptIn = payloadOf("trace_opt_in_set", event).enabled;
        break;
      case "physician_log_sent":
        member.physicianLogSentAt = event.occurredAt;
        break;
      default:
        break;
    }
  }
  return member;
}
