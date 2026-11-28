"use client";

import { useEffect, useMemo, useState } from "react";
import type { Trace } from "@/contract";
import { advance, frameIndexAt, frameTimesMs, playerStart, togglePlay, type Player } from "./replay";

/**
 * Plays a trace at its own timing, starting at once, and stops on the last frame (task 3.8, D-215).
 * Shared by the reviewer's replay and the member's physician log (D-061, D-234). Give the component
 * that uses it a `key` per rep, so another rep starts from its own first frame.
 */
export function useTracePlayer(trace: Trace) {
  const times = useMemo(() => frameTimesMs(trace), [trace]);
  const durationMs = times.at(-1) ?? 0;
  const [player, setPlayer] = useState<Player>(playerStart);

  useEffect(() => {
    if (!player.playing) return;
    let last: number | null = null;
    let request = requestAnimationFrame(function tick(now) {
      const by = last === null ? 0 : now - last;
      last = now;
      setPlayer((p) => advance(p, by, durationMs));
      request = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(request);
  }, [player.playing, durationMs]);

  return {
    index: frameIndexAt(times, player.elapsedMs),
    playing: player.playing,
    /** Play or pause; at the end, play starts again from the first frame. */
    toggle: () => setPlayer((p) => togglePlay(p, durationMs)),
    /** From the first frame, playing. */
    replay: () => setPlayer(playerStart),
  };
}
