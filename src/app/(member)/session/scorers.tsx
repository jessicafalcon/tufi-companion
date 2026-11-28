// The one place where the session screen's scorer is chosen (D-203).
// The camera scorer comes from src/scorer/ (D-309); the stand-in is the buttons below.
import type { ReactNode } from "react";
import type { RepResult, Scorer } from "@/contract";
import { Button, StageControls } from "@/components";
import { createCameraScorerModule } from "@/scorer";
import { createCueVoice, voiceWanted, type CueVoice } from "./cueVoice";
import { StandinScorer } from "./standinScorer";

export type ScorerKind = "camera" | "standin";

/** A scorer and the piece of screen it needs: buttons for the stand-in, the camera view for the camera. */
export type ScorerModule = {
  kind: ScorerKind;
  scorer: Scorer;
  Panel: () => ReactNode;
  /** Frames per second of the exercise that just ran. The stand-in has none. */
  frameRate?: () => number | null;
  /**
   * The member's trace setting (task 3.8), told before every start. True: a flagged rep may carry
   * its joint positions. False, or never told: no rep carries a trace.
   */
  traceOptIn?: (enabled: boolean) => void;
};

/** The scorers that exist today. */
export const availableScorers: Record<ScorerKind, boolean> = { standin: true, camera: true };

/** The query parameter wins, then SCORER_DEFAULT, then the camera. */
export function pickScorerKind(query: string | string[] | undefined, env: string | undefined): ScorerKind {
  const isKind = (v: unknown): v is ScorerKind => v === "camera" || v === "standin";
  const fromQuery = Array.isArray(query) ? query[0] : query;
  if (isKind(fromQuery)) return fromQuery;
  if (isKind(env)) return env;
  return "camera";
}

function standinModule(): ScorerModule {
  const scorer = new StandinScorer();
  const Panel = () => (
    <StageControls title="Stand-in scorer" note="buttons, no camera" testId="standin-panel">
      <Button onClick={() => scorer.press("good")} testId="standin-good-rep">
        Good rep
      </Button>
      <Button variant="secondary" onClick={() => scorer.press("shrug")} testId="standin-shrug-rep">
        Rep with a shrug
      </Button>
    </StageControls>
  );
  return { kind: "standin", scorer, Panel, traceOptIn: (enabled) => scorer.setTraceOptIn(enabled) };
}

/**
 * The camera scorer with the member's trace setting (task 3.8, D-323). The scorer asks `traceOptIn`
 * at each rep's beginning and end; it answers what the session screen last told this module, and
 * false until it was told. `createCamera` is replaced in tests only.
 */
export function cameraModule(createCamera: typeof createCameraScorerModule = createCameraScorerModule): ScorerModule {
  let kept = false;
  // TRACE-OPT-IN: the one place where the member's setting is handed to the camera scorer.
  const camera = createCamera({ traceOptIn: () => kept });
  return {
    kind: camera.kind,
    scorer: camera.scorer,
    Panel: camera.Panel,
    frameRate: camera.frameRate,
    traceOptIn: (enabled) => {
      kept = enabled === true;
    },
  };
}

/** A rep with no joint positions in it. */
function withoutTrace(rep: RepResult): RepResult {
  if (!("trace" in rep)) return rep;
  const kept = { ...rep };
  delete kept.trace;
  return kept;
}

/**
 * Reads the member's trace setting from GET /member/today. A read that fails counts as off:
 * joint positions are never sent on a guess.
 */
export function traceOptInFrom(api: { memberToday(): Promise<{ routine: { traceOptIn: boolean } }> }): () => Promise<boolean> {
  return async () => {
    try {
      return (await api.memberToday()).routine.traceOptIn === true;
    } catch (e) {
      console.error("[tufi] reading the trace setting failed: no trace is kept", e);
      return false;
    }
  };
}

/** The scorer asked for. */
export function createScorerModule(requested: ScorerKind): ScorerModule {
  return requested === "camera" ? cameraModule() : standinModule();
}

/**
 * The scorer of one visit to the session screen. It starts as the one asked for, and changes when
 * a running session turns out to have been started with the other (D-048). The runner holds
 * `scorer` and `frameRate`, which always go to the scorer in use; the screen draws `module().Panel`.
 *
 * Skeleton traces (task 3.8): `traceOptIn` is asked before every start and the answer is told to the
 * scorer in use. Whatever the scorer then does, a rep leaves here with a trace only when the answer
 * was yes: with the setting off, the trace is taken off the rep before the runner sees it.
 */
export function createSessionScorer(
  requested: ScorerKind,
  create: (kind: ScorerKind) => ScorerModule = createScorerModule,
  /** The voice that says the cue (D-212): `?voice=on` or `?voice=off`, and the voice itself. */
  voice: { query?: string | string[]; speaker?: CueVoice } = {},
  /** The member's trace setting, read when a session's exercise starts. Off when not given. */
  traceOptIn: () => boolean | Promise<boolean> = () => false,
) {
  let current = create(requested);
  let keepsTrace = false;
  let starts = 0;
  const listeners = new Set<() => void>();
  const speaker = voice.speaker ?? createCueVoice();
  // Asked at every cue: a resumed session can change the scorer in use (D-048).
  const speaks = () => voiceWanted(voice.query, current.kind);
  /**
   * Tells the voice, when it is switched on. Switched off, the browser's speech is never touched.
   * The voice never stops a cue, a rep or the scorer: whatever it throws is dropped.
   */
  const tell = (what: (speaker: CueVoice) => void) => {
    try {
      if (speaks()) what(speaker);
    } catch {
      // Silence is the fallback.
    }
  };
  const scorer: Scorer = {
    start: async (exercise, on) => {
      const mine = ++starts;
      tell((v) => v.started());
      keepsTrace = false;
      try {
        keepsTrace = (await traceOptIn()) === true;
      } catch {
        // Off is the fallback.
      }
      // Stopped, or started again, while the setting was read.
      if (mine !== starts) return;
      current.traceOptIn?.(keepsTrace);
      return current.scorer.start(exercise, {
        status: on.status,
        rep: (rep) => {
          tell((v) => v.repEnded());
          on.rep(keepsTrace ? rep : withoutTrace(rep));
        },
        cue: (cue) => {
          on.cue(cue);
          tell((v) => v.cue(cue));
        },
      });
    },
    stop: () => {
      starts += 1;
      tell((v) => v.stopped());
      current.scorer.stop();
    },
  };
  return {
    scorer,
    frameRate: () => current.frameRate?.() ?? null,
    module: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    use(kind: ScorerKind) {
      if (kind === current.kind) return;
      current.scorer.stop();
      current = create(kind);
      for (const listener of listeners) listener();
    },
  };
}
