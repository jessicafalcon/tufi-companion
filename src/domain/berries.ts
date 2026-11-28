// The berry rule (docs/contract.md, section 5; the "Berries" section of the brief).
// Pure: rules, totals and session eligibility in, a breakdown out.
// The values come from data/berry-rules.json. None is a constant here.
//
// 1. showedUp if at least one rep was detected, else the session earns 0.
// 2. form = round(formMax × capped good reps / routine target). Bad attempts never lower it (D-249).
// 3. finished if, for every exercise, the reps that met the form reached the target (D-051).
// 4. base = min(cap, showedUp + form + finished).
// 5. total = round(base × (1 + circleBoost)) if someone from the circle joined before the session was scored.
//    A session the member opened themselves, not through Tufi's message, is then multiplied by
//    openedByMemberMultiplier (D-249).
// 6. A session that is not rewarded (a further one the same day) earns 0 on every line.
//    Only a scored session in which at least one rep was detected counts as the day's
//    rewarded session (D-121): one that ended with no rep leaves the reward for the next.
import type { BerryBreakdown, BerryRules, ExerciseTotal } from "@/contract";

export type BerryInput = {
  totals: readonly ExerciseTotal[];
  /** At least one circle member had joined when the session was scored. */
  circleJoined: boolean;
  /** False for a further session the same day. */
  rewarded: boolean;
  openedByMember?: boolean;
};

const nothing = (rewarded: boolean): BerryBreakdown => ({
  showedUp: 0,
  form: 0,
  finished: 0,
  base: 0,
  boost: 0,
  total: 0,
  rewarded,
});

export function berries(rules: BerryRules, { totals, circleJoined, rewarded, openedByMember = false }: BerryInput): BerryBreakdown {
  if (!rewarded) return nothing(false);
  const detected = totals.reduce((sum, t) => sum + t.detected, 0);
  if (detected === 0) return nothing(true);

  const target = totals.reduce((sum, t) => sum + t.target, 0);
  const metForm = totals.reduce((sum, t) => sum + Math.min(t.metForm, t.target), 0);

  const showedUp = rules.showedUp;
  const form = Math.round((rules.formMax * metForm) / target);
  const finished = totals.every((t) => t.metForm >= t.target) ? rules.finished : 0;
  const base = Math.min(rules.cap, showedUp + form + finished);
  const withCircle = circleJoined ? Math.round(base + base * rules.circleBoost) : base;
  const total = openedByMember ? Math.round(withCircle * (rules.openedByMemberMultiplier ?? 1)) : withCircle;
  const openedByMemberBonus = total - withCircle;

  return { showedUp, form, finished, base, boost: total - base, total, rewarded: true, ...(openedByMemberBonus > 0 ? { openedByMemberBonus } : {}) };
}

/**
 * Whether a session that starts now is rewarded (D-121). The day's reward is used up only by a
 * scored session in which at least one rep was detected, which is exactly a session that has
 * `showed_up`. A session that ended with no rep earned zeros and leaves the reward for the next.
 */
export function nextSessionRewarded(rules: Pick<BerryRules, "rewardedSessionsPerDay">, sessions: readonly { showedUp: boolean }[]): boolean {
  return sessions.filter((s) => s.showedUp).length < rules.rewardedSessionsPerDay;
}

/** A missed day: no session, no event, and nothing taken away. */
export const missedDay = (): BerryBreakdown => nothing(true);

// --- The ledger --------------------------------------------------------------

export type LedgerEntry = { day: string; sessionId: string; berries: number; ruleVersion: string; isSample: boolean };

/**
 * The balance is the sum of the berries as they were awarded. It reads the stored
 * breakdowns and never recomputes them, so a changed value does not change it (D-037).
 */
export function balance(entries: readonly LedgerEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.berries, 0);
}

