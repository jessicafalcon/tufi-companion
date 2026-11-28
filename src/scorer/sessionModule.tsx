"use client";
// What the session screen mounts (D-203): the camera scorer as a `Scorer`, the piece of screen
// it needs (the camera picture with the skeleton, and what comes next while it waits), and the
// set's frame rate. The session screen's `createScorerModule` returns this for the kind 'camera'.
//
// Nothing here touches the browser until the Panel is on the page and start() is called, so
// creating the module while the page is rendered on the server is safe.
import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { Exercise, Scorer } from "@/contract";
import type { StartReading } from "./pipeline";
import { createCameraScorer, type CameraScorerOptions } from "./camera/cameraScorer";
import { SETTINGS } from "./settings";
import { createStartHint, waitingView, type WaitingView } from "./transition";

export type CameraScorerModule = {
  kind: "camera";
  scorer: Scorer;
  /** The camera picture with the skeleton over it. Render it once, wherever the stand-in's buttons would go. */
  Panel: () => ReactNode;
  /** Frames per second of the exercise that just ran, for `frameRate` when the set is sent. Null before two frames. */
  frameRate: () => number | null;
  /** Tests only: hands over a video element, as the Panel's effect does in a browser. */
  __attachForTests: (video: HTMLVideoElement) => void;
};

/** What the Panel shows besides the picture. */
export type PanelView = {
  /** Set while the scorer waits for the starting position: what comes next and how to begin. */
  waiting: WaitingView | null;
  /** Set when the scorer could not start or gave up, as a sentence. */
  error: string | null;
  /**
   * While waiting: why the starting position is not accepted, as a code, or null. The Panel does
   * not show it: the words a member would read for each code are not written yet.
   */
  startReason: StartReading['reason'];
  /** While waiting: a line telling the member what to change, or null. Only "Sit a little further back" exists (D-314). */
  hint: string | null;
};

const stage: CSSProperties = { position: "relative", background: "#000", aspectRatio: "16 / 9", overflow: "hidden", width: "100%" };
// Shown as a mirror, as the person expects. The points themselves are not changed.
const layer: CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", transform: "scaleX(-1)" };
const banner: CSSProperties = { position: "absolute", left: 0, right: 0, bottom: 0, padding: "8px 12px", background: "rgba(0, 0, 0, 0.65)", color: "#fff" };
const bar: CSSProperties = { height: 4, background: "#fff", marginTop: 6, transition: "width 100ms linear" };

/**
 * `traceOptIn` is the member's opt-in to keeping the joint positions of a flagged rep (D-323):
 * `true`, or a function asked at each rep. Without it no rep carries a `trace`.
 */
export function createCameraScorerModule(options: Pick<CameraScorerOptions, "accent" | "base" | "deps" | "settings" | "traceOptIn"> = {}): CameraScorerModule {
  let exercise: Exercise | null = null;
  let view: PanelView = { waiting: null, error: null, startReason: null, hint: null };
  let hints: ReturnType<typeof createStartHint> | null = null;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const show = (next: PanelView) => {
    const same = next.error === view.error && next.waiting?.title === view.waiting?.title && next.waiting?.held === view.waiting?.held && next.startReason === view.startReason && next.hint === view.hint;
    if (same) return;
    view = next;
    for (const listener of listeners) listener();
  };

  const camera = createCameraScorer({
    ...options,
    onStep(step) {
      if (!exercise) return;
      if (step.status === "counting") return show({ waiting: null, error: null, startReason: null, hint: null });
      // Not seen for a moment: the "next" line stays, so it does not flicker. The hint goes: its reason no longer holds.
      if (step.status !== "waiting_for_start_position") {
        hints?.update(step.t, null);
        return show({ ...view, startReason: null, hint: null });
      }
      // Tenths, so the Panel draws ten times during the hold and not on every frame.
      const waiting = waitingView(exercise, step.startHeldMs);
      show({ waiting: { ...waiting, held: Math.round(waiting.held * 10) / 10 }, error: null, startReason: step.start?.reason ?? null, hint: hints?.update(step.t, step.start) ?? null });
    },
    onError: (error) => show({ waiting: null, error: error.message, startReason: null, hint: null }),
  });

  const scorer: Scorer = {
    async start(next, on) {
      exercise = next;
      hints = createStartHint(next, options.settings ?? SETTINGS);
      show({ waiting: waitingView(next, 0), error: null, startReason: null, hint: null });
      try {
        await camera.start(next, on);
      } catch (error) {
        show({ waiting: null, error: error instanceof Error ? error.message : "The camera scorer could not start.", startReason: null, hint: null });
        throw error;
      }
    },
    stop() {
      camera.stop();
      show({ waiting: null, error: null, startReason: null, hint: null });
    },
  };

  function Panel() {
    const video = useRef<HTMLVideoElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const current = useSyncExternalStore(
      subscribe,
      () => view,
      () => view,
    );

    useEffect(() => {
      if (video.current) camera.attach(video.current, canvas.current);
      // Leaving the screen turns the camera off at once.
      return () => camera.release();
    }, []);

    return (
      <div data-testid="camera-panel" data-start-reason={current.startReason ?? undefined} style={stage}>
        <video ref={video} playsInline muted style={layer} />
        <canvas ref={canvas} style={layer} />
        {current.waiting ? (
          <div data-testid="camera-next" style={banner}>
            <strong>{current.waiting.title}</strong>
            {current.waiting.equipment ? ` (${current.waiting.equipment})` : ""}
            <div>{current.waiting.instruction}</div>
            <div style={{ ...bar, width: `${current.waiting.held * 100}%` }} />
            {current.hint ? (
              <div data-testid="camera-hint" role="status">
                <strong>{current.hint}</strong>
              </div>
            ) : null}
          </div>
        ) : null}
        {current.error ? (
          <div data-testid="camera-error" role="alert" style={banner}>
            {current.error}
          </div>
        ) : null}
      </div>
    );
  }

  return { kind: "camera", scorer, Panel, frameRate: camera.frameRate, __attachForTests: (element) => camera.attach(element) };
}
