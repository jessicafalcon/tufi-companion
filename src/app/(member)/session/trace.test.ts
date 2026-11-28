// Task 3.8, the screens' part: the member's trace setting reaches the scorer, a trace goes to
// POST /member/session/sets untouched, and with the setting off no trace is in any request.
import { describe, expect, it, vi } from "vitest";
import { MemberSession, SessionStartResponse, Trace, type Exercise, type RepResult, type Scorer } from "@/contract";
import { createStubBackend } from "../../_stub/backend";
import { exerciseById } from "@/scorer/exercises";
import { createPipeline } from "@/scorer/pipeline";
import { SETTINGS } from "@/scorer/settings";
import { testIds } from "@/scorer/testing/fixtures";
import { movement, raise, startHold } from "@/scorer/testing/synthetic";
import { cameraModule, createSessionScorer, traceOptInFrom, type ScorerKind, type ScorerModule } from "./scorers";
import { runningOrNewSession, SessionRunner, type SessionApi } from "./sessionRunner";
import { StandinScorer } from "./standinScorer";
import { isStandinTrace, standinTrace } from "./standinTrace";

type Callbacks = Parameters<Scorer["start"]>[1];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The stub API, called directly, with the text of every request body kept as it would go over the wire. */
function setup() {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  const sent: { path: string; text: string }[] = [];
  const post = (path: string, body?: unknown) => {
    const text = JSON.stringify(body ?? null);
    sent.push({ path, text });
    const result = backend.handle("POST", path.split("/").filter(Boolean), JSON.parse(text));
    if (result.status !== 200) throw Object.assign(new Error(JSON.stringify(result.body)), { status: result.status });
    return result.body;
  };
  const get = (path: string) => backend.handle("GET", path.split("/").filter(Boolean), undefined);
  get("/member/today");
  post("/member/slot/accept");
  const api: SessionApi & Parameters<typeof runningOrNewSession>[0] & Parameters<typeof traceOptInFrom>[0] = {
    startSession: async (scorer) => SessionStartResponse.parse(post("/member/session/start", { scorer })),
    runningSession: async () => MemberSession.parse(get("/member/session").body),
    recordSet: async (set) => void post("/member/session/sets", set),
    finishSession: async (sessionId, reason) => post("/member/session/finish", { sessionId, reason }),
    memberToday: async () => get("/member/today").body as { routine: { traceOptIn: boolean } },
  };
  const sets = () => sent.filter((r) => r.path === "/member/session/sets");
  return { api, post, get, sent, sets };
}

/** The session screen's wiring: the wrapper, the stand-in, the runner. One shrug rep and one good rep, then the set is finished. */
async function runOneSet(optIn: boolean) {
  const s = setup();
  s.post("/member/trace-opt-in", { enabled: optIn });
  const standin = new StandinScorer();
  const make = (): ScorerModule => ({ kind: "standin", scorer: standin, Panel: () => null, traceOptIn: (enabled) => standin.setTraceOptIn(enabled) });
  const scorers = createSessionScorer("standin", make, { query: "off" }, traceOptInFrom(s.api));
  const runner = new SessionRunner(runningOrNewSession(s.api, "standin", scorers.use), s.api, scorers.scorer);
  await runner.mount();
  standin.press("shrug");
  standin.press("good");
  await runner.finishSet();
  return s;
}

describe("the stand-in scorer and the trace setting", () => {
  it("sends no trace until it is told the member opted in, and then only with a flagged rep", async () => {
    const scorer = new StandinScorer();
    const reps: RepResult[] = [];
    const exercise = SessionStartResponse.parse(setup().post("/member/session/start", { scorer: "standin" })).exercises[0];
    await scorer.start(exercise, { status: () => {}, cue: () => {}, rep: (r) => reps.push(r) });
    scorer.press("shrug");
    scorer.setTraceOptIn(true);
    scorer.press("shrug");
    scorer.press("good");
    scorer.setTraceOptIn(false);
    scorer.press("shrug");
    expect(reps.map((r) => "trace" in r)).toEqual([false, true, false, false]);
    expect(isStandinTrace(Trace.parse(reps[1].trace))).toBe(true);
  });
});

describe("the sets request", () => {
  it("with the setting off carries no trace: the word is in no request of the session", async () => {
    const { sets, sent, get } = await runOneSet(false);
    expect(sets()).toHaveLength(1);
    const body = JSON.parse(sets()[0].text) as { reps: Record<string, unknown>[] };
    expect(body.reps.map((r) => r.faults)).toMatchObject([[{ checkpointId: "shrug" }], []]);
    expect(body.reps.some((r) => "trace" in r)).toBe(false);
    // Nothing of a trace anywhere: not the key, not a frame, not a point.
    const session = sent.filter((r) => r.path.startsWith("/member/session/")).map((r) => r.text);
    expect(session.join("\n")).not.toMatch(/trace|frames|points|fps/);
    expect(get("/reviewer/flagged-reps").body).toEqual([]);
  });

  it("with the setting on carries the flagged rep's trace untouched, and none for the good rep", async () => {
    const { sets, get } = await runOneSet(true);
    const body = JSON.parse(sets()[0].text) as { reps: RepResult[] };
    expect(body.reps.map((r) => "trace" in r)).toEqual([true, false]);
    expect(body.reps[0].trace).toEqual(standinTrace());
    const flagged = get("/reviewer/flagged-reps").body as { repId: string; checkpointId: string }[];
    expect(flagged).toMatchObject([{ repId: body.reps[0].repId, checkpointId: "shrug" }]);
    expect(get(`/reviewer/reps/${flagged[0].repId}/trace`).body).toEqual(standinTrace());
  });
});

/** A scorer that sends a trace with every rep, whatever it was told: the wrapper must not rely on the scorer. */
function eagerScorer() {
  let on: Callbacks | null = null;
  const told: boolean[] = [];
  const starts: string[] = [];
  const scorer: Scorer = {
    start: async (exercise: Exercise, callbacks) => {
      starts.push(exercise.id);
      on = callbacks;
    },
    stop: () => {
      on = null;
    },
  };
  const rep = (exercise: Exercise): RepResult => ({
    repId: crypto.randomUUID(),
    exerciseId: exercise.id,
    setIndex: 0,
    repIndex: 0,
    durationMs: 1000,
    measurements: {},
    faults: [{ checkpointId: "shrug", value: 1, threshold: 0, offBy: 1 }],
    metForm: false,
    exerciseVersion: exercise.version,
    trace: standinTrace(),
  });
  const make = (kind: ScorerKind): ScorerModule => ({ kind, scorer, Panel: () => null, traceOptIn: (enabled) => told.push(enabled) });
  return { make, told, starts, emit: (exercise: Exercise) => on?.rep(rep(exercise)) };
}

describe("the session screen's scorer wrapper", () => {
  const exercise = SessionStartResponse.parse(setup().post("/member/session/start", { scorer: "camera" })).exercises[0];
  const collect = () => {
    const reps: RepResult[] = [];
    return { reps, on: { status: () => {}, cue: () => {}, rep: (r: RepResult) => void reps.push(r) } };
  };

  it("tells the scorer the member's setting before every start", async () => {
    const eager = eagerScorer();
    let optIn = true;
    const scorers = createSessionScorer("camera", eager.make, { query: "off" }, async () => optIn);
    await scorers.scorer.start(exercise, collect().on);
    optIn = false;
    await scorers.scorer.start(exercise, collect().on);
    expect(eager.told).toEqual([true, false]);
  });

  it("takes the trace off a rep when the setting is off, even if the scorer sent one", async () => {
    const eager = eagerScorer();
    const off = collect();
    const scorers = createSessionScorer("camera", eager.make, { query: "off" }, () => false);
    await scorers.scorer.start(exercise, off.on);
    eager.emit(exercise);
    expect(off.reps).toHaveLength(1);
    expect("trace" in off.reps[0]).toBe(false);
    expect(JSON.stringify(off.reps[0])).not.toMatch(/trace|frames|points/);

    const on = collect();
    const kept = createSessionScorer("camera", eager.make, { query: "off" }, () => true);
    await kept.scorer.start(exercise, on.on);
    eager.emit(exercise);
    expect(on.reps[0].trace).toEqual(standinTrace());
  });

  it("is off when no setting is given, and when reading it fails", async () => {
    const eager = eagerScorer();
    await createSessionScorer("camera", eager.make, { query: "off" }).scorer.start(exercise, collect().on);
    const failing = createSessionScorer("camera", eager.make, { query: "off" }, () => Promise.reject(new Error("no")));
    await failing.scorer.start(exercise, collect().on);
    expect(eager.told).toEqual([false, false]);

    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await traceOptInFrom({ memberToday: () => Promise.reject(new Error("offline")) })()).toBe(false);
    expect(await traceOptInFrom({ memberToday: async () => ({ routine: { traceOptIn: true } }) })()).toBe(true);
    quiet.mockRestore();
  });

  it("does not start a scorer that was stopped while the setting was read", async () => {
    const eager = eagerScorer();
    let answer: (value: boolean) => void = () => {};
    const scorers = createSessionScorer("camera", eager.make, { query: "off" }, () => new Promise<boolean>((resolve) => (answer = resolve)));
    const starting = scorers.scorer.start(exercise, collect().on);
    scorers.scorer.stop();
    answer(true);
    await starting;
    await settle();
    expect(eager.starts).toEqual([]);
    expect(eager.told).toEqual([]);
  });
});

describe("the camera scorer and the trace setting (D-323)", () => {
  type CreateCamera = NonNullable<Parameters<typeof cameraModule>[0]>;
  /** The camera module as the session screen creates it, with what it was created with kept. */
  function created() {
    const options: Parameters<CreateCamera>[0][] = [];
    const scorer: Scorer = { start: async () => {}, stop: () => {} };
    const createCamera: CreateCamera = (given) => {
      options.push(given);
      return { kind: "camera", scorer, Panel: () => null, frameRate: () => null, __attachForTests: () => {} };
    };
    const camera = cameraModule(createCamera);
    const optIn = options[0]?.traceOptIn;
    if (typeof optIn !== "function") throw new Error("the camera scorer was created without a trace setting to ask");
    return { camera, optIn, options };
  }
  /** The scorer's own pipeline with that setting, on its made-up frames of a clean raise and a raise with a shrug. */
  const repsWith = (optIn: () => boolean) => {
    const pipeline = createPipeline(exerciseById("shoulder-band-lateral-raise"), SETTINGS, { newId: testIds(), traceOptIn: optIn });
    return movement([startHold(), ...raise(), ...raise({ shrug: 0.6 })], { fps: 30 }).flatMap((frame) => pipeline.step(frame).rep ?? []);
  };

  it("is created with a setting the scorer can ask, and nothing else", () => {
    const { options } = created();
    expect(options).toHaveLength(1);
    expect(Object.keys(options[0] ?? {})).toEqual(["traceOptIn"]);
  });

  it("answers no until it is told the member opted in, and what it was last told after that", () => {
    const { camera, optIn } = created();
    expect(optIn()).toBe(false);
    camera.traceOptIn?.(true);
    expect(optIn()).toBe(true);
    camera.traceOptIn?.(false);
    expect(optIn()).toBe(false);
    camera.traceOptIn?.("yes" as unknown as boolean);
    expect(optIn()).toBe(false);
  });

  it("with the setting off the scorer makes no trace, and the wrapper would take one off anyway", async () => {
    const { camera, optIn } = created();
    const off = repsWith(optIn);
    expect(off.map((r) => r.metForm)).toEqual([true, false]);
    expect(off.some((r) => "trace" in r)).toBe(false);

    camera.traceOptIn?.(true);
    const on = repsWith(optIn);
    expect(on.map((r) => "trace" in r)).toEqual([false, true]);
    expect(on[1].trace?.frames[0].points).toHaveLength(11);

    // The second guard: the same flagged rep, with its trace, through the wrapper with the setting off.
    let emit: (rep: RepResult) => void = () => {};
    const scorer: Scorer = { start: async (_exercise, callbacks) => void (emit = callbacks.rep), stop: () => {} };
    const got: RepResult[] = [];
    const wrapper = createSessionScorer("camera", () => ({ kind: "camera", scorer, Panel: () => null }), { query: "off" }, () => false);
    await wrapper.scorer.start(exerciseById("shoulder-band-lateral-raise"), { status: () => {}, cue: () => {}, rep: (r) => void got.push(r) });
    emit(on[1]);
    expect(got).toHaveLength(1);
    expect("trace" in got[0]).toBe(false);
    expect(JSON.stringify(got[0])).not.toMatch(/trace|frames|points/);
  });

  it("the session screen's wrapper tells the camera module before each start, so the scorer's question follows the member's day", async () => {
    const { camera, optIn } = created();
    let day = true;
    const wrapper = createSessionScorer("camera", () => camera, { query: "off" }, async () => day);
    const callbacks = { status: () => {}, cue: () => {}, rep: () => {} };
    await wrapper.scorer.start(exerciseById("shoulder-band-lateral-raise"), callbacks);
    expect(optIn()).toBe(true);
    day = false;
    await wrapper.scorer.start(exerciseById("shoulder-band-lateral-raise"), callbacks);
    expect(optIn()).toBe(false);
  });
});
