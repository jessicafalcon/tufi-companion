// Finishing a session, the berry ledger, the scorecard and the replay.
//
// Berries are frozen once given (D-037): `berries_awarded` stores the breakdown and
// the rule version, and the scorecard and the balance show those stored numbers.
// Only `replayBerries` recomputes, and it writes nothing.
import { and, asc, eq, like } from "drizzle-orm";
import {
  dayStreamId,
  type BerryBreakdown,
  type Event,
  type ExerciseTotal,
  type Scorecard,
} from "@/contract";
import { balance, berries, type LedgerEntry } from "@/domain/berries";
import { comparisonFacts } from "@/domain/facts";
import { currentSession, foldDay, foldMember, type SessionState } from "@/domain/fold";
import { parisDay } from "@/domain/time";
import { exerciseTotals, sumTotals } from "@/domain/totals";
import { loadBerryRules } from "../data-files";
import { readStream, toEvent, withStream, type Executor } from "../event-store";
import { events } from "../schema";
import { templateSentence } from "@/model/templates";
import { exerciseFiles, findRoutineId, readRoutine, sessionReps, type SessionDeps } from "./session";

/** The three counts of a session, judged now from its stored reps and the exercise files. */
async function totalsOf(deps: SessionDeps, executor: Executor, session: Pick<SessionState, "sessionId" | "routineId">): Promise<ExerciseTotal[]> {
  const routine = await readRoutine(executor, session.routineId);
  return exerciseTotals(routine.exercises, await sessionReps(executor, session.sessionId), exerciseFiles(deps, routine.exercises));
}

/**
 * The member finishes or leaves: `session_scored`, `showed_up` when at least one rep
 * was detected, then `berries_awarded` with the breakdown, all in one transaction.
 */
export async function finishSession(
  deps: SessionDeps,
  memberId: string,
  body: { sessionId: string; reason: "completed" | "ended_early" },
): Promise<{ totals: ExerciseTotal[]; berries: BerryBreakdown; circleJoined: boolean }> {
  const rules = deps.berryRules ?? loadBerryRules();
  const ref = { stream: "day" as const, streamId: dayStreamId(memberId, parisDay(deps.clock.now())) };

  return withStream(deps.database, ref, deps.clock, async (stream) => {
    await stream.append({ type: "session_scored", payload: body, actor: "member", actorId: memberId });
    // Folded after the event, so `circleJoined` is who had joined at the moment of scoring.
    const session = currentSession(foldDay(stream.events))!;
    const totals = await totalsOf(deps, stream.tx, session);

    if (sumTotals(totals).detected > 0) {
      await stream.append({ type: "showed_up", payload: { sessionId: session.sessionId }, actor: "system", actorId: null });
    }
    const breakdown = berries(rules.data, { totals, circleJoined: session.circleJoined, rewarded: session.rewarded, openedByMember: session.openedByMember });
    await stream.append({
      type: "berries_awarded",
      payload: { sessionId: session.sessionId, breakdown, ruleVersion: rules.versionId },
      actor: "system",
      actorId: null,
    });
    return { totals, berries: breakdown, circleJoined: session.circleJoined };
  });
}

// --- Reading the member's days -------------------------------------------------

type DayOfMember = { day: string; isSample: boolean; sessions: SessionState[] };

/** Every day stream of one member (or of everyone), oldest day first, folded. */
async function daysOf(executor: Executor, memberId?: string): Promise<(DayOfMember & { memberId: string })[]> {
  const rows = await executor
    .select()
    .from(events)
    .where(memberId ? and(eq(events.stream, "day"), like(events.streamId, `${memberId}:%`)) : eq(events.stream, "day"))
    .orderBy(asc(events.seq));
  const byStream = new Map<string, Event[]>();
  for (const row of rows) byStream.set(row.streamId, [...(byStream.get(row.streamId) ?? []), toEvent(row)]);
  return [...byStream.entries()]
    .map(([streamId, dayEvents]) => {
      const [member, day] = streamId.split(":");
      return { memberId: member, day, isSample: dayEvents.some((e) => e.isSample), sessions: foldDay(dayEvents).sessions };
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** The ledger: one line per session that was awarded berries, as they were given. */
export async function berryLedger(executor: Executor, memberId: string): Promise<{ entries: LedgerEntry[]; balance: number }> {
  const entries = (await daysOf(executor, memberId)).flatMap(({ day, isSample, sessions }) =>
    sessions
      .filter((s) => s.berries !== null)
      .map((s) => ({ day, sessionId: s.sessionId, berries: s.berries!.total, ruleVersion: s.berryRuleVersion!, isSample })),
  );
  return { entries, balance: balance(entries) };
}

/**
 * The scorecard. Berries are the stored breakdowns; the three counts are judged on this read.
 * A missed earlier day is a row of zeros. `comparison` is two sentences from the model layer.
 */
export async function scorecard(deps: SessionDeps, memberId: string, options: { waitForModel?: boolean } = {}): Promise<Scorecard> {
  const today = parisDay(deps.clock.now());
  const days = await daysOf(deps.database, memberId);
  const member = foldMember(await readStream(deps.database, { stream: "member", streamId: memberId }));

  // The target of the member's routine as it is now, for a day that has no session to take it from.
  let target: number | null = null;
  const routineTarget = async () => {
    if (target === null) {
      const routineId = await findRoutineId(deps.database, memberId);
      const routine = routineId ? await readRoutine(deps.database, routineId) : null;
      target = routine ? routine.exercises.reduce((sum, e) => sum + e.sets * e.reps, 0) : 0;
    }
    return target;
  };

  // The day's rewarded session that showed up if there is one, else its last awarded session.
  // A session that ended with no rep is also marked rewarded (D-121), so it must not hide a later one.
  const awardedOn = (day: DayOfMember) => {
    const awarded = day.sessions.filter((s) => s.berries !== null);
    return awarded.find((s) => s.rewarded && s.showedUp) ?? awarded.at(-1) ?? null;
  };

  const todaySession = days.filter((d) => d.day === today).map(awardedOn)[0] ?? null;
  const earlierDays: Scorecard["earlierDays"] = [];
  for (const day of days.filter((d) => d.day < today)) {
    const session = awardedOn(day);
    if (session) {
      const sums = sumTotals(await totalsOf(deps, deps.database, session));
      earlierDays.push({ day: day.day, ...sums, berries: session.berries!.total, isSample: day.isSample });
    } else {
      // A day with a slot and no session: a missed day. Nothing detected, nothing earned, nothing taken away.
      earlierDays.push({ day: day.day, detected: 0, metForm: 0, target: await routineTarget(), berries: 0, isSample: day.isSample });
    }
  }

  const card = {
    today: todaySession && {
      totals: await totalsOf(deps, deps.database, todaySession),
      berries: todaySession.berries!,
      circleJoined: todaySession.circleJoined,
    },
    earlierDays,
  };
  // The two sentences: written by the model layer when there is one, else the template.
  // Only the finish request waits for the model, and at most the contract's time limit;
  // any other read gets what is stored, or the template while the model writes.
  const facts = comparisonFacts(card, today);
  const comparison = !facts
    ? null
    : !deps.sentences
      ? templateSentence("day_comparison", facts)
      : options.waitForModel
        ? await deps.sentences.interpret("day_comparison", facts)
        : await deps.sentences.sentenceNow("day_comparison", facts);
  return {
    ...card,
    berryBalance: (await berryLedger(deps.database, memberId)).balance,
    comparison,
    physicianLogReady: todaySession !== null,
    physicianLogSentAt: member.physicianLogSentAt,
  };
}

// --- Replay --------------------------------------------------------------------

export type ReplayLine = {
  memberId: string;
  day: string;
  sessionId: string;
  isSample: boolean;
  totals: { detected: number; metForm: number; target: number };
  circleJoined: boolean;
  awarded: { total: number; ruleVersion: string };
  wouldEarn: { total: number; ruleVersion: string; breakdown: BerryBreakdown };
};

/**
 * For every session that was awarded berries: what it was given, and what it would earn
 * under the rules passed in (by default the current data/berry-rules.json). Writes nothing.
 */
export async function replayBerries(deps: SessionDeps, memberId?: string): Promise<ReplayLine[]> {
  const rules = deps.berryRules ?? loadBerryRules();
  const lines: ReplayLine[] = [];
  for (const day of await daysOf(deps.database, memberId)) {
    for (const session of day.sessions) {
      if (!session.berries) continue;
      const totals = await totalsOf(deps, deps.database, session);
      const breakdown = berries(rules.data, { totals, circleJoined: session.circleJoined, rewarded: session.rewarded, openedByMember: session.openedByMember });
      lines.push({
        memberId: day.memberId,
        day: day.day,
        sessionId: session.sessionId,
        isSample: day.isSample,
        totals: sumTotals(totals),
        circleJoined: session.circleJoined,
        awarded: { total: session.berries.total, ruleVersion: session.berryRuleVersion! },
        wouldEarn: { total: breakdown.total, ruleVersion: rules.versionId, breakdown },
      });
    }
  }
  return lines;
}
