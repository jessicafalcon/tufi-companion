// Decides whether an event may be written to a stream. Pure.
// The tables in src/contract/events.ts are the only source of valid transitions;
// this file reads them and adds nothing to them except the checks the contract
// states in words (a set needs an active session, a cheer needs someone who joined).
import {
  dayTransitions,
  duringSessionEvents,
  eventPayloads,
  eventStream,
  invitationTransitions,
  routineTransitions,
  type Event,
  type EventType,
  type Stream,
} from "@/contract";
import { currentSession, foldDay, foldRoutine, invitationStatus, type FoldEvent } from "./fold";

export type Candidate = Pick<Event, "type" | "payload" | "actorId">;
export type Verdict = { ok: true } | { ok: false; reason: string };

const ok: Verdict = { ok: true };
const refuse = (reason: string): Verdict => ({ ok: false, reason });

const has = <T extends object>(table: T, key: string): key is Extract<keyof T, string> => key in table;

/** May `candidate` be appended to a stream of this kind with this history? */
export function checkTransition(stream: Stream, history: readonly FoldEvent[], candidate: Candidate): Verdict {
  if (!has(eventPayloads, candidate.type)) return refuse(`unknown event type "${candidate.type}"`);
  const type: EventType = candidate.type;
  if (eventStream[type] !== stream) {
    return refuse(`${type} belongs to a ${eventStream[type]} stream, not a ${stream} stream`);
  }
  const payload = eventPayloads[type].safeParse(candidate.payload);
  if (!payload.success) return refuse(`${type} has an invalid payload`);

  if (stream === "day") return checkDay(history, candidate);
  if (stream === "routine") return checkRoutine(history, candidate);
  // Member events (history, opt-in, physician log) have no state.
  return ok;
}

function checkDay(history: readonly FoldEvent[], candidate: Candidate): Verdict {
  const day = foldDay(history);
  const session = currentSession(day);
  const payload = candidate.payload as { sessionId?: string; invitationId?: string };
  const type = candidate.type;

  // The nudge is written in any state and changes none (D-054).
  if (type === "nudge_sent") return ok;

  if (has(dayTransitions, type)) {
    const from: readonly string[] = dayTransitions[type].from;
    if (!from.includes(day.state)) return refuse(`${type} is not allowed from ${day.state}`);
    if ((type === "session_scored" || type === "berries_awarded") && payload.sessionId !== session?.sessionId) {
      return refuse(`${type} names a session that is not the day's current one`);
    }
    return ok;
  }

  if ((duringSessionEvents as readonly string[]).includes(type)) {
    if (day.state !== "session_active") return refuse(`${type} needs an active session, and the day is ${day.state}`);
    if (payload.sessionId !== session?.sessionId) return refuse(`${type} names a session that is not active`);
    if (type === "cheer_sent") {
      if (!candidate.actorId) return refuse("cheer_sent needs the circle member who sent it");
      if (invitationStatus(day, candidate.actorId) !== "joined") return refuse("cheer_sent needs a circle member who joined");
    }
    return ok;
  }

  if (has(invitationTransitions, type)) {
    // circle_invited is in dayTransitions and was handled above. These are one person's answer.
    if (!candidate.actorId) return refuse(`${type} needs the circle member it is about`);
    const status = invitationStatus(day, candidate.actorId);
    const from: readonly string[] = invitationTransitions[type].from;
    if (!from.includes(status)) return refuse(`${type} is not allowed when the invitation is ${status}`);
    if (payload.invitationId !== day.invitationId) return refuse(`${type} names another invitation`);
    return ok;
  }

  if (type === "showed_up") {
    if (day.state !== "scored") return refuse(`showed_up is written with session_scored, and the day is ${day.state}`);
    if (payload.sessionId !== session?.sessionId) return refuse("showed_up names a session that is not the day's current one");
    if (session?.showedUp) return refuse("showed_up is already written for this session");
    return ok;
  }

  return refuse(`${type} has no rule on a day stream`);
}

function checkRoutine(history: readonly FoldEvent[], candidate: Candidate): Verdict {
  const routine = foldRoutine(history);
  const type = candidate.type;
  if (!has(routineTransitions, type)) return refuse(`${type} has no rule on a routine stream`);
  const from: readonly string[] = routineTransitions[type].from;
  if (!from.includes(routine.status)) return refuse(`${type} is not allowed from ${routine.status}`);
  return ok;
}
