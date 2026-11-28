import { describe, expect, it } from "vitest";
import {
  DayState,
  dayTransitions,
  invitationTransitions,
  routineTransitions,
  type EventType,
  type InvitationStatus,
} from "@/contract";
import { foldDay, foldRoutine, invitationStatus, type FoldEvent } from "./fold";
import { checkTransition, type Candidate } from "./transitions";

const member = "00000000-0000-4000-8000-000000000001";
const anna = "00000000-0000-4000-8000-0000000000a1";
const ben = "00000000-0000-4000-8000-0000000000b2";
const invitationId = "00000000-0000-4000-8000-0000000000c3";
const sessionId = "00000000-0000-4000-8000-0000000000d4";
const routineId = "00000000-0000-4000-8000-0000000000e5";
const requestId = "00000000-0000-4000-8000-0000000000f6";
const at = "2026-11-28T09:00:00.000Z";
const breakdown = { showedUp: 10, form: 58, finished: 20, base: 88, boost: 9, total: 97, rewarded: true };
const exercises = [{ exerciseId: "lateral-raise", sets: 1, reps: 6 }];

/** A valid payload for every event type, so only the state decides. */
const payloads: Record<EventType, Record<string, unknown>> = {
  history_entry_recorded: { ache: "neck", reportedOn: "2026-11-25" },
  trace_opt_in_set: { enabled: true },
  physician_log_sent: { recipient: "simulated" },
  nudge_sent: { kind: "daily", energy: true, channel: "page", delivered: true },
  routine_drafted: { routineId, exercises, databaseVersion: "db-1@00000000" },
  routine_sent: { routineId, requestId },
  routine_validated: { routineId, requestId, reviewerId: member },
  routine_changed: { routineId, requestId, reviewerId: member, exercises, note: "Fewer reps" },
  slot_proposed: { start: at, end: "2026-11-28T09:10:00.000Z", ruleVersion: "slot-1@00000000" },
  slot_skipped: { start: at, reason: "declined" },
  slot_accepted: { start: at },
  circle_invited: { invitationId },
  circle_joined: { invitationId },
  circle_declined: { invitationId },
  circle_expired: { invitationId },
  cheer_sent: { invitationId, sessionId },
  session_started: { sessionId, routineId, scorer: "standin", rewarded: true },
  set_recorded: { sessionId, exerciseId: "lateral-raise", setIndex: 0, repIds: [], frameRate: null },
  session_scored: { sessionId, reason: "completed" },
  showed_up: { sessionId },
  berries_awarded: { sessionId, breakdown, ruleVersion: "berries-1@00000000" },
};

const event = (type: EventType, actorId: string | null = member): FoldEvent & Candidate => ({
  type,
  payload: payloads[type],
  actorId,
  occurredAt: at,
});

/** The shortest valid history that reaches each state of the day. */
const reach: Record<DayState, FoldEvent[]> = {
  no_slot: [],
  slot_proposed: [event("slot_proposed")],
  slot_skipped: [event("slot_proposed"), event("slot_skipped")],
  circle_suggested: [event("slot_proposed"), event("slot_accepted")],
  circle_invited: [event("slot_proposed"), event("slot_accepted"), event("circle_invited")],
  session_active: [event("slot_proposed"), event("slot_accepted"), event("session_started")],
  scored: [event("slot_proposed"), event("slot_accepted"), event("session_started"), event("session_scored")],
  berries_awarded: [
    event("slot_proposed"),
    event("slot_accepted"),
    event("session_started"),
    event("session_scored"),
    event("berries_awarded"),
  ],
};

describe("the day's transitions", () => {
  it("each history reaches the state it is named after", () => {
    for (const state of DayState.options) expect(foldDay(reach[state]).state).toBe(state);
  });

  // Every event of the table, tried from every state: allowed exactly where the table says.
  for (const [type, rule] of Object.entries(dayTransitions)) {
    for (const state of DayState.options) {
      const allowed = (rule.from as readonly string[]).includes(state);
      it(`${type} from ${state} is ${allowed ? "allowed" : "refused"}`, () => {
        const verdict = checkTransition("day", reach[state], event(type as EventType));
        expect(verdict.ok).toBe(allowed);
        if (allowed) expect(foldDay([...reach[state], event(type as EventType)]).state).toBe(rule.to);
      });
    }
  }

  it("refuses with a reason that names the event and the state", () => {
    expect(checkTransition("day", reach.no_slot, event("slot_accepted"))).toEqual({
      ok: false,
      reason: "slot_accepted is not allowed from no_slot",
    });
  });

  /** The same histories, with the circle invited and Anna joined wherever the day got that far. */
  const withAnna = (state: DayState): FoldEvent[] =>
    reach[state].length < 2 || state === "slot_skipped"
      ? reach[state]
      : [
          ...reach.circle_invited,
          event("circle_joined", anna),
          ...reach[state].slice(2).filter((e) => e.type !== "circle_invited"),
        ];

  for (const state of DayState.options) {
    const allowed = state === "session_active";
    it(`set_recorded from ${state} is ${allowed ? "allowed and changes no state" : "refused"}`, () => {
      expect(checkTransition("day", reach[state], event("set_recorded")).ok).toBe(allowed);
      if (allowed) expect(foldDay([...reach[state], event("set_recorded")]).state).toBe("session_active");
    });
    it(`cheer_sent from ${state} is ${allowed ? "allowed and changes no state" : "refused"}`, () => {
      const history = withAnna(state);
      expect(foldDay(history).state).toBe(state === "circle_suggested" ? "circle_invited" : state);
      expect(checkTransition("day", history, event("cheer_sent", anna)).ok).toBe(allowed);
      if (allowed) expect(foldDay([...history, event("cheer_sent", anna)]).state).toBe("session_active");
    });
  }

  it("refuses a cheer from someone who has not joined", () => {
    const history = [...reach.circle_invited, event("circle_joined", anna), event("session_started")];
    expect(checkTransition("day", history, event("cheer_sent", anna)).ok).toBe(true);
    expect(checkTransition("day", history, event("cheer_sent", ben))).toEqual({
      ok: false,
      reason: "cheer_sent needs a circle member who joined",
    });
  });

  it("refuses a set for a session that is not the active one", () => {
    const other = { ...event("set_recorded"), payload: { ...payloads.set_recorded, sessionId: routineId } };
    expect(checkTransition("day", reach.session_active, other).ok).toBe(false);
  });

  it("allows showed_up only right after session_scored, and only once", () => {
    expect(checkTransition("day", reach.session_active, event("showed_up", null)).ok).toBe(false);
    expect(checkTransition("day", reach.scored, event("showed_up", null)).ok).toBe(true);
    expect(checkTransition("day", [...reach.scored, event("showed_up", null)], event("showed_up", null)).ok).toBe(false);
    expect(foldDay([...reach.scored, event("showed_up", null)]).state).toBe("scored");
  });
});

describe("the invitation's transitions, per circle member", () => {
  const histories: Record<InvitationStatus, FoldEvent[]> = {
    none: reach.circle_suggested,
    invited: reach.circle_invited,
    joined: [...reach.circle_invited, event("circle_joined", anna)],
    declined: [...reach.circle_invited, event("circle_declined", anna)],
    expired: [...reach.circle_invited, event("circle_expired", anna)],
  };

  for (const [type, rule] of Object.entries(invitationTransitions)) {
    for (const [status, history] of Object.entries(histories)) {
      const allowed = (rule.from as readonly string[]).includes(status);
      it(`${type} when ${status} is ${allowed ? "allowed" : "refused"}`, () => {
        expect(invitationStatus(foldDay(history), anna)).toBe(status);
        const verdict = checkTransition("day", history, event(type as EventType, anna));
        expect(verdict.ok).toBe(allowed);
        if (allowed) expect(invitationStatus(foldDay([...history, event(type as EventType, anna)]), anna)).toBe(rule.to);
      });
    }
  }

  it("one answer does not change another circle member's status", () => {
    const day = foldDay([...reach.circle_invited, event("circle_joined", anna)]);
    expect(invitationStatus(day, anna)).toBe("joined");
    expect(invitationStatus(day, ben)).toBe("invited");
    expect(checkTransition("day", [...reach.circle_invited, event("circle_joined", anna)], event("circle_declined", ben)).ok).toBe(true);
  });

  it("an answer can still arrive while the session runs", () => {
    const history = [...reach.circle_invited, event("session_started")];
    expect(checkTransition("day", history, event("circle_joined", anna)).ok).toBe(true);
  });
});

describe("the routine's transitions", () => {
  const histories = {
    none: [],
    drafted: [event("routine_drafted")],
    sent: [event("routine_drafted"), event("routine_sent")],
    validated: [event("routine_drafted"), event("routine_sent"), event("routine_validated")],
    changed: [event("routine_drafted"), event("routine_sent"), event("routine_changed")],
  };

  for (const [type, rule] of Object.entries(routineTransitions)) {
    for (const [status, history] of Object.entries(histories)) {
      const allowed = (rule.from as readonly string[]).includes(status);
      it(`${type} from ${status} is ${allowed ? "allowed" : "refused"}`, () => {
        expect(foldRoutine(history).status).toBe(status);
        const verdict = checkTransition("routine", history, event(type as EventType));
        expect(verdict.ok).toBe(allowed);
        if (allowed) expect(foldRoutine([...history, event(type as EventType)]).status).toBe(rule.to);
      });
    }
  }
});

describe("events of any stream", () => {
  it("refuses an event on the wrong kind of stream", () => {
    expect(checkTransition("member", [], event("slot_proposed")).ok).toBe(false);
    expect(checkTransition("day", [], event("routine_drafted")).ok).toBe(false);
  });

  it("refuses a payload that does not match the contract", () => {
    const bad = { ...event("slot_proposed"), payload: { start: at } };
    expect(checkTransition("day", [], bad)).toEqual({ ok: false, reason: "slot_proposed has an invalid payload" });
  });

  it("refuses an unknown event type", () => {
    expect(checkTransition("day", [], { type: "berries_changed" as EventType, payload: {}, actorId: null }).ok).toBe(false);
  });

  it("always allows the member's stateless events", () => {
    for (const type of ["history_entry_recorded", "trace_opt_in_set", "physician_log_sent"] as const) {
      expect(checkTransition("member", [], event(type)).ok).toBe(true);
    }
  });
});
