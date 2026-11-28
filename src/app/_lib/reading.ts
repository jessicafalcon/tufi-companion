// Reads something that is not polled, with the retries of D-205 and the follow-up reads of D-210.
// No React here: timers are the only clock, so a test can drive it with fake timers.

export const RETRY_AFTER_FAILURE_MS = 1000;

export type Reading<T> = {
  load: () => Promise<T>;
  /** Called with every answer that should go on screen. */
  onData: (value: T) => void;
  /** What is being read, for the console. */
  name: string;
  /** False while the answer is not yet the one waited for: the read is repeated every second, as after a failure. */
  complete?: (value: T) => boolean;
  /**
   * Further reads after a complete answer, while `wanted` says another read could bring something better.
   * `delaysMs[n]` is the wait before the nth further read, counted from the answer before it. When the
   * list is used up, or `wanted` says no, reading stops. A further read that fails is not repeated.
   */
  followUp?: { wanted: (value: T) => boolean; delaysMs: readonly number[] };
};

/** Starts reading now. Returns a function that stops it. */
export function startReading<T>({ load, onData, name, complete = () => true, followUp }: Reading<T>): () => void {
  let current = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let followUpsDone = 0;
  let last: { value: T } | null = null; // the latest complete answer

  const schedule = (ms: number) => {
    timer = setTimeout(() => void read(), ms);
  };

  const scheduleFollowUp = () => {
    if (!followUp || !last || !followUp.wanted(last.value)) return;
    if (followUpsDone >= followUp.delaysMs.length) return;
    schedule(followUp.delaysMs[followUpsDone]);
    followUpsDone += 1;
  };

  const read = async () => {
    try {
      const next = await load();
      if (!current) return;
      onData(next);
      if (!complete(next)) return schedule(RETRY_AFTER_FAILURE_MS);
      last = { value: next };
    } catch (e) {
      console.error(`[tufi] reading ${name} failed`, e);
      if (!current) return;
      // Before the first complete answer a failure is tried again every second (D-205).
      if (!last) return schedule(RETRY_AFTER_FAILURE_MS);
    }
    scheduleFollowUp();
  };

  void read();
  return () => {
    current = false;
    clearTimeout(timer);
  };
}
