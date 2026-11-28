// When a failed model call is tried again (D-116). Pure: the logged attempts for one task and
// set of facts, the provider that would be asked, and the time in; a decision out.
//
//   a call that passed the check   -> reused for good, whoever wrote it; the provider is not asked again
//   only failed calls              -> a new call, but not before a wait that grows with each failure
//                                     of this provider, so a provider that is down is not asked on every poll
//   a provider that always gives the same answer for the same facts (the recorded one)
//                                  -> a failure is final for that provider and that recording
//
// Every attempt stays its own row in model_calls. Nothing here edits or deletes one.
import type { Instant } from "@/contract";
import type { Provider } from "./provider";
import type { StoredCall } from "./store";

/**
 * How long to wait after the 1st, 2nd, 3rd failure, and after every later one.
 * 5 seconds lets a slow first call be tried again while the member is still on the screen;
 * from the fourth failure on, a provider that stays down is asked once in five minutes per sentence.
 */
export const RETRY_WAITS_SECONDS = [5, 20, 80, 300] as const;

export type RetryDecision =
  /** Show this call's sentence. No provider call. */
  | { kind: "reuse"; call: StoredCall }
  /** Ask the provider now. `last` is the latest failed attempt, if there is one. */
  | { kind: "call"; last: StoredCall | null }
  /** Show the template; the provider may be asked again from `retryAt`, or never when it is null. */
  | { kind: "wait"; last: StoredCall; retryAt: Instant | null };

const passed = (call: StoredCall) => call.checkPassed && !call.usedTemplate && call.output !== null;

export function waitAfterFailures(failures: number): number {
  return RETRY_WAITS_SECONDS[Math.min(failures, RETRY_WAITS_SECONDS.length) - 1] * 1000;
}

/** `calls` are the logged attempts for one task and facts, in any order. */
export function decideRetry(calls: readonly StoredCall[], provider: Pick<Provider, "name" | "model" | "repeatable">, now: Instant): RetryDecision {
  const newestFirst = [...calls].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const good = newestFirst.find(passed);
  if (good) return { kind: "reuse", call: good };

  // Only this provider's own failures count: a recorded miss says nothing about a live model.
  const own = newestFirst.filter((call) => call.provider === provider.name && call.model === provider.model);
  if (own.length === 0) return { kind: "call", last: newestFirst[0] ?? null };
  const last = own[0];

  // The same question to the same recording gives the same answer: asking again would only add rows.
  if (provider.repeatable) return { kind: "wait", last, retryAt: null };

  const retryAt = new Date(new Date(last.createdAt).getTime() + waitAfterFailures(own.length)).toISOString();
  return now >= retryAt ? { kind: "call", last } : { kind: "wait", last, retryAt };
}
