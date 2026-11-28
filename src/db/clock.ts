// The real clock. Routes and commands pass it into the rules; the rules never read the time.
import type { Clock } from "@/contract";

export const systemClock: Clock = { now: () => new Date().toISOString() };

/** A clock that always shows the same instant. For tests and replays. */
export const fixedClock = (instant: string): Clock => ({ now: () => instant });
