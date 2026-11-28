// The fake API follows the contract: every answer parses with the contract's schema,
// and the flow of the five beats works on it. Later tasks add their own cases below.
import { describe, expect, it } from "vitest";
import { ApiError, CircleView, MemberCalendar, MemberSession, MemberToday, NudgeResult, Provenance, Scorecard, SessionStartResponse } from "@/contract";
import { createStubBackend, STUB_CIRCLE_TOKENS } from "./backend";

function setup(start = "2026-11-27T15:00:00.000Z") {
  let now = Date.parse(start);
  const backend = createStubBackend({ now: () => new Date(now).toISOString() });
  const get = (path: string) => backend.handle("GET", path.split("/").filter(Boolean), undefined);
  const post = (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
  const today = () => MemberToday.parse(get("/member/today").body);
  const circle = (i: number) => CircleView.parse(get(`/circle/${STUB_CIRCLE_TOKENS[i]}`).body);
  return { get, post, today, circle, advance: (ms: number) => (now += ms) };
}

describe("stub API, slot and invitation (task 2.2)", () => {
  it("starts with the missed 10:00 slot, a slot proposed now, a validated routine and three people not asked", () => {
    const { today } = setup();
    const t = today();
    expect(t.day.state).toBe("slot_proposed");
    expect(t.day.skippedSlots).toEqual([{ start: "2026-11-27T09:00:00.000Z" }]); // 10:00 in Paris
    expect(t.day.proposedSlot).toEqual({ start: "2026-11-27T15:00:00.000Z", end: "2026-11-27T15:10:00.000Z" });
    expect(t.history).toEqual([
      { ache: "neck", reportedOn: "2026-11-25" },
      { ache: "shoulder", reportedOn: "2026-11-27" },
    ]);
    expect(t.routine.status).toBe("validated");
    expect(t.circle.map((c) => c.status)).toEqual(["none", "none", "none"]);
  });

  it("refuses the invitation before the slot is accepted, and reaches nobody", () => {
    const { post, today, circle } = setup();
    today();
    const refused = post("/member/circle/invite");
    expect(refused.status).toBe(409);
    expect(ApiError.parse(refused.body).error.code).toBe("invalid_transition");
    expect([0, 1, 2].map((i) => circle(i).invitation)).toEqual(["none", "none", "none"]);
  });

  it("accepting the slot suggests the circle, and yes invites all three", () => {
    const { post, today, circle } = setup();
    today();
    expect(post("/member/slot/accept").status).toBe(200);
    expect(today().day.state).toBe("circle_suggested");
    expect([0, 1, 2].map((i) => circle(i).invitation)).toEqual(["none", "none", "none"]);

    expect(post("/member/circle/invite").status).toBe(200);
    const t = today();
    expect(t.day.state).toBe("circle_invited");
    expect(t.circle.map((c) => c.status)).toEqual(["invited", "invited", "invited"]);
    expect([0, 1, 2].map((i) => circle(i).invitation)).toEqual(["invited", "invited", "invited"]);
  });

  it("skipping a slot records it and proposes the next one", () => {
    const { post, today } = setup();
    today();
    expect(post("/member/slot/skip").status).toBe(200);
    const t = today();
    expect(t.day.skippedSlots).toHaveLength(2);
    expect(t.day.proposedSlot?.start).toBe("2026-11-27T15:10:00.000Z");
  });

  it("answers 404 for an unknown link and an unknown route", () => {
    const { get } = setup();
    expect(get("/circle/not-a-token").status).toBe(404);
    expect(get("/member/nothing").status).toBe(404);
  });
});

describe("stub API, session and scorecard (tasks 2.4 and 2.5)", () => {
  /** Per exercise, the reps with a shrug first, then the good ones. An exercise with no rep sends no set. */
  function session(joined: boolean, perExercise: { shrugs: number; good: number }[]) {
    const s = setup();
    s.today();
    s.post("/member/slot/accept");
    s.post("/member/circle/invite");
    if (joined) s.post(`/circle/${STUB_CIRCLE_TOKENS[0]}/accept`);
    const { sessionId, exercises } = SessionStartResponse.parse(s.post("/member/session/start", { scorer: "standin" }).body);
    exercises.forEach((exercise, e) => {
      const { shrugs, good } = perExercise[e];
      if (shrugs + good === 0) return;
      const reps = Array.from({ length: shrugs + good }, (_, i) => ({
        repId: `00000000-0000-4000-8000-0000000000${e}${i.toString(16)}`,
        exerciseId: exercise.id,
        setIndex: 0,
        repIndex: i,
        durationMs: 2000,
        measurements: { shrugRatio: i < shrugs ? 0.4 : 0.2 },
        faults: [],
        metForm: true, // The browser's own judgement. The server judges the measurements.
        exerciseVersion: exercise.version,
      }));
      const body = { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: null, reps };
      expect(s.post("/member/session/sets", body).status).toBe(200);
      expect(s.post("/member/session/sets", body).status).toBe(200); // A retry counts nothing twice.
    });
    return { ...s, sessionId };
  }

  it("has no numbers for today before a session, and three earlier days, all sample data", () => {
    const { get } = setup();
    const card = Scorecard.parse(get("/member/scorecard").body);
    expect(card.today).toBeNull();
    expect(card.physicianLogReady).toBe(false);
    expect(card.earlierDays.map((d) => [d.day, d.isSample])).toEqual([
      ["2026-11-24", true],
      ["2026-11-25", true],
      ["2026-11-26", true],
    ]);
  });

  // The contract's checks of berries-2 (section 5, D-051).
  const oneRedone = [
    { shrugs: 1, good: 6 },
    { shrugs: 0, good: 6 },
    { shrugs: 0, good: 6 },
  ];

  it("gives the contract's worked example: one rep redone, 18 of 19, with the circle is 96, then 106", () => {
    const { post, get, sessionId, today, circle } = session(true, oneRedone);
    const finished = Scorecard.parse(post("/member/session/finish", { sessionId, reason: "completed" }).body);
    expect(finished.today?.totals.map((t) => [t.detected, t.metForm, t.target])).toEqual([
      [7, 6, 6],
      [6, 6, 6],
      [6, 6, 6],
    ]);
    expect(finished.today?.berries).toEqual({ showedUp: 10, form: 66, finished: 20, base: 96, boost: 10, total: 106, rewarded: true });
    expect(finished.today?.circleJoined).toBe(true);
    expect(finished.berryBalance).toBe(154 + 106);
    expect(finished.physicianLogReady).toBe(true);
    expect(Scorecard.parse(get("/member/scorecard").body)).toEqual(finished);
    expect(today().day.state).toBe("berries_awarded");
    expect(circle(0)).toMatchObject({ session: "finished", showedUp: true, canCheer: false });
  });

  it("three reps redone, 18 of 21, is 90, then 99", () => {
    const { post, sessionId } = session(true, [
      { shrugs: 1, good: 6 },
      { shrugs: 2, good: 6 },
      { shrugs: 0, good: 6 },
    ]);
    const finished = Scorecard.parse(post("/member/session/finish", { sessionId, reason: "completed" }).body);
    expect(finished.today?.berries).toEqual({ showedUp: 10, form: 60, finished: 20, base: 90, boost: 9, total: 99, rewarded: true });
  });

  it("a rep with a shrug that is not redone: not finished, and the share is over the target", () => {
    const { post, sessionId } = session(true, [
      { shrugs: 1, good: 5 },
      { shrugs: 0, good: 6 },
      { shrugs: 0, good: 6 },
    ]);
    const finished = Scorecard.parse(post("/member/session/finish", { sessionId, reason: "completed" }).body);
    // 10 + round(70 × 17 / 18) = 10 + 66, no "finished".
    expect(finished.today?.berries).toMatchObject({ form: 66, finished: 0, base: 76, total: 84 });
  });

  it("a session ended early with 8 of 10 met the form earns 10 + round(70 × 8 / 18) = 41", () => {
    const { post, sessionId } = session(false, [
      { shrugs: 1, good: 5 },
      { shrugs: 1, good: 3 },
      { shrugs: 0, good: 0 },
    ]);
    const finished = Scorecard.parse(post("/member/session/finish", { sessionId, reason: "ended_early" }).body);
    expect(finished.today?.berries).toMatchObject({ showedUp: 10, form: 31, finished: 0, base: 41, boost: 0, total: 41 });
  });

  it("gives no boost when nobody joined", () => {
    const { post, sessionId } = session(false, oneRedone);
    const finished = Scorecard.parse(post("/member/session/finish", { sessionId, reason: "completed" }).body);
    expect(finished.today?.berries).toMatchObject({ base: 96, boost: 0, total: 96 });
  });

  it("allows a cheer only from someone who joined, during the session, once in five seconds", () => {
    const s = setup();
    s.today();
    s.post("/member/slot/accept");
    s.post("/member/circle/invite");
    s.post(`/circle/${STUB_CIRCLE_TOKENS[0]}/accept`);
    expect(s.post(`/circle/${STUB_CIRCLE_TOKENS[0]}/cheer`).status).toBe(409); // No session yet.
    s.post("/member/session/start", { scorer: "standin" });
    expect(s.post(`/circle/${STUB_CIRCLE_TOKENS[1]}/cheer`).status).toBe(409); // Did not join.
    expect(s.post(`/circle/${STUB_CIRCLE_TOKENS[0]}/cheer`).status).toBe(200);
    expect(s.today().session?.lastCheer?.fromFirstName).toBe("Camille");
    expect(s.post(`/circle/${STUB_CIRCLE_TOKENS[0]}/cheer`).status).toBe(409); // Too soon.
    s.advance(5000);
    expect(s.post(`/circle/${STUB_CIRCLE_TOKENS[0]}/cheer`).status).toBe(200);
  });
});

describe("stub API, the running session (D-048)", () => {
  it("answers null without a session, the session with its scorer and recorded sets while it runs, and null once it is finished", () => {
    const { get, post, today } = setup();
    const running = () => MemberSession.parse(get("/member/session").body);
    today();
    expect(running()).toBeNull();
    post("/member/slot/accept");
    const { sessionId, exercises } = SessionStartResponse.parse(post("/member/session/start", { scorer: "camera" }).body);
    expect(running()).toEqual({ sessionId, scorer: "camera", exercises, recordedSets: [] });

    const set = { sessionId, exerciseId: exercises[0].id, setIndex: 0, frameRate: null, reps: [] };
    post("/member/session/sets", set);
    // Sending a set again does not list it twice.
    post("/member/session/sets", set);
    expect(running()?.recordedSets).toEqual([{ exerciseId: exercises[0].id, setIndex: 0 }]);

    post("/member/session/finish", { sessionId, reason: "ended_early" });
    expect(running()).toBeNull();
  });
});

describe("stub API, the week's calendar (D-051, D-220)", () => {
  it("answers seven days from the stub's clock, today first, as sample data, in the contract's shape", () => {
    const { get } = setup("2026-11-27T15:00:00.000Z"); // 16:00 in Paris
    const answer = get("/member/calendar");
    expect(answer.status).toBe(200);
    const week = MemberCalendar.parse(answer.body);
    expect(week.answeredBy).toBe("fixture");
    expect(week.now).toBe("2026-11-27T15:00:00.000Z");
    expect(week.days.map((d) => d.day)).toEqual(["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"]);
    const [today, tomorrow] = week.days;
    // A Friday: 09:00 to 17:00 (D-064, D-244). The fixture's 07:30 to 08:15 lies outside and is left out.
    expect(today.window).toEqual({ start: "2026-11-27T08:00:00.000Z", end: "2026-11-27T16:00:00.000Z" });
    expect(today.busy).toEqual([{ start: "2026-11-27T08:00:00.000Z", end: "2026-11-27T08:45:00.000Z" }]);
    // Free only after now.
    expect(today.free).toEqual([{ start: "2026-11-27T15:00:00.000Z", end: "2026-11-27T16:00:00.000Z" }]);
    // Saturday: 07:00 to 22:00.
    expect(tomorrow.window).toEqual({ start: "2026-11-28T06:00:00.000Z", end: "2026-11-28T21:00:00.000Z" });
    expect(tomorrow.free).toEqual([
      { start: "2026-11-28T06:00:00.000Z", end: "2026-11-28T08:00:00.000Z" },
      { start: "2026-11-28T09:00:00.000Z", end: "2026-11-28T21:00:00.000Z" },
    ]);
  });

  it("leaves out a gap shorter than the slot, and has no free time once the day's window is over", () => {
    const late = setup("2026-11-27T15:55:00.000Z"); // 16:55 in Paris on a Friday: five minutes left
    expect(MemberCalendar.parse(late.get("/member/calendar").body).days[0].free).toEqual([]);
  });
});

describe("stub API, the energy slot (D-053, D-054, D-225)", () => {
  const energy = (start: string) => {
    const stub = setup(start);
    expect(stub.post("/demo/reset", { key: "stub", stub: { slotPick: "energy" } }).status).toBe(200);
    return stub;
  };

  it("without the option proposes 'now' with no reason, as before, inside a low-energy window too", () => {
    const t = setup("2026-11-27T13:00:00.000Z").today(); // 14:00 in Paris
    expect(t.day.proposedSlot).toEqual({ start: "2026-11-27T13:00:00.000Z", end: "2026-11-27T13:10:00.000Z" });
    expect(t.day.slotSentence?.text).toBe("Your neck and shoulders are tight again, Jessica. Now it is a good moment! Let's start. You are available!");
  });

  it("free now is always the slot: inside a low-energy window the reason is 'free'", () => {
    const t = energy("2026-11-27T13:00:00.000Z").today(); // 14:00 in Paris, inside 13:00 to 15:00
    expect(t.day.proposedSlot).toEqual({ start: "2026-11-27T13:00:00.000Z", end: "2026-11-27T13:10:00.000Z", reason: "free" });
    expect(t.day.slotSentence?.text).toBe("Your neck and shoulders are tight again, Jessica. Now it is a good moment! Let's start. You are available!");
  });

  it("outside every window the reason is 'free_and_energy'", () => {
    const t = energy("2026-11-27T15:00:00.000Z").today(); // 16:00 in Paris
    expect(t.day.proposedSlot).toEqual({ start: "2026-11-27T15:00:00.000Z", end: "2026-11-27T15:10:00.000Z", reason: "free_and_energy" });
    // D-066: the "now" sentence says "and have energy" only with this reason.
    expect(t.day.slotSentence?.text).toBe("Your neck and shoulders are tight again, Jessica. Now it is a good moment! Let's start. You are available and have energy!");
  });

  it("a slot that touches a window only at its end is 'free'; the next one after a skip is judged again", () => {
    const { today, post } = energy("2026-11-27T11:55:00.000Z"); // 12:55 to 13:05 in Paris touches 13:00
    expect(today().day.proposedSlot?.reason).toBe("free");
    const late = energy("2026-11-27T13:50:00.000Z"); // 14:50 to 15:00: inside the window
    expect(late.today().day.proposedSlot?.reason).toBe("free");
    late.post("/member/slot/skip"); // 15:00 to 15:10: the window has ended
    expect(late.today().day.proposedSlot).toEqual({ start: "2026-11-27T14:00:00.000Z", end: "2026-11-27T14:10:00.000Z", reason: "free_and_energy" });
    post("/member/slot/skip");
    expect(today().day.proposedSlot?.reason).toBe("free");
  });

  it("writes the reason and a stub rule version on the slot's event", () => {
    const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
    backend.handle("POST", ["demo", "reset"], { key: "stub", stub: { slotPick: "energy" } });
    backend.handle("GET", ["member", "today"], undefined);
    const proposed = backend.events().filter((e) => e.type === "slot_proposed").at(-1);
    expect(proposed?.payload).toMatchObject({ start: "2026-11-27T15:00:00.000Z", reason: "free_and_energy", energyRuleVersion: "energy-stub@00000000" });
  });

  it("a plain reset goes back to no reason", () => {
    const { today, post } = energy("2026-11-27T15:00:00.000Z");
    expect(today().day.proposedSlot?.reason).toBe("free_and_energy");
    post("/demo/reset", { key: "stub" });
    expect(today().day.proposedSlot).toEqual({ start: "2026-11-27T15:00:00.000Z", end: "2026-11-27T15:10:00.000Z" });
  });
});

describe("stub API, the planned slot and the stub's clock (D-054, D-225)", () => {
  it("has no plannedSlot without the option", () => {
    expect(MemberCalendar.parse(setup().get("/member/calendar").body).days.some((d) => "plannedSlot" in d)).toBe(false);
  });

  it("gives each day the first ten minutes that touch no window and no busy time, also when already past", () => {
    const { get, post } = setup(); // 16:00 in Paris
    post("/demo/reset", { key: "stub", stub: { slotPick: "energy" } });
    const days = MemberCalendar.parse(get("/member/calendar").body).days;
    // Inside each day's hours (D-244). At the weekend 08:30 in Paris, the end of the stub's first window. On a
    // weekday 09:00, the hours' start; Friday 27 is busy 09:00 to 09:45, Tuesday 1 08:30 to 09:30.
    expect(days.map((d) => d.plannedSlot)).toEqual([
      { start: "2026-11-27T08:45:00.000Z", end: "2026-11-27T08:55:00.000Z" },
      { start: "2026-11-28T07:30:00.000Z", end: "2026-11-28T07:40:00.000Z" },
      { start: "2026-11-29T07:30:00.000Z", end: "2026-11-29T07:40:00.000Z" },
      { start: "2026-11-30T08:00:00.000Z", end: "2026-11-30T08:10:00.000Z" },
      { start: "2026-12-01T08:30:00.000Z", end: "2026-12-01T08:40:00.000Z" },
      { start: "2026-12-02T08:00:00.000Z", end: "2026-12-02T08:10:00.000Z" },
      { start: "2026-12-03T08:00:00.000Z", end: "2026-12-03T08:10:00.000Z" },
    ]);
  });

  it("runs from the instant a reset asks for, and from the real clock again after a plain reset", () => {
    const { post, today, advance } = setup("2026-11-28T00:30:00.000Z");
    expect(post("/demo/reset", { key: "stub", stub: { at: "2026-11-28T15:00:00.000Z" } }).status).toBe(200);
    expect(today().day.proposedSlot?.start).toBe("2026-11-28T15:00:00.000Z");
    advance(60_000);
    post("/member/slot/skip");
    advance(60_000);
    expect(today().day.skippedSlots.at(-1)).toEqual({ start: "2026-11-28T15:00:00.000Z" });
    post("/demo/reset", { key: "stub" });
    // 01:32 in Paris, before Saturday's hours: the slot is their start, 07:00 (D-244).
    expect(today().day.proposedSlot?.start).toBe("2026-11-28T06:00:00.000Z");
    expect(post("/demo/reset", { key: "stub", stub: { at: "tomorrow" } }).status).toBe(200); // not an instant: ignored, a plain reset
    expect(today().day.proposedSlot?.start).toBe("2026-11-28T06:00:00.000Z");
  });
});

describe("stub API, the low-energy hours of the week (D-053, D-223)", () => {
  it("has no lowEnergy field without the option, as before", () => {
    const { get } = setup();
    const calendar = MemberCalendar.parse(get("/member/calendar").body);
    expect(calendar.days.some((d) => "lowEnergy" in d)).toBe(false);
  });

  it("gives every day the stub's three windows with the energy slot, inside the day's window", () => {
    const { get, post } = setup();
    post("/demo/reset", { key: "stub", stub: { slotPick: "energy" } });
    const calendar = MemberCalendar.parse(get("/member/calendar").body);
    expect(calendar.days).toHaveLength(7);
    // Friday, 09:00 to 17:00: only 13:00 to 15:00 lies inside.
    expect(calendar.days[0].lowEnergy).toEqual([{ start: "2026-11-27T12:00:00.000Z", end: "2026-11-27T14:00:00.000Z" }]);
    // Saturday, 07:00 to 22:00: midnight to 08:30 clipped to 07:00, and 21:00 to midnight clipped to 22:00.
    expect(calendar.days[1].lowEnergy).toEqual([
      { start: "2026-11-28T06:00:00.000Z", end: "2026-11-28T07:30:00.000Z" },
      { start: "2026-11-28T12:00:00.000Z", end: "2026-11-28T14:00:00.000Z" },
      { start: "2026-11-28T20:00:00.000Z", end: "2026-11-28T21:00:00.000Z" },
    ]);
    for (const d of calendar.days) for (const w of d.lowEnergy ?? []) expect(w.start >= d.window.start && w.end <= d.window.end && w.start < w.end).toBe(true);
    // The busy and free times are those of the plain stub.
    const plain = MemberCalendar.parse(setup().get("/member/calendar").body);
    expect(calendar.days.map((d) => ({ day: d.day, window: d.window, busy: d.busy, free: d.free }))).toEqual(plain.days);
  });
});

describe("stub API, the circle hidden (D-053, D-224)", () => {
  const hidden = () => {
    const stub = setup();
    expect(stub.post("/demo/reset", { key: "stub", stub: { circle: false } }).status).toBe(200);
    return stub;
  };

  it("sends empty lists to the member and no circle member to the demo page", () => {
    const { today, post } = hidden();
    const t = today();
    expect(t.circle).toEqual([]);
    expect(t.demo).toEqual({ circlePageUrls: [] });
    expect((post("/demo/accounts", { key: "stub" }).body as { circle: unknown[] }).circle).toEqual([]);
  });

  it("answers 404 on the invitation and on every route of the circle", () => {
    const { get, post, today } = hidden();
    today();
    post("/member/slot/accept");
    expect(today().day.state).toBe("circle_suggested");
    expect(post("/member/circle/invite").status).toBe(404);
    expect(today().day.state).toBe("circle_suggested");
    for (const token of STUB_CIRCLE_TOKENS) {
      expect(get(`/circle/${token}`).status).toBe(404);
      for (const action of ["accept", "decline", "cheer"]) expect(post(`/circle/${token}/${action}`).status).toBe(404);
    }
  });

  it("runs a session straight from the accepted slot, with nobody joined and no boost", () => {
    const { post, today } = hidden();
    today();
    post("/member/slot/accept");
    const started = SessionStartResponse.parse(post("/member/session/start", { scorer: "standin" }).body);
    const exercise = started.exercises[0];
    const rep = { repId: crypto.randomUUID(), exerciseId: exercise.id, setIndex: 0, repIndex: 0, durationMs: 2000, measurements: {}, faults: [], metForm: true, exerciseVersion: exercise.version };
    expect(post("/member/session/sets", { sessionId: started.sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: null, reps: [rep] }).status).toBe(200);
    const card = Scorecard.parse(post("/member/session/finish", { sessionId: started.sessionId, reason: "ended_early" }).body);
    expect(card.today?.circleJoined).toBe(false);
    expect(card.today?.berries.boost).toBe(0);
    expect(card.today?.berries.total).toBe(card.today?.berries.base);
    expect(today().session?.lastCheer ?? null).toBeNull();
  });

  it("a plain reset brings the three people, the links and the routes back", () => {
    const { get, post, today } = hidden();
    post("/demo/reset", { key: "stub" });
    expect(today().circle.map((c) => c.firstName)).toEqual(["Camille", "Sofia", "Fabricio"]);
    expect(today().demo?.circlePageUrls).toHaveLength(3);
    expect(get(`/circle/${STUB_CIRCLE_TOKENS[0]}`).status).toBe(200);
  });

  it("can be combined with the energy slot", () => {
    const { post, today, get } = setup("2026-11-27T15:00:00.000Z");
    post("/demo/reset", { key: "stub", stub: { circle: false, slotPick: "energy" } });
    const t = today();
    expect(t.circle).toEqual([]);
    expect(t.day.proposedSlot?.reason).toBe("free_and_energy");
    expect(MemberCalendar.parse(get("/member/calendar").body).days[0].lowEnergy).toHaveLength(1); // a Friday: 13:00 to 15:00 only
  });
});

describe("stub API, the hours for exercise per weekday (D-064, D-244)", () => {
  it("gives Monday to Friday 09:00 to 17:00 and Saturday and Sunday 07:00 to 22:00, on the Paris clock", () => {
    const days = MemberCalendar.parse(setup().get("/member/calendar").body).days;
    const hours = (instant: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant));
    expect(days.map((d) => `${d.day} ${hours(d.window.start)}-${hours(d.window.end)}`)).toEqual([
      "2026-11-27 09:00-17:00",
      "2026-11-28 07:00-22:00",
      "2026-11-29 07:00-22:00",
      "2026-11-30 09:00-17:00",
      "2026-12-01 09:00-17:00",
      "2026-12-02 09:00-17:00",
      "2026-12-03 09:00-17:00",
    ]);
    // Busy clipped to the window: Tuesday's 17:00 to 18:00 is left out, its 08:30 to 09:30 starts at 09:00.
    expect(days[4].busy).toEqual([{ start: "2026-12-01T08:00:00.000Z", end: "2026-12-01T08:30:00.000Z" }]);
  });

  it("proposes now inside the hours, the next hours' start outside them, and keeps the missed 10:00", () => {
    expect(setup("2026-11-27T15:00:00.000Z").today().day.proposedSlot?.start).toBe("2026-11-27T15:00:00.000Z"); // Friday 16:00
    // Friday 16:55: ten minutes no longer fit before 17:00; Saturday 07:00.
    expect(setup("2026-11-27T15:55:00.000Z").today().day.proposedSlot).toEqual({ start: "2026-11-28T06:00:00.000Z", end: "2026-11-28T06:10:00.000Z" });
    // Monday 07:30: that day's 09:00.
    const monday = setup("2026-11-30T06:30:00.000Z").today();
    expect(monday.day.proposedSlot?.start).toBe("2026-11-30T08:00:00.000Z");
    expect(monday.day.skippedSlots).toEqual([{ start: "2026-11-30T09:00:00.000Z" }]);
    // Saturday 21:55: Sunday 07:00.
    expect(setup("2026-11-28T20:55:00.000Z").today().day.proposedSlot?.start).toBe("2026-11-29T06:00:00.000Z");
  });
});

describe("stub API, the missed slot no longer said (D-066, D-245)", () => {
  it("keeps the seeded missed slot in the day, and the sentence and its facts never mention it", () => {
    const { today } = setup();
    const t = today();
    expect(t.day.skippedSlots).toEqual([{ start: "2026-11-27T09:00:00.000Z" }]);
    expect(t.day.slotSentence?.text).not.toMatch(/miss/i);
    const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
    backend.handle("GET", ["member", "today"], undefined);
    const facts = Provenance.parse(backend.handle("GET", ["member", "provenance"], undefined, new URLSearchParams("subject=slot")).body).modelCall?.facts as Record<string, unknown>;
    expect(facts.skippedSlotLabel).toBeNull();
    expect(facts.proposedSlotLabel).toBe("now");
  });

  it("a later slot: 'Your next free slot is …' with its label, and 'at a time when you usually have energy' only with that reason", () => {
    const busy = setup();
    busy.post("/demo/reset", { key: "stub", stub: { busyNow: true } });
    expect(busy.today().day.slotSentence?.text).toBe("Your neck and shoulders are tight again, Jessica. Your next free slot is this afternoon at 16:45: 3 exercises, 10 minutes.");
    const late = setup("2026-11-27T15:55:00.000Z"); // Friday 16:55: Saturday 07:00
    expect(late.today().day.slotSentence?.text).toBe("Your neck and shoulders are tight again, Jessica. Your next free slot is tomorrow at 07:00: 3 exercises, 10 minutes.");
    const energy = setup();
    energy.post("/demo/reset", { key: "stub", stub: { busyNow: true, slotPick: "energy" } });
    const reason = energy.today().day.proposedSlot?.reason;
    expect(energy.today().day.slotSentence?.text).toBe(
      `Your neck and shoulders are tight again, Jessica. Your next free slot is this afternoon at 16:45${reason === "free_and_energy" ? ", at a time when you usually have energy" : ""}: 3 exercises, 10 minutes.`,
    );
  });

  it("the nudge is the everyday one, with the morning's slot missed", () => {
    const { post } = setup();
    post("/demo/reset", { key: "stub", stub: { nudge: "page" } });
    const sent = NudgeResult.parse(post("/demo/nudge", { key: "stub" }).body);
    expect(sent).toMatchObject({ kind: "daily", text: "Tufi: you're free right now. Ten minutes? https://tufi.example" });
  });
});
