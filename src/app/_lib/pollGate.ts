// Decides which answers of a poll are applied (D-205). No React here, so it can be tested alone.

/** After this many failed reads in a row a screen may say it is reconnecting. */
export const FAILURES_BEFORE_NOTICE = 3;

export function createPollGate() {
  let started = 0; // number of the latest read started
  let barrier = 0; // reads numbered below this are stale
  let applied = 0; // number of the read now on screen
  let failures = 0;
  return {
    /** A read starts. A refresh (after a tap) makes every earlier read stale. */
    begin(isRefresh: boolean): number {
      started += 1;
      if (isRefresh) barrier = started;
      return started;
    },
    /** A read answered. True if its answer should go on screen. */
    accept(read: number): boolean {
      if (read < barrier || read < applied) return false;
      applied = read;
      failures = 0;
      return true;
    },
    /** A read failed. True if the screen should now say it is reconnecting. */
    fail(read: number): boolean {
      if (read < barrier) return false;
      failures += 1;
      return failures >= FAILURES_BEFORE_NOTICE;
    },
    applied: () => applied,
  };
}
