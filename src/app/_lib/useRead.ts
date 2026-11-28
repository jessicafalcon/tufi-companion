"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startReading, type Reading } from "./reading";

type Options<T> = Pick<Reading<T>, "complete" | "followUp">;

/**
 * Reads something that is not polled: once when `key` changes or `reload` is called.
 * It reads again every second while a read has failed, or while `complete` says the answer is not
 * the one waited for (D-205), and a few more times while `followUp` asks for it (D-210).
 * A failed read keeps the last good data and goes to the console. An answer equal to the one on
 * screen is not applied, so it redraws nothing.
 */
export function useRead<T>(load: () => Promise<T>, key: string | null, name: string, options: Options<T> = {}): { data: T | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [nonce, setNonce] = useState(0);
  const latest = useRef({ load, options, shown: "" });

  useEffect(() => {
    latest.current.load = load;
    latest.current.options = options;
  });

  useEffect(() => {
    if (key === null) return;
    return startReading<T>({
      name,
      load: () => latest.current.load(),
      onData: (value) => {
        const text = JSON.stringify(value);
        if (text === latest.current.shown) return;
        latest.current.shown = text;
        setData(value);
      },
      complete: (value) => latest.current.options.complete?.(value) ?? true,
      followUp: {
        wanted: (value) => latest.current.options.followUp?.wanted(value) ?? false,
        // The list of waits is read when the effect starts; it is a constant wherever it is used.
        delaysMs: latest.current.options.followUp?.delaysMs ?? [],
      },
    });
  }, [key, nonce, name]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, reload };
}
