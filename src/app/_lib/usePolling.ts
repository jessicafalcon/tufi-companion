"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { createPollGate } from "./pollGate";

export const POLL_INTERVAL_MS = 1000;

export type Polled<T> = {
  /** The last good answer. A failed read never clears it. */
  data: T | null;
  /** Grows with every good answer that was applied. */
  version: number;
  /** True after several failed reads in a row, until the next good one. */
  reconnecting: boolean;
  /** Reads again at once, for use right after a tap. Resolves to the version then on screen. */
  refresh: () => Promise<number>;
};

/**
 * Calls `load` now and then once a second while the screen is mounted.
 * A failed read keeps the last good data and writes the detail to the console, never to the screen.
 * An answer whose read started before the latest `refresh` is dropped, so a poll already in
 * flight cannot undo the result of a tap.
 */
export function usePolling<T>(load: () => Promise<T>, name: string): Polled<T> {
  const [state, setState] = useState<{ data: T | null; version: number; reconnecting: boolean }>({ data: null, version: 0, reconnecting: false });
  const loadRef = useRef(load);
  const [gate] = useState(createPollGate);
  const ticking = useRef(false);

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const read = useCallback(
    async (isRefresh: boolean): Promise<number> => {
      const mine = gate.begin(isRefresh);
      try {
        const next = await loadRef.current();
        if (gate.accept(mine)) setState({ data: next, version: mine, reconnecting: false });
      } catch (e) {
        console.error(`[tufi] reading ${name} failed`, e);
        if (gate.fail(mine)) setState((s) => (s.reconnecting ? s : { ...s, reconnecting: true }));
      }
      return gate.applied();
    },
    [gate, name],
  );

  const refresh = useCallback(() => read(true), [read]);

  useEffect(() => {
    const tick = async () => {
      if (ticking.current) return;
      ticking.current = true;
      await read(false);
      ticking.current = false;
    };
    void tick();
    const timer = setInterval(tick, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [read]);

  return { ...state, refresh };
}
