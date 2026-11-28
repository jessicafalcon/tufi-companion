"use client";

import { useCallback, useRef, useState } from "react";
import { ApiFailure } from "./api";

/**
 * Sends a tap and then reads the state again (D-205).
 * - A second tap while one is being sent is ignored, even in the same tick.
 * - A 409 means the state had already moved on: nothing is shown.
 * - Any other failure sets `failed`, until the next good poll.
 */
export function useTap(refresh: () => Promise<number>, version: number) {
  const [busy, setBusy] = useState(false);
  const [failedAt, setFailedAt] = useState<number | null>(null);
  const lock = useRef(false);

  const send = useCallback(
    async (request: () => Promise<unknown>) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      let failed = false;
      try {
        await request();
      } catch (e) {
        const alreadyDone = e instanceof ApiFailure && e.status === 409;
        if (!alreadyDone) failed = true;
        console.error(`[tufi] a tap ${alreadyDone ? "was refused: the state had moved on" : "failed"}`, e);
      }
      const seen = await refresh();
      setFailedAt(failed ? seen : null);
      lock.current = false;
      setBusy(false);
    },
    [refresh],
  );

  const tap = (request: () => Promise<unknown>) => () => void send(request);
  return { busy, tap, send, failed: failedAt !== null && version <= failedAt };
}
