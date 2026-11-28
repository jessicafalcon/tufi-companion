// Task 2.4: button presses log reps and finish a set, through the contract's Scorer interface.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberSession, RepResult, Scorecard, SessionStartResponse, type Exercise, type Scorer, type ScorerStatus } from "@/contract";
import { Button } from "@/components";
import { createStubBackend } from "../../_stub/backend";
import { SESSION_ALREADY_RUNNING_TEXT } from "../../_lib/texts";
import { createSessionScorer, pickScorerKind, type ScorerKind, type ScorerModule } from "./scorers";
import { firstSetNotRecorded, newSession, runningOrNewSession, SessionRunner, type SessionApi, type SessionState } from "./sessionRunner";
import { SessionProgress, SessionSubtitle, SessionView } from "./SessionView";
import { exerciseById } from "@/scorer/exercises";
import { faultyCheckpoint, StandinScorer } from "./standinScorer";

/** The stub API, called directly, with every request kept. */
function setup() {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  const requests: { path: string; body: unknown }[] = [];
  const post = (path: string, body?: unknown) => {
    requests.push({ path, body });
    const result = backend.handle("POST", path.split("/").filter(Boolean), body);
    if (result.status !== 200) throw Object.assign(new Error(JSON.stringify(result.body)), { status: result.status });
    return result.body;
  };
  backend.handle("GET", ["member", "today"], undefined);
  post("/member/slot/accept");
  post("/member/circle/invite");
  post("/circle/stub-circle-1/accept");
  requests.length = 0;
  const get = (path: string) => {
    requests.push({ path: `GET ${path}`, body: undefined });
    return backend.handle("GET", path.split("/").filter(Boolean), undefined).body;
  };
  const api: SessionApi & Parameters<typeof runningOrNewSession>[0] = {
    startSession: async (scorer) => SessionStartResponse.parse(post("/member/session/start", { scorer })),
    runningSession: async () => MemberSession.parse(get("/member/session")),
    recordSet: async (set) => void post("/member/session/sets", set),
    finishSession: async (sessionId, reason) => post("/member/session/finish", { sessionId, reason }),
  };
  const scorecard = () => Scorecard.parse(backend.handle("GET", ["member", "scorecard"], undefined).body);
  return { api, requests, scorecard };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const noWait = async () => {};

describe("stand-in scorer", () => {
  it("is a Scorer: it reports counting, then one rep per press, in the contract's shape", async () => {
    const { api } = setup();
    const { exercises } = await api.startSession("standin");
    const scorer: Scorer & { press(kind: "good" | "shrug"): void } = new StandinScorer();
    const seen: { status: string[]; reps: RepResult[]; cues: unknown[] } = { status: [], reps: [], cues: [] };
    await scorer.start(exercises[0], { status: (s) => seen.status.push(s), rep: (r) => seen.reps.push(RepResult.parse(r)), cue: (c) => seen.cues.push(c) });

    scorer.press("good");
    scorer.press("shrug");
    expect(seen.status).toEqual(["counting"]);
    expect(seen.reps.map((r) => r.metForm)).toEqual([true, false]);
    expect(seen.reps[1].faults.map((f) => f.checkpointId)).toEqual(["shrug"]);
    // The cue is the exercise file's own text for that checkpoint, and a good rep clears it.
    const shrugCue = exercises[0].checkpoints.find((c) => c.id === "shrug")!.cue.text;
    expect(seen.cues).toEqual([null, null, { checkpointId: "shrug", text: shrugCue }]);

    scorer.stop();
    scorer.press("good");
    expect(seen.reps).toHaveLength(2);
  });

  it("a rep with a shrug never met the form, also on an exercise with no shrug checkpoint (D-218)", async () => {
    // The real exercise files: the side tilt has no `shrug`, so its first checkpoint by priority is broken.
    const sideTilt = exerciseById("neck-side-tilt");
    expect(faultyCheckpoint(sideTilt)?.id).toBe("shoulder-lift-opposite-side");
    expect(faultyCheckpoint(exerciseById("shoulder-band-lateral-raise"))?.id).toBe("shrug");
    expect(faultyCheckpoint(exerciseById("shoulder-band-pull-apart"))?.id).toBe("shrug");
    expect(faultyCheckpoint({ ...sideTilt, checkpoints: [] })).toBeNull();

    for (const exercise of [sideTilt, { ...sideTilt, checkpoints: [] }]) {
      const scorer = new StandinScorer();
      const reps: RepResult[] = [];
      const cues: unknown[] = [];
      await scorer.start(exercise, { status: () => {}, rep: (r) => reps.push(RepResult.parse(r)), cue: (c) => cues.push(c) });
      scorer.press("shrug");
      scorer.press("good");
      expect(reps.map((r) => r.metForm)).toEqual([false, true]);
      if (exercise.checkpoints.length > 0) {
        expect(reps[0].faults.map((f) => f.checkpointId)).toEqual(["shoulder-lift-opposite-side"]);
        expect(cues[1]).toEqual({ checkpointId: "shoulder-lift-opposite-side", text: "Keep your shoulders low: only your head moves." });
      }
    }
  });
});

describe("session runner with the stand-in", () => {
  it("counts the reps that met the form, finishes a set when they reach the target or on a tap, and finishes the session", async () => {
    const { api, requests, scorecard } = setup();
    const scorer = new StandinScorer();
    const runner = new SessionRunner(newSession(api, "standin"), api, scorer, noWait);
    await runner.mount();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 0, repsInSet: 0, metFormInSet: 0, status: "counting" });

    // Exercise 1: four good reps, one with a shrug, then two good. The shrug does not move the counter
    // and shows its cue; the sixth good rep, the seventh rep in all, reaches the target and ends the set (D-051).
    for (let i = 0; i < 4; i++) scorer.press("good");
    scorer.press("shrug");
    expect(runner.getState()).toMatchObject({ repsInSet: 5, metFormInSet: 4, cue: { checkpointId: "shrug" } });
    scorer.press("good");
    await settle();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 0, repsInSet: 6, metFormInSet: 5 });
    scorer.press("good");
    await settle();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1, repsInSet: 0, metFormInSet: 0, cue: null });

    // Exercise 2: three reps, then "finish set".
    for (let i = 0; i < 3; i++) scorer.press("good");
    expect(runner.getState()).toMatchObject({ repsInSet: 3, metFormInSet: 3 });
    await runner.finishSet();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 2, repsInSet: 0 });

    // Exercise 3: six good reps end the set and the session.
    for (let i = 0; i < 6; i++) scorer.press("good");
    await settle();
    expect(runner.getState().phase).toBe("finished");

    expect(requests.map((r) => r.path)).toEqual([
      "/member/session/start",
      "/member/session/sets",
      "/member/session/sets",
      "/member/session/sets",
      "/member/session/finish",
    ]);
    const sets = requests.filter((r) => r.path === "/member/session/sets").map((r) => r.body as { exerciseId: string; setIndex: number; reps: RepResult[] });
    expect(sets.map((s) => [s.exerciseId, s.setIndex, s.reps.length])).toEqual([
      ["lateral-raise-band", 0, 7],
      ["band-pull-apart", 0, 3],
      ["side-tilt", 0, 6],
    ]);
    // Every rep is sent and numbered, the one with a shrug included.
    expect(sets[0].reps.map((r) => r.repIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(sets[0].reps.map((r) => r.metForm)).toEqual([true, true, true, true, false, true, true]);
    expect(requests.at(-1)?.body).toMatchObject({ reason: "completed" });

    // What the server made of it. The screen computed none of these.
    expect(scorecard().today?.totals).toEqual([
      { exerciseId: "lateral-raise-band", detected: 7, metForm: 6, target: 6 },
      { exerciseId: "band-pull-apart", detected: 3, metForm: 3, target: 6 },
      { exerciseId: "side-tilt", detected: 6, metForm: 6, target: 6 },
    ]);
  });

  it("reps that did not meet the form never end the set; Finish set sends them all (D-051)", async () => {
    const { api, requests, scorecard } = setup();
    const scorer = new StandinScorer();
    const runner = new SessionRunner(newSession(api, "standin"), api, scorer, noWait);
    await runner.mount();
    for (let i = 0; i < 8; i++) scorer.press("shrug");
    scorer.press("good");
    await settle();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 0, repsInSet: 9, metFormInSet: 1 });
    expect(requests.map((r) => r.path)).toEqual(["/member/session/start"]);
    const html = renderToStaticMarkup(
      <SessionView state={runner.getState()} cheer={null} scorerNote={null} panel={null} onFinishSet={() => {}} onEndSession={() => {}} onRetry={() => {}} onBack={() => {}} />,
    );
    expect(html).toMatch(/data-testid="rep-counter"[^>]*>1</);
    await runner.finishSet();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1 });
    const sent = requests.find((r) => r.path === "/member/session/sets")?.body as { reps: RepResult[] };
    expect(sent.reps.map((r) => r.repIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    await runner.endEarly();
    expect(scorecard().today?.totals[0]).toMatchObject({ detected: 9, metForm: 1 });
  });

  it("ending early sends the unfinished set and finishes with ended_early", async () => {
    const { api, requests, scorecard } = setup();
    const scorer = new StandinScorer();
    const runner = new SessionRunner(newSession(api, "standin"), api, scorer, noWait);
    await runner.mount();
    scorer.press("good");
    scorer.press("good");
    await runner.endEarly();
    expect(requests.map((r) => r.path)).toEqual(["/member/session/start", "/member/session/sets", "/member/session/finish"]);
    expect(requests.at(-1)?.body).toMatchObject({ reason: "ended_early" });
    expect(scorecard().today?.totals[0]).toMatchObject({ detected: 2, metForm: 2 });
  });

  it("starts the session once, even when the screen is mounted twice", async () => {
    const { api, requests } = setup();
    const runner = new SessionRunner(newSession(api, "standin"), api, new StandinScorer(), noWait);
    const first = runner.mount();
    runner.unmount();
    await Promise.all([first, runner.mount()]);
    expect(requests.filter((r) => r.path === "/member/session/start")).toHaveLength(1);
    expect(runner.getState().phase).toBe("active");
  });

  it("says so when the session cannot start", async () => {
    const { api } = setup();
    await api.startSession("standin");
    const runner = new SessionRunner(newSession(api, "standin"), api, new StandinScorer(), noWait);
    await runner.mount();
    expect(runner.getState().phase).toBe("refused");
  });
});

describe("session runner when requests fail (D-205)", () => {
  class Dropped extends Error {}
  /** Makes the next `n` calls of one request fail, as a dropped connection or as a refusal. */
  function flaky<A extends unknown[], R>(fn: (...args: A) => Promise<R>, failures: { left: number; status?: number }) {
    let calls = 0;
    const wrapped = async (...args: A): Promise<R> => {
      calls += 1;
      if (failures.left > 0) {
        failures.left -= 1;
        throw failures.status ? Object.assign(new Error("refused"), { status: failures.status }) : new Dropped("connection dropped");
      }
      return fn(...args);
    };
    return { wrapped, calls: () => calls };
  }

  it("sends a set again after a failure, and the reps count once", async () => {
    const { api, scorecard } = setup();
    const sets = flaky(api.recordSet, { left: 2 });
    const scorer = new StandinScorer();
    const runner = new SessionRunner(newSession(api, "standin"), { ...api, recordSet: sets.wrapped }, scorer, noWait);
    await runner.mount();
    for (let i = 0; i < 6; i++) scorer.press("good");
    await settle();
    expect(sets.calls()).toBe(3);
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1 });
    await runner.endEarly();
    expect(scorecard().today?.totals[0]).toMatchObject({ detected: 6 });
  });

  it("stalls after four failed tries, keeps the reps, and carries on when asked to try again", async () => {
    const { api, scorecard } = setup();
    const failures = { left: 4 };
    const sets = flaky(api.recordSet, failures);
    const waits: number[] = [];
    const scorer = new StandinScorer();
    const runner = new SessionRunner(newSession(api, "standin"), { ...api, recordSet: sets.wrapped }, scorer, async (ms) => void waits.push(ms));
    await runner.mount();
    for (let i = 0; i < 6; i++) scorer.press("good");
    await settle();
    expect(sets.calls()).toBe(4);
    expect(waits).toEqual([300, 600, 1200]);
    expect(runner.getState()).toMatchObject({ phase: "stalled", exerciseIndex: 0, repsInSet: 6 });

    await runner.retry();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1, repsInSet: 0 });
    await runner.endEarly();
    expect(scorecard().today?.totals[0]).toMatchObject({ detected: 6, metForm: 6 });
  });

  it("takes a finish refused with 409 as already finished", async () => {
    const { api } = setup();
    const scorer = new StandinScorer();
    const runner = new SessionRunner(
      newSession(api, "standin"),
      {
        ...api,
        // The first try reaches the server and its answer is lost; the second try is refused.
        finishSession: async (id, reason) => {
          await api.finishSession(id, reason).catch((e: Error) => {
            throw Object.assign(e, { status: 409 });
          });
          throw new Dropped("answer lost");
        },
      },
      scorer,
      noWait,
    );
    await runner.mount();
    scorer.press("good");
    await runner.endEarly();
    expect(runner.getState().phase).toBe("finished");
  });

  it("tries the start again after a dropped connection, and stalls with a way to retry if it keeps failing", async () => {
    const { api } = setup();
    const failures = { left: 4 };
    const start = flaky(api.startSession, failures);
    const runner = new SessionRunner(newSession({ startSession: start.wrapped }, "standin"), api, new StandinScorer(), noWait);
    await runner.mount();
    expect(runner.getState().phase).toBe("stalled");
    await runner.retry();
    expect(runner.getState().phase).toBe("active");
    expect(start.calls()).toBe(5);
  });

  it("can be given a session that is already running", async () => {
    const { api } = setup();
    const started = await api.startSession("standin");
    const scorer = new StandinScorer();
    const runner = new SessionRunner(async () => ({ ...started, resumeAt: { exerciseIndex: 1, setIndex: 0 } }), api, scorer, noWait);
    await runner.mount();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1 });
  });

  it("shows fixed lines only: no error text, and no word about resetting", async () => {
    const { api } = setup();
    const scorer = new StandinScorer();
    const runner = new SessionRunner(newSession(api, "standin"), { ...api, recordSet: async () => Promise.reject(new Dropped("ECONNRESET secret detail")) }, scorer, noWait);
    await runner.mount();
    for (let i = 0; i < 6; i++) scorer.press("good");
    await settle();
    const html = renderToStaticMarkup(
      <SessionView state={runner.getState()} cheer={null} scorerNote={null} panel={null} onFinishSet={() => {}} onEndSession={() => {}} onRetry={() => {}} onBack={() => {}} />,
    );
    expect(html).toContain("The connection dropped. Your reps are kept.");
    expect(html).toContain("Try again");
    expect(html).not.toMatch(/ECONNRESET|Reset the demo/);
    expect(html).toMatch(/data-testid="rep-counter"[^>]*>6</);
  });
});

describe("session screen", () => {
  it("shows the exercise, the rep counter, one cue and a cheer", async () => {
    const { api } = setup();
    const scorer = new StandinScorer();
    const runner = new SessionRunner(newSession(api, "standin"), api, scorer, noWait);
    await runner.mount();
    scorer.press("good");
    scorer.press("good");
    scorer.press("shrug");
    const html = renderToStaticMarkup(
      <SessionView state={runner.getState()} cheer="Jessica is cheering you on." scorerNote={null} panel={null} onFinishSet={() => {}} onEndSession={() => {}} onRetry={() => {}} onBack={() => {}} />,
    );
    expect(html).toContain("Lateral raise with a band");
    expect(html).toMatch(/data-testid="rep-counter"[^>]*>2</);
    expect(html).toMatch(/>of 6</);
    expect(html.match(/data-testid="cue"/g)).toHaveLength(1);
    expect(html).toContain("Jessica is cheering you on.");
    expect(html).toContain("Next: Band pull-apart, 1 × 6 reps");
  });

  describe("in the journal design (D-059, D-233)", () => {
    async function afterPresses(presses: ("good" | "shrug")[]) {
      const { api } = setup();
      const scorer = new StandinScorer();
      const runner = new SessionRunner(newSession(api, "standin"), api, scorer, noWait);
      await runner.mount();
      for (const p of presses) scorer.press(p);
      return runner;
    }
    const render = (state: SessionState, panel: ReactNode = null) =>
      renderToStaticMarkup(<SessionView state={state} cheer={null} scorerNote={null} panel={panel} onFinishSet={() => {}} onEndSession={() => {}} onRetry={() => {}} onBack={() => {}} />);
    const texts = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");
    const part = (html: string, testId: string) => {
      const from = html.indexOf(`data-testid="${testId}"`);
      const tag = html.lastIndexOf("<", from);
      const name = html.slice(tag + 1).match(/^[a-z0-9]+/)?.[0] ?? "";
      return html.slice(tag, html.indexOf(`</${name}>`, from) + name.length + 3);
    };

    it("the counter is the reps that met the form, labelled so, with all reps and the flagged ones under it (D-218)", async () => {
      const runner = await afterPresses(["good", "good", "good", "shrug", "good"]);
      expect(runner.getState().repsOfSet.map((r) => r.metForm)).toEqual([true, true, true, false, true]);
      const card = part(render(runner.getState()), "rep-card");
      expect(texts(card)).toEqual(["Exercise tracker", "4", "of 6", "5 detected · 1 flagged"]);
      expect(card).toMatch(/data-testid="rep-counter"[^>]*>4</);
      expect(card).not.toContain("Reps detected");
    });

    it("lists the set's reps in order, the flagged one with its checkpoint and how far over, then the good reps still to do", async () => {
      const runner = await afterPresses(["good", "good", "shrug", "good"]);
      const fault = runner.getState().repsOfSet[2].fault;
      expect(fault?.checkpointId).toBe("shrug");
      const list = part(render(runner.getState()), "rep-list");
      expect(texts(list)).toEqual(["Rep 1", "met the form", "Rep 2", "met the form", "Rep 3", `shrug · ${fault?.offBy.toFixed(2)} over`, "Rep 4", "met the form", "Rep 5", "Rep 6", "Rep 7"]);
      expect([...list.matchAll(/data-rep="([a-z]+)"/g)].map((m) => m[1])).toEqual(["met", "met", "flagged", "met", "todo", "todo", "todo"]);
      expect(list).toMatch(/data-rep="flagged" class="[^"]*bg-flagged[^"]*"/);
    });

    it("the cue sits in the camera area, its text unchanged, with a second line from the flagged rep's fault", async () => {
      const runner = await afterPresses(["good", "shrug"]);
      const state = runner.getState();
      expect(state.cue?.checkpointId).toBe("shrug");
      const html = render(state);
      // Inside the camera area: after its opening and before the start position under it.
      const inStage = (testId: string) => html.indexOf(`data-testid="${testId}"`) > html.indexOf('data-testid="camera-stage"') && html.indexOf(`data-testid="${testId}"`) < html.indexOf('data-testid="start-description"');
      expect(inStage("cue")).toBe(true);
      expect(inStage("cue-detail")).toBe(true);
      expect(texts(part(html, "cue"))).toEqual([renderToStaticMarkup(<>{state.cue?.text}</>)]);
      expect(html).toMatch(new RegExp(`data-testid="cue-detail"[^>]*>Rep 2: shrug, ${state.repsOfSet[1].fault?.offBy.toFixed(2)} past the threshold<`));
      // No cue, no band.
      expect(render((await afterPresses(["good"])).getState())).not.toContain("cue-band");
      // A cue with no matching fault in the set: no second line.
      expect(render({ ...state, repsOfSet: [] })).not.toContain("cue-detail");
    });

    it("'In frame' while counting or waiting for the start; the other statuses keep their words", async () => {
      const state = (await afterPresses([])).getState();
      for (const status of ["counting", "waiting_for_start_position"] as const) {
        const html = render({ ...state, status });
        expect(html).toMatch(/data-testid="in-frame"[^>]*>.*In frame<\/span>/);
        expect(html).not.toContain("scorer-status");
      }
      for (const [status, words] of [["loading", "Loading"], ["not_visible", "Not visible"], ["camera_refused", "Camera refused"], ["failed", "Camera scoring stopped"]] as const) {
        const html = render({ ...state, status });
        expect(html).toMatch(new RegExp(`data-testid="scorer-status"[^>]*>${words}<`));
        expect(html).not.toContain("in-frame");
      }
      expect(render(state)).toContain("Joint positions only · no video stored");
    });

    it("puts the scorer's panel in the camera area, and the start position under it", async () => {
      const state = (await afterPresses([])).getState();
      const html = render(state, <Button testId="the-panel">panel</Button>);
      expect(html.indexOf('data-testid="the-panel"')).toBeGreaterThan(html.indexOf('data-testid="camera-stage"'));
      expect(html.indexOf('data-testid="the-panel"')).toBeLessThan(html.indexOf('data-testid="start-description"'));
      expect(html.indexOf(state.exercises[0].name)).toBeGreaterThan(html.indexOf('data-testid="exercise-card"'));
      expect(texts(part(html, "start-description"))).toEqual([renderToStaticMarkup(<>{state.exercises[0].start.description}</>)]);
    });

    it("writes 'Exercise 1 of 3' once, in the subtitle, after the slot's time when there is one; the pills mark the current exercise", async () => {
      const runner = await afterPresses([]);
      const state = runner.getState();
      const subtitle = renderToStaticMarkup(<SessionSubtitle state={state} slotStart="08:25" />);
      expect(subtitle).toBe('08:25 slot · <span data-testid="exercise-position">Exercise 1 of 3</span>');
      expect(renderToStaticMarkup(<SessionSubtitle state={state} slotStart={null} />)).toBe('<span data-testid="exercise-position">Exercise 1 of 3</span>');
      expect(render(state).toLowerCase()).not.toMatch(/exercise \d of \d/);
      const pills = renderToStaticMarkup(<SessionProgress state={state} />);
      expect([...pills.matchAll(/<li( aria-current="step")?[^>]*>([^<]+)<\/li>/g)].map((m) => [m[2], m[1] !== undefined])).toEqual(state.exercises.map((e, i) => [e.name, i === 0]));
    });

    it("says nothing of a next exercise on the last one", async () => {
      const state = (await afterPresses([])).getState();
      expect(render({ ...state, exerciseIndex: state.exercises.length - 1 })).not.toContain("next-exercise");
    });
  });
});

describe("choosing the scorer", () => {
  it("takes the query parameter, then SCORER_DEFAULT, then the camera", () => {
    expect(pickScorerKind("standin", "camera")).toBe("standin");
    expect(pickScorerKind("camera", "standin")).toBe("camera");
    expect(pickScorerKind(undefined, "standin")).toBe("standin");
    expect(pickScorerKind("nonsense", "standin")).toBe("standin");
    expect(pickScorerKind(undefined, undefined)).toBe("camera");
    expect(pickScorerKind(["standin", "camera"], undefined)).toBe("standin");
  });
});

// D-048: a reloaded session screen reads the running session and carries on at the first set not yet recorded.
// These run against the stub's GET /member/session, not the real route.
describe("a reloaded session screen (D-048)", () => {
  const paths = (requests: { path: string }[]) => requests.map((r) => r.path);
  const noScorer = () => {};

  it("carries on at the first exercise whose set is not recorded, without starting a second session", async () => {
    const { api, requests, scorecard } = setup();
    // The first screen: exercise 1 done and sent, two reps of exercise 2 that only the browser has, then a reload.
    const before = new StandinScorer();
    const first = new SessionRunner(runningOrNewSession(api, "standin", noScorer), api, before, noWait);
    await first.mount();
    for (let i = 0; i < 6; i++) before.press("good");
    await settle();
    before.press("good");
    before.press("good");
    first.unmount();
    expect(paths(requests)).toEqual(["GET /member/session", "/member/session/start", "/member/session/sets"]);
    requests.length = 0;

    // The reloaded screen.
    const scorer = new StandinScorer();
    const runner = new SessionRunner(runningOrNewSession(api, "standin", noScorer), api, scorer, noWait);
    await runner.mount();
    expect(paths(requests)).toEqual(["GET /member/session"]);
    // The two reps of the unfinished set are lost: the counter is back at 0.
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1, setIndex: 0, repsInSet: 0, status: "counting" });

    for (let i = 0; i < 6; i++) scorer.press("good");
    await settle();
    for (let i = 0; i < 6; i++) scorer.press("good");
    await settle();
    expect(runner.getState().phase).toBe("finished");
    expect(paths(requests)).toEqual(["GET /member/session", "/member/session/sets", "/member/session/sets", "/member/session/finish"]);
    expect(requests.at(-1)?.body).toMatchObject({ reason: "completed" });
    expect(scorecard().today?.totals.map((t) => t.detected)).toEqual([6, 6, 6]);
  });

  it("uses the scorer the session was started with, not the one this visit asked for", async () => {
    const { api } = setup();
    await api.startSession("standin");
    const made: ScorerKind[] = [];
    const stopped: ScorerKind[] = [];
    const started: ScorerKind[] = [];
    const fake = (kind: ScorerKind): ScorerModule => {
      made.push(kind);
      return { kind, Panel: () => null, scorer: { start: async () => void started.push(kind), stop: () => void stopped.push(kind) } };
    };
    const scorers = createSessionScorer("camera", fake);
    let notified = 0;
    scorers.subscribe(() => (notified += 1));
    const runner = new SessionRunner(runningOrNewSession(api, "camera", scorers.use), api, scorers.scorer, noWait, scorers.frameRate);
    await runner.mount();
    expect(made).toEqual(["camera", "standin"]);
    expect(started).toEqual(["standin"]);
    expect(stopped).toEqual(["camera"]);
    expect(scorers.module().kind).toBe("standin");
    expect(notified).toBe(1);
  });

  it("finishes the session when every set is already recorded", async () => {
    const { api, requests } = setup();
    // Every set sent, the finish never sent: the page was reloaded in between.
    const { sessionId, exercises } = await api.startSession("standin");
    for (const exercise of exercises) await api.recordSet({ sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: null, reps: [] });
    requests.length = 0;

    const started: string[] = [];
    const scorer: Scorer = { start: async (e) => void started.push(e.id), stop: () => {} };
    const runner = new SessionRunner(runningOrNewSession(api, "standin", noScorer), api, scorer, noWait);
    await runner.mount();
    expect(runner.getState().phase).toBe("finished");
    expect(started).toEqual([]);
    expect(paths(requests)).toEqual(["GET /member/session", "/member/session/finish"]);
    expect(requests.at(-1)?.body).toMatchObject({ reason: "completed" });
  });

  it("stalls with a way to try again when that finish keeps failing, and then only finishes", async () => {
    const { api, requests } = setup();
    const { sessionId, exercises } = await api.startSession("standin");
    for (const exercise of exercises) await api.recordSet({ sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: null, reps: [] });
    requests.length = 0;
    let failures = 4;
    const finishSession: SessionApi["finishSession"] = async (id, reason) => {
      if (failures-- > 0) throw new Error("connection dropped");
      return api.finishSession(id, reason);
    };
    const runner = new SessionRunner(runningOrNewSession(api, "standin", noScorer), { ...api, finishSession }, new StandinScorer(), noWait);
    await runner.mount();
    expect(runner.getState().phase).toBe("stalled");
    await runner.retry();
    expect(runner.getState().phase).toBe("finished");
    expect(paths(requests)).toEqual(["GET /member/session", "/member/session/finish"]);
  });

  it("finds the first set not recorded, set by set, in the order of the routine", () => {
    const exercise = (id: string, sets: number) => ({ id, target: { sets, reps: 6 } }) as Exercise;
    const session = (recordedSets: { exerciseId: string; setIndex: number }[]) => ({ sessionId: "s", scorer: "standin" as const, exercises: [exercise("a", 2), exercise("b", 1)], recordedSets });
    expect(firstSetNotRecorded(session([]))).toEqual({ exerciseIndex: 0, setIndex: 0 });
    expect(firstSetNotRecorded(session([{ exerciseId: "a", setIndex: 0 }]))).toEqual({ exerciseIndex: 0, setIndex: 1 });
    expect(firstSetNotRecorded(session([{ exerciseId: "a", setIndex: 0 }, { exerciseId: "a", setIndex: 1 }]))).toEqual({ exerciseIndex: 1, setIndex: 0 });
    // A gap is filled first.
    expect(firstSetNotRecorded(session([{ exerciseId: "b", setIndex: 0 }, { exerciseId: "a", setIndex: 0 }]))).toEqual({ exerciseIndex: 0, setIndex: 1 });
    expect(firstSetNotRecorded(session([{ exerciseId: "a", setIndex: 0 }, { exerciseId: "a", setIndex: 1 }, { exerciseId: "b", setIndex: 0 }]))).toEqual({ exerciseIndex: 2, setIndex: 0 });
  });

  it("starts a new session when the read fails and none is running (the real route does not exist yet: 404)", async () => {
    const { api, requests } = setup();
    const missing = async () => Promise.reject(Object.assign(new Error("not found"), { status: 404 }));
    const runner = new SessionRunner(runningOrNewSession({ ...api, runningSession: missing }, "standin", noScorer), api, new StandinScorer(), noWait);
    await runner.mount();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 0 });
    expect(paths(requests)).toEqual(["/member/session/start"]);
  });

  it("resumes when the first read fails and the start is refused: it reads once more", async () => {
    const { api } = setup();
    await api.startSession("standin");
    let reads = 0;
    const flakyRead = async () => {
      reads += 1;
      if (reads === 1) throw new Error("connection dropped");
      return api.runningSession();
    };
    const runner = new SessionRunner(runningOrNewSession({ ...api, runningSession: flakyRead }, "standin", noScorer), api, new StandinScorer(), noWait);
    await runner.mount();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 0 });
    expect(reads).toBe(2);
  });

  it("keeps the fixed line when a session is running and the read answers null or fails", async () => {
    for (const runningSession of [async () => null, async () => Promise.reject(new Error("connection dropped"))]) {
      const { api } = setup();
      await api.startSession("standin");
      const runner = new SessionRunner(runningOrNewSession({ ...api, runningSession }, "standin", noScorer), api, new StandinScorer(), noWait);
      await runner.mount();
      expect(runner.getState().phase).toBe("refused");
      const html = renderToStaticMarkup(
        <SessionView state={runner.getState()} cheer={null} scorerNote={null} panel={null} onFinishSet={() => {}} onEndSession={() => {}} onRetry={() => {}} onBack={() => {}} />,
      );
      expect(html).toContain(SESSION_ALREADY_RUNNING_TEXT);
      expect(html).toContain("Back");
    }
  });
});

// D-048 and D-305: a scorer that cannot start, or that says it failed, stalls the screen like a failed request does.
describe("a scorer that fails", () => {
  type On = Parameters<Scorer["start"]>[1];
  /** A scorer whose next starts reject, and that can be made to report a status. */
  function breakable(rejections: number) {
    const starts: string[] = [];
    let on: On | null = null;
    let stops = 0;
    const inner = new StandinScorer();
    const scorer: Scorer = {
      async start(exercise, callbacks) {
        starts.push(exercise.id);
        if (rejections > 0) {
          rejections -= 1;
          throw new Error("The pose model could not be loaded. (secret detail)");
        }
        on = callbacks;
        await inner.start(exercise, callbacks);
      },
      stop() {
        stops += 1;
        inner.stop();
      },
    };
    return { scorer, starts, press: () => inner.press("good"), report: (status: ScorerStatus) => on?.status(status), stops: () => stops, breakNext: (n: number) => void (rejections = n) };
  }
  const view = (runner: SessionRunner) =>
    renderToStaticMarkup(<SessionView state={runner.getState()} cheer={null} scorerNote={null} panel={null} onFinishSet={() => {}} onEndSession={() => {}} onRetry={() => {}} onBack={() => {}} />);

  it("a start that rejects stalls the screen; trying again starts the scorer, not a second session", async () => {
    const { api, requests } = setup();
    const b = breakable(1);
    const runner = new SessionRunner(runningOrNewSession(api, "standin", () => {}), api, b.scorer, noWait);
    await runner.mount();
    expect(runner.getState()).toMatchObject({ phase: "stalled", exerciseIndex: 0 });
    const html = view(runner);
    expect(html).toContain("The connection dropped. Your reps are kept.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("secret detail");

    await runner.retry();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 0, status: "counting" });
    expect(b.starts).toEqual(["lateral-raise-band", "lateral-raise-band"]);
    expect(requests.map((r) => r.path)).toEqual(["GET /member/session", "/member/session/start"]);
  });

  it("a start that rejects at the second exercise does not skip it when tried again", async () => {
    const { api, requests } = setup();
    const b = breakable(0);
    const runner = new SessionRunner(runningOrNewSession(api, "standin", () => {}), api, b.scorer, noWait);
    await runner.mount();
    b.breakNext(1);
    for (let i = 0; i < 6; i++) b.press();
    await settle();
    expect(runner.getState()).toMatchObject({ phase: "stalled", exerciseIndex: 1, repsInSet: 0 });
    await runner.retry();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1, repsInSet: 0 });
    expect(b.starts).toEqual(["lateral-raise-band", "band-pull-apart", "band-pull-apart"]);
    expect(requests.filter((r) => r.path === "/member/session/sets")).toHaveLength(1);
  });

  it("the status failed stalls the screen the same way, keeps the reps of the set, and carries on when tried again", async () => {
    const { api, requests, scorecard } = setup();
    const b = breakable(0);
    const runner = new SessionRunner(runningOrNewSession(api, "standin", () => {}), api, b.scorer, noWait);
    await runner.mount();
    b.press();
    b.press();
    b.report("failed");
    expect(runner.getState()).toMatchObject({ phase: "stalled", exerciseIndex: 0, repsInSet: 2, status: "failed" });
    expect(b.stops()).toBe(1);
    const html = view(runner);
    expect(html).toContain("The connection dropped. Your reps are kept.");
    expect(html).toContain("Try again");
    expect(html).toContain("Camera scoring stopped");
    expect(html).toMatch(/data-testid="rep-counter"[^>]*>2</);
    // While stalled, the set's buttons are off.
    expect(html).toMatch(/<button[^>]*disabled[^>]*data-testid="finish-set"|<button[^>]*data-testid="finish-set"[^>]*disabled/);

    await runner.retry();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 0, repsInSet: 2, status: "counting" });
    for (let i = 0; i < 4; i++) b.press();
    await settle();
    expect(runner.getState()).toMatchObject({ phase: "active", exerciseIndex: 1 });
    await runner.endEarly();
    expect(scorecard().today?.totals[0]).toMatchObject({ detected: 6 });
    expect(requests.filter((r) => r.path === "/member/session/start")).toHaveLength(1);
  });

  it("the status camera_refused is unchanged: a status word, and the screen does not stall", async () => {
    const { api } = setup();
    const b = breakable(0);
    const runner = new SessionRunner(runningOrNewSession(api, "standin", () => {}), api, b.scorer, noWait);
    await runner.mount();
    b.report("camera_refused");
    expect(runner.getState()).toMatchObject({ phase: "active", status: "camera_refused" });
    expect(view(runner)).toContain("Camera refused");
  });
});
