// Runs one session: gets it from its source, takes reps from the scorer, sends each set, and finishes.
// It holds no rule: it counts, for the counter on screen, the reps of the set that met the form in the
// browser's judgement, and ends the set when they reach its target (D-051, D-218). The server decides the rest.
// A request that fails is tried again; when every try fails the reps stay here and the step can be repeated (D-205).
import type { Exercise, MemberSession, RepResult, Scorer, ScorerStatus, SessionSetBody } from "@/contract";
import type { ScorerKind } from "./scorers";

/**
 * Where a session comes from. Two sources: a new session (`newSession`), and the session that is
 * running if there is one, otherwise a new one (`runningOrNewSession`, D-048). A running session
 * comes with `resumeAt`, the first set not yet recorded. When every set is recorded, `resumeAt`
 * points past the last exercise and the runner finishes the session.
 */
export type SessionSource = () => Promise<{
  sessionId: string;
  exercises: Exercise[];
  resumeAt?: { exerciseIndex: number; setIndex: number };
}>;

export type SessionApi = {
  recordSet(set: SessionSetBody): Promise<void>;
  finishSession(sessionId: string, reason: "completed" | "ended_early"): Promise<unknown>;
};

type StartApi = { startSession(scorer: ScorerKind, via?: "tufi"): Promise<{ sessionId: string; exercises: Exercise[] }> };

/** A new session: POST /member/session/start. */
export function newSession(api: StartApi, kind: ScorerKind, via?: "tufi"): SessionSource {
  return () => api.startSession(kind, via);
}

/** The first set of a running session that is not recorded yet, in the order of the routine. Past the last exercise when all are. */
export function firstSetNotRecorded(session: NonNullable<MemberSession>): { exerciseIndex: number; setIndex: number } {
  const recorded = new Set(session.recordedSets.map((r) => `${r.exerciseId}/${r.setIndex}`));
  for (const [exerciseIndex, exercise] of session.exercises.entries())
    for (let setIndex = 0; setIndex < exercise.target.sets; setIndex++) if (!recorded.has(`${exercise.id}/${setIndex}`)) return { exerciseIndex, setIndex };
  return { exerciseIndex: session.exercises.length, setIndex: 0 };
}

/**
 * The source the session screen uses (D-048): the session that is running, read from
 * GET /member/session, or a new one. `onScorer` is told the scorer a running session was started
 * with, before the runner starts it.
 *
 * When the read fails or answers null, a new session is started. If that start is refused with 409,
 * a session is running after all: it is read once more, and if it still cannot be had the 409 goes
 * to the runner, which shows the fixed "already running" line.
 */
export function runningOrNewSession(api: StartApi & { runningSession(): Promise<MemberSession> }, kind: ScorerKind, onScorer: (kind: ScorerKind) => void, via?: "tufi"): SessionSource {
  const read = async (): Promise<MemberSession> => {
    try {
      return await api.runningSession();
    } catch (e) {
      console.error("[tufi] reading the running session failed", e);
      return null;
    }
  };
  const resume = (running: NonNullable<MemberSession>) => {
    onScorer(running.scorer);
    return { sessionId: running.sessionId, exercises: running.exercises, resumeAt: firstSetNotRecorded(running) };
  };
  return async () => {
    const running = await read();
    if (running) return resume(running);
    try {
      return await api.startSession(kind, via);
    } catch (e) {
      if (statusOf(e) !== 409) throw e;
      const after = await read();
      if (!after) throw e;
      return resume(after);
    }
  };
}

export type SessionState = {
  /**
   * `stalled`: a step failed after every retry, or the scorer could not start or said it failed; the step can be repeated.
   * `refused`: the session could not be started.
   */
  phase: "starting" | "active" | "saving" | "finished" | "stalled" | "refused";
  exercises: Exercise[];
  exerciseIndex: number;
  setIndex: number;
  /** Reps received from the scorer in the current set, good or not. All of them are sent with the set. */
  repsInSet: number;
  /** Reps of the current set whose `metForm` is true: what the counter shows, and what ends the set (D-051). */
  metFormInSet: number;
  /**
   * The reps of the current set in order, for the screen's list (D-233): whether each met the form, and
   * its first fault as the browser judged it. Nothing is decided from it.
   */
  repsOfSet: SetRep[];
  status: ScorerStatus | null;
  cue: { checkpointId: string; text: string } | null;
};

export type SetRep = { metForm: boolean; fault: { checkpointId: string; offBy: number } | null };

const initial: SessionState = { phase: "starting", exercises: [], exerciseIndex: 0, setIndex: 0, repsInSet: 0, metFormInSet: 0, repsOfSet: [], status: null, cue: null };

const setRepOf = (rep: RepResult): SetRep => ({ metForm: rep.metForm, fault: rep.faults[0] ? { checkpointId: rep.faults[0].checkpointId, offBy: rep.faults[0].offBy } : null });

/** Waits between the tries of one request, in ms. Four tries in all. */
export const RETRY_WAITS_MS = [300, 600, 1200];

const statusOf = (e: unknown): number | null => (typeof e === "object" && e !== null && "status" in e && typeof e.status === "number" ? e.status : null);

export class SessionRunner {
  private state = initial;
  private listeners = new Set<() => void>();
  private sessionId: string | null = null;
  private reps: RepResult[] = [];
  private setSent = false;
  private begun = false;
  private mounted = false;
  private stalledStep: (() => Promise<void>) | null = null;

  constructor(
    private readonly source: SessionSource,
    private readonly api: SessionApi,
    private readonly scorer: Scorer,
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    /** The set's frame rate, from the camera scorer. The stand-in has none. */
    private readonly frameRate: () => number | null = () => null,
  ) {}

  getState = (): SessionState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Tries a request up to four times. A refusal (4xx) is not tried again. */
  private async withRetry<T>(what: string, request: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await request();
      } catch (e) {
        const status = statusOf(e);
        const refused = status !== null && status >= 400 && status < 500;
        console.error(`[tufi] ${what} failed (try ${attempt + 1})`, e);
        if (refused || attempt >= RETRY_WAITS_MS.length) throw e;
        await this.wait(RETRY_WAITS_MS[attempt]);
      }
    }
  }

  /** Runs one step. If it fails after its retries, the screen stalls and the step can be repeated. */
  private async run(step: () => Promise<void>): Promise<void> {
    this.stalledStep = null;
    try {
      await step();
    } catch {
      this.scorer.stop();
      this.stalledStep = step;
      this.set({ phase: "stalled" });
    }
  }

  /** "Try again" after a stall. */
  async retry(): Promise<void> {
    const step = this.stalledStep;
    if (this.state.phase !== "stalled" || !step) return;
    this.set({ phase: this.sessionId ? "saving" : "starting" });
    await this.run(step);
  }

  /** The screen is shown. Gets the session the first time, and only then. */
  async mount(): Promise<void> {
    this.mounted = true;
    if (this.begun) {
      if (this.state.phase === "active") await this.startScorer();
      return;
    }
    this.begun = true;
    await this.run(() => this.begin());
  }

  private async begin(): Promise<void> {
    // The session is asked for once. A repeat of this step after a stall keeps the one it has.
    if (!this.sessionId) {
      let session: Awaited<ReturnType<SessionSource>>;
      try {
        session = await this.withRetry("starting the session", this.source);
      } catch (e) {
        if (statusOf(e) !== 409) throw e;
        this.set({ phase: "refused" });
        return;
      }
      this.sessionId = session.sessionId;
      const at = session.resumeAt ?? { exerciseIndex: 0, setIndex: 0 };
      const allRecorded = at.exerciseIndex >= session.exercises.length;
      this.set({ phase: allRecorded ? "saving" : "active", exercises: session.exercises, ...at });
    }
    // A running session whose sets are all recorded: only the finish is left.
    if (this.state.exerciseIndex >= this.state.exercises.length) return this.finishSession("completed");
    await this.startScorer();
  }

  /** The screen is left. The scorer stops; the session itself is not finished. */
  unmount(): void {
    this.mounted = false;
    this.scorer.stop();
  }

  private get exercise(): Exercise | undefined {
    return this.state.exercises[this.state.exerciseIndex];
  }

  /**
   * Starts the scorer on the current exercise, if the screen is shown. A start that rejects, and
   * the status `failed`, both stall the screen with only this start to repeat: the session, the
   * set and its reps stay as they are.
   */
  private async startScorer(): Promise<void> {
    const exercise = this.exercise;
    if (!exercise || !this.mounted) return;
    try {
      await this.scorer.start(exercise, {
        status: (status) => this.onStatus(status),
        cue: (cue) => this.set({ cue }),
        rep: (rep) => this.onRep(rep),
      });
    } catch (e) {
      console.error("[tufi] the scorer could not start", e);
      this.scorerStalled();
    }
  }

  private onStatus(status: ScorerStatus) {
    this.set({ status });
    if (status === "failed") this.scorerStalled();
  }

  private scorerStalled() {
    if (this.state.phase !== "active") return;
    this.scorer.stop();
    this.stalledStep = async () => {
      this.set({ phase: "active", status: null });
      await this.startScorer();
    };
    this.set({ phase: "stalled" });
  }

  private onRep(rep: RepResult) {
    const exercise = this.exercise;
    if (this.state.phase !== "active" || !exercise) return;
    // The session screen numbers the reps (D-203).
    // Every rep is kept and sent; only one that met the form moves the counter and can end the set (D-051).
    this.reps.push({ ...rep, exerciseId: exercise.id, setIndex: this.state.setIndex, repIndex: this.reps.length });
    const metFormInSet = this.reps.filter((r) => r.metForm === true).length;
    this.set({ repsInSet: this.reps.length, metFormInSet, repsOfSet: this.reps.map(setRepOf) });
    if (metFormInSet >= exercise.target.reps) void this.finishSet();
  }

  /** Sends the current set once. Sending it again after a lost answer is safe: the server ignores a rep id it already has. */
  private async sendSet(): Promise<void> {
    const exercise = this.exercise;
    if (!exercise || !this.sessionId || this.setSent) return;
    const body: SessionSetBody = { sessionId: this.sessionId, exerciseId: exercise.id, setIndex: this.state.setIndex, frameRate: this.frameRate(), reps: this.reps };
    await this.withRetry("sending a set", () => this.api.recordSet(body));
    this.setSent = true;
  }

  private async finishSession(reason: "completed" | "ended_early"): Promise<void> {
    const sessionId = this.sessionId;
    if (!sessionId) return;
    try {
      await this.withRetry("finishing the session", () => this.api.finishSession(sessionId, reason));
    } catch (e) {
      // 409: an earlier try reached the server and its answer was lost. The session is finished.
      if (statusOf(e) !== 409) throw e;
    }
    this.set({ phase: "finished", repsInSet: 0, metFormInSet: 0, repsOfSet: [], cue: null });
  }

  /** Ends the current set: sends it, then moves to the next set, the next exercise, or the end. */
  async finishSet(): Promise<void> {
    if (this.state.phase !== "active" || !this.exercise || !this.sessionId) return;
    this.set({ phase: "saving" });
    this.scorer.stop();
    await this.run(async () => {
      const exercise = this.exercise;
      if (!exercise) return;
      await this.sendSet();
      const moreSets = this.state.setIndex + 1 < exercise.target.sets;
      const next = moreSets
        ? { exerciseIndex: this.state.exerciseIndex, setIndex: this.state.setIndex + 1 }
        : { exerciseIndex: this.state.exerciseIndex + 1, setIndex: 0 };
      if (next.exerciseIndex >= this.state.exercises.length) return this.finishSession("completed");
      this.reps = [];
      this.setSent = false;
      this.set({ ...next, phase: "active", repsInSet: 0, metFormInSet: 0, repsOfSet: [], cue: null, status: null });
      await this.startScorer();
    });
  }

  /** Leaves before the end: what was done is sent and scored. */
  async endEarly(): Promise<void> {
    if (this.state.phase !== "active" || !this.sessionId) return;
    this.set({ phase: "saving" });
    this.scorer.stop();
    await this.run(async () => {
      if (this.reps.length > 0) await this.sendSet();
      await this.finishSession("ended_early");
    });
  }
}
