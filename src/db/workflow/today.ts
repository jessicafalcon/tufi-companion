// What the member's screens read: today's state (polled once a second), where a number
// came from, and the log for a physician. Nothing here waits for a model: the sentences
// are the templates until a stored model sentence exists (tasks 4.1 to 4.3).
import { and, asc, eq, inArray, isNotNull, like, sql } from "drizzle-orm";
import {
  dayStreamId,
  nudgeText,
  type CalendarAdapter,
  type Clock,
  type Event,
  type FlaggedRep,
  type InvitationStatus,
  ModelCall,
  type MemberToday,
  type PhysicianLog,
  type Provenance,
  type RoutineStatus,
  type Sentence,
} from "@/contract";
import { slotFacts } from "@/domain/facts";
import { currentSession, foldDay, foldMember, invitationStatus } from "@/domain/fold";
import { checkpointCue, judgeRep } from "@/domain/judge";
import { physicianLog, type LogDay } from "@/domain/physician-log";
import { parisDay } from "@/domain/time";
import { databaseStore } from "@/model/store";
import { templateSentence } from "@/model/templates";
import { loadBerryRules, loadExercises, loadSlotRules } from "../data-files";
import { appendEvent, readStream, toEvent, type Database, type Executor } from "../event-store";
import { accounts, circleLinks, events, reps } from "../schema";
import { nudgeDriverFrom, nudgeLink } from "../nudge";
import { demoToken } from "../seed";
import { scorecard } from "./berries";
import { circleEnabled, hashToken } from "./circle";
import { WorkflowError } from "./errors";
import { draftRoutineFor, memberRoutine } from "./routine";
import { findRoutineId, type SentenceWriter } from "./session";
import { ensureSlot, type EnergyDeps } from "./slot";

type Deps = { database: Database; clock: Clock; calendar: CalendarAdapter; sentences?: SentenceWriter } & EnergyDeps;

export const demoEnabled = () => process.env.DEMO_RESET_ENABLED === "true";

/** The member's circle: first names, account ids and token hashes, in the order of their links' ids (the seed's order). */
async function circleOf(executor: Executor, memberId: string) {
  return executor
    .select({ id: accounts.id, firstName: accounts.firstName, tokenHash: circleLinks.tokenHash })
    .from(circleLinks)
    .innerJoin(accounts, eq(accounts.id, circleLinks.circleAccountId))
    .where(eq(circleLinks.memberId, memberId))
    .orderBy(asc(circleLinks.id));
}

/** GET /api/member/today. Reading it makes sure the day has a current slot, and writes nothing else. */
/**
 * `origin` is the address the request came from: the link of the nudge's text when NUDGE_LINK_URL is not set (D-054).
 */
export async function memberToday(deps: Deps, memberId: string, origin = ""): Promise<MemberToday> {
  const { database, clock } = deps;
  const [account] = await database.select().from(accounts).where(eq(accounts.id, memberId)).limit(1);
  if (!account) throw new WorkflowError("not_found", "There is no such member.");

  const member = foldMember(await readStream(database, { stream: "member", streamId: memberId }));
  if (!(await findRoutineId(database, memberId))) await draftRoutineFor(deps, memberId);
  const routine = await memberRoutine(deps, memberId);
  const day = await ensureSlot(deps, memberId);
  const circle = await circleOf(database, memberId);
  const files = loadExercises();
  const session = currentSession(day);

  const facts = slotFacts({
    memberFirstName: account.firstName,
    history: member.history,
    day,
    now: clock.now(),
    exerciseCount: routine.exercises.length,
    minutes: loadSlotRules().data.lengthMinutes,
    validated: routine.status === "validated",
  });

  const cheerFrom = session?.lastCheer && circle.find((c) => c.id === session.lastCheer?.actorId);
  // CIRCLE_ENABLED=false hides the circle from the member's screen: both lists are empty (D-053).
  const shown = circleEnabled() ? circle : [];
  return {
    member: { firstName: account.firstName },
    history: member.history,
    day: {
      state: day.state,
      skippedSlots: day.skippedSlots.map((s) => ({ start: s.start })),
      // The reason is there only for a slot proposed with SLOT_PICK=energy (D-053).
      proposedSlot: day.proposedSlot && {
        start: day.proposedSlot.start,
        end: day.proposedSlot.end,
        ...(day.proposedSlot.reason && { reason: day.proposedSlot.reason }),
      },
      // Never waits for a model: the stored sentence, or the template while the model writes it.
      slotSentence: facts && (deps.sentences ? await deps.sentences.sentenceNow("slot_sentence", facts) : templateSentence("slot_sentence", facts)),
    },
    routine: {
      id: routine.routineId,
      status: routine.status as RoutineStatus,
      decidedAt: routine.decidedAt,
      note: routine.note,
      exercises: routine.exercises.map((e) => ({ ...e, name: files[e.exerciseId]?.data.name ?? e.exerciseId })),
      traceOptIn: member.traceOptIn,
    },
    circle: shown.map((c) => ({ firstName: c.firstName, status: invitationStatus(day, c.id) as InvitationStatus })),
    session: session && {
      id: session.sessionId,
      lastCheer: session.lastCheer && cheerFrom ? { at: session.lastCheer.at, fromFirstName: cheerFrom.firstName } : null,
    },
    // Today's last nudge, its text rebuilt from the stored kind and energy (D-054). The key is absent when there is no nudge channel.
    ...(nudgeDriverFrom() !== "none" && {
      nudge: day.lastNudge
        ? { text: nudgeText(day.lastNudge.kind, day.lastNudge.energy, nudgeLink(origin)), at: day.lastNudge.at, channel: day.lastNudge.channel, delivered: day.lastNudge.delivered }
        : null,
    }),
    // Only in the demo: the circle members' page addresses, the juror's first. A token is derived
    // from DEMO_KEY, never stored, and is listed only if its hash is the one on the link.
    demo: demoEnabled()
      ? { circlePageUrls: shown.filter((c) => hashToken(demoToken(c.id)) === c.tokenHash).map((c) => `/circle/${demoToken(c.id)}`) }
      : null,
  };
}

// --- Where this came from ------------------------------------------------------------------

const only = (all: readonly Event[], ...types: Event["type"][]) => all.filter((e) => types.includes(e.type));

/** GET /api/member/provenance: the events behind a number or a sentence, and the rule that produced it. */
export async function provenance(deps: Deps, memberId: string, subject: "berries" | "totals" | "slot" | "comparison"): Promise<Provenance> {
  const { database, clock } = deps;
  /** The logged model call behind a sentence, or null when the sentence has none (a plain template). */
  const callBehind = async (sentence: Sentence | null): Promise<ModelCall | null> => {
    if (!sentence?.callId) return null;
    const call = await databaseStore(database).findById(sentence.callId);
    // Parsed with the contract's shape, which drops the facts hash.
    return call ? ModelCall.parse(call) : null;
  };
  const today = parisDay(clock.now());
  const dayEvents = await readStream(database, { stream: "day", streamId: dayStreamId(memberId, today) });
  const day = foldDay(dayEvents);
  const session = currentSession(day);

  switch (subject) {
    case "berries":
      return {
        events: only(dayEvents, "circle_joined", "session_started", "session_scored", "showed_up", "berries_awarded"),
        // The version that awarded them, as stored; not the file as it is today.
        rule: { name: "data/berry-rules.json", versionId: session?.berryRuleVersion ?? loadBerryRules().versionId },
        modelCall: null,
      };
    case "totals": {
      const files = loadExercises();
      return {
        events: only(dayEvents, "session_started", "set_recorded", "session_scored"),
        rule: { name: "data/exercises/", versionId: Object.values(files).map((f) => f.versionId).join(", ") },
        modelCall: null,
      };
    }
    case "slot": {
      const history = only(await readStream(database, { stream: "member", streamId: memberId }), "history_entry_recorded");
      return {
        events: [...history, ...only(dayEvents, "slot_proposed", "slot_skipped", "slot_accepted")],
        rule: { name: "data/slot-rules.json", versionId: day.proposedSlot?.ruleVersion ?? loadSlotRules().versionId },
        // The call that wrote Tufi's sentence, or that was rejected in favour of the template.
        modelCall: await callBehind((await memberToday(deps, memberId)).day.slotSentence),
      };
    }
    case "comparison": {
      const rows = await database
        .select()
        .from(events)
        .where(and(eq(events.stream, "day"), like(events.streamId, `${memberId}:%`), inArray(events.type, ["session_scored", "berries_awarded"])))
        .orderBy(asc(events.seq));
      return {
        events: rows.map(toEvent),
        rule: { name: "template: day_comparison", versionId: "src/model/templates.ts" },
        modelCall: await callBehind((await scorecard(deps, memberId)).comparison),
      };
    }
  }
}

// --- The log for a physician ----------------------------------------------------------------

/** GET /api/member/physician-log. Built on every read; nothing is shared by reading it. */
export async function physicianLogFor(deps: Deps, memberId: string): Promise<PhysicianLog> {
  const { database } = deps;
  const routine = await memberRoutine(deps, memberId);
  const member = foldMember(await readStream(database, { stream: "member", streamId: memberId }));
  const [reviewer] = routine.reviewerId ? await database.select().from(accounts).where(eq(accounts.id, routine.reviewerId)).limit(1) : [];

  const rows = await database.select().from(events).where(and(eq(events.stream, "day"), like(events.streamId, `${memberId}:%`))).orderBy(asc(events.seq));
  const byDay = new Map<string, Event[]>();
  for (const row of rows) {
    const day = row.streamId.split(":")[1];
    byDay.set(day, [...(byDay.get(day) ?? []), toEvent(row)]);
  }
  const days: LogDay[] = [];
  for (const [day, dayEvents] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const sessionIds = foldDay(dayEvents).sessions.map((s) => s.sessionId);
    const stored = sessionIds.length === 0 ? [] : await database.select().from(reps).where(inArray(reps.sessionId, sessionIds));
    days.push({
      day,
      isSample: dayEvents.some((e) => e.isSample),
      reps: stored.map((r) => ({ id: r.id, exerciseId: r.exerciseId, measurements: r.measurements, hasTrace: r.trace !== null })),
    });
  }

  const files = Object.fromEntries(Object.entries(loadExercises()).map(([id, f]) => [id, f.data]));
  return physicianLog({
    routine: { exercises: routine.exercises, status: routine.status as RoutineStatus, validatedBy: routine.status === "validated" || routine.status === "changed" ? (reviewer?.firstName ?? null) : null },
    days,
    exercises: files,
    traceOptIn: member.traceOptIn,
  });
}

/** POST /api/member/physician-log/send: the member's tap. One event; nothing leaves the app. */
export async function sendPhysicianLog({ database, clock }: Deps, memberId: string): Promise<{ sentAt: string }> {
  const event = await appendEvent(database, memberId, clock, { type: "physician_log_sent", payload: { recipient: "simulated" }, actor: "member", actorId: memberId });
  return { sentAt: event.occurredAt };
}

// --- Flagged reps: the reviewer's view, and the member's own (D-061) ---------------------------

/** The member a session belongs to, found through its `session_started` event. */
async function memberOfSession(executor: Executor, sessionId: string): Promise<string | null> {
  const [row] = await executor
    .select({ streamId: events.streamId })
    .from(events)
    .where(and(eq(events.type, "session_started"), sql`${events.payload}->>'sessionId' = ${sessionId}`))
    .limit(1);
  return row ? row.streamId.split(":")[0] : null;
}

const optedIn = async (executor: Executor, memberId: string) =>
  foldMember(await readStream(executor, { stream: "member", streamId: memberId })).traceOptIn;

/**
 * GET /api/reviewer/flagged-reps: the reps that have a trace and a fault, with the fault that matters most
 * and that checkpoint's cue from the current exercise file (D-051), left out when the file no longer has it.
 * GET /api/member/flagged-reps passes `memberId`: the same list, holding only that member's own reps (D-061).
 */
export async function flaggedReps(
  { database, exercises }: Pick<Deps, "database"> & { exercises?: ReturnType<typeof loadExercises> },
  memberId?: string,
): Promise<FlaggedRep[]> {
  const files = exercises ?? loadExercises();
  if (memberId !== undefined && !(await optedIn(database, memberId))) return [];
  const rows = await database.select().from(reps).where(isNotNull(reps.trace)).orderBy(asc(reps.receivedAt), asc(reps.repIndex));
  const allowed = new Map<string, boolean>();
  const flagged: FlaggedRep[] = [];
  for (const row of rows) {
    if (!allowed.has(row.sessionId)) {
      const owner = await memberOfSession(database, row.sessionId);
      allowed.set(row.sessionId, owner !== null && (memberId === undefined || owner === memberId) && (await optedIn(database, owner)));
    }
    const exercise = files[row.exerciseId]?.data;
    const fault = exercise && judgeRep(row.measurements, exercise).faults[0];
    if (allowed.get(row.sessionId) && fault) {
      const cue = checkpointCue(exercise, fault.checkpointId);
      flagged.push({ repId: row.id, exerciseId: row.exerciseId, checkpointId: fault.checkpointId, offBy: fault.offBy, ...(cue === undefined ? {} : { cue }) });
    }
  }
  return flagged;
}

/**
 * GET /api/reviewer/reps/[repId]/trace: joint positions of a flagged rep, only while the member is opted in.
 * GET /api/member/reps/[repId]/trace passes `memberId`: another member's rep is not found either (D-061).
 */
export async function repTrace({ database }: Pick<Deps, "database">, repId: string, memberId?: string): Promise<unknown> {
  const [row] = await database.select().from(reps).where(eq(reps.id, repId)).limit(1);
  const owner = row?.trace ? await memberOfSession(database, row.sessionId) : null;
  const mine = memberId === undefined || owner === memberId;
  if (!row?.trace || !owner || !mine || !(await optedIn(database, owner))) throw new WorkflowError("not_found", "There is no trace for this rep.");
  return row.trace;
}
