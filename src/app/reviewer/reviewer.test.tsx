// Task 2.7: the routine card, the reviewer's change form, and the stub's validation routes.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberToday, ValidationRequest } from "@/contract";
import { z } from "zod";
import { localFrom } from "../(member)/routine/routineEdits";
import { RoutineStatusPill, RoutineView } from "../(member)/routine/RoutineView";
import { createStubBackend } from "../_stub/backend";
import { changeFromDraft, emptyDraft, stepReps, toggleRemoved } from "./draft";
import { ReviewerView, type ReviewerActions } from "./ReviewerView";

function setup(routine?: "drafted") {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  const get = (path: string) => backend.handle("GET", path.split("/").filter(Boolean), undefined);
  const post = (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
  if (routine) post("/demo/reset", { key: "stub", stub: { routine } });
  const today = () => MemberToday.parse(get("/member/today").body);
  const queue = () => z.array(ValidationRequest).parse(get("/reviewer/queue").body);
  return { get, post, today, queue };
}

const noop = () => {};
const on = { edit: noop, draft: noop, save: noop, cancel: noop, remove: noop, move: noop, dragStart: noop, dragEnd: noop, dropOn: noop, add: noop, pick: noop, send: noop, sendChanges: noop, traceOptIn: noop };
/** The routine page (D-237): its header's status pill and its content, as the server has the routine and with no local edit. */
const card = (routine: MemberToday["routine"]) =>
  renderToStaticMarkup(
    <>
      <RoutineStatusPill routine={routine} changes={0} />
      <RoutineView routine={routine} history={[]} files={{}} local={localFrom(routine, {})} changes={[]} editing={null} notices={{ add: false, upload: false, sendChanges: false }} busy={false} tapFailed={false} on={on} />
    </>,
  );
const REVIEW = "Personalised routine based on your Mo history. Review the exercises below and send them to Alan&#x27;s medical team for validation.";

describe("stub API, routine validation (task 2.7)", () => {
  it("starts validated in the seeded demo, with nothing in the queue", () => {
    const { today, queue } = setup();
    expect(today().routine.status).toBe("validated");
    expect(queue()).toEqual([]);
  });

  it("queues nothing before the member taps send, and one request after", () => {
    const { post, today, queue } = setup("drafted");
    expect(today().routine).toMatchObject({ status: "drafted", decidedAt: null });
    expect(queue()).toEqual([]);
    expect(post("/member/routine/send").status).toBe(200);
    expect(today().routine.status).toBe("sent");
    expect(queue().map((r) => [r.status, r.exercises.length])).toEqual([["pending", 3]]);
    expect(post("/member/routine/send").status).toBe(409);
  });

  it("approving validates the member's routine, once", () => {
    const { post, today, queue } = setup("drafted");
    post("/member/routine/send");
    const id = queue()[0].id;
    expect(post(`/reviewer/queue/${id}/approve`).status).toBe(200);
    expect(today().routine).toMatchObject({ status: "validated", decidedAt: "2026-11-27T15:00:00.000Z" });
    expect(post(`/reviewer/queue/${id}/approve`).status).toBe(409);
  });

  it("a change may remove an exercise or lower its reps, and nothing else", () => {
    const { post, today, queue } = setup("drafted");
    post("/member/routine/send");
    const id = queue()[0].id;
    const [a, b, c] = queue()[0].exercises.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets, reps: e.reps }));
    const refused = [
      { exercises: [a, b, c], note: "nothing changed" },
      { exercises: [{ ...a, reps: a.reps + 1 }, b], note: "more reps" },
      { exercises: [a, b, { exerciseId: "squat", sets: 1, reps: 3 }], note: "a new exercise" },
      { exercises: [], note: "all removed" },
      { exercises: [a, b], note: "" },
    ];
    for (const body of refused) expect(post(`/reviewer/queue/${id}/change`, body).status).toBe(422);
    expect(today().routine.status).toBe("sent");

    expect(post(`/reviewer/queue/${id}/change`, { exercises: [a, { ...b, reps: 4 }], note: "Leave the tilt for now." }).status).toBe(200);
    const routine = today().routine;
    expect(routine).toMatchObject({ status: "changed", note: "Leave the tilt for now." });
    expect(routine.exercises.map((e) => [e.exerciseId, e.reps])).toEqual([
      [a.exerciseId, 6],
      [b.exerciseId, 4],
    ]);
  });

  it("an unsent routine can still be started, and the trace setting can be switched", () => {
    const { post, today } = setup("drafted");
    today();
    expect(post("/member/trace-opt-in", { enabled: false }).status).toBe(200);
    expect(today().routine.traceOptIn).toBe(false);
    expect(post("/member/trace-opt-in", { enabled: "yes" }).status).toBe(422);
    post("/member/slot/accept");
    expect(post("/member/session/start", { scorer: "standin" }).status).toBe(200);
  });
});

describe("routine card", () => {
  it("not sent: the review text, the send button, and Not reviewed", () => {
    const html = card(setup("drafted").today().routine);
    expect(html).toContain(REVIEW);
    expect(html).toMatch(/data-testid="routine-status"[^>]*>Not reviewed</);
    expect(html).toContain('data-testid="routine-send"');
    // The trace setting moved to Settings and the session's camera step (D-075).
    expect(html).not.toContain("Keep the skeleton trace of flagged reps");
  });

  it("sent: waiting, and no send button", () => {
    const s = setup("drafted");
    s.post("/member/routine/send");
    const html = card(s.today().routine);
    expect(html).toMatch(/data-testid="routine-status"[^>]*>Sent to Alan&#x27;s medical team, waiting</);
    expect(html).not.toContain('data-testid="routine-send"');
    expect(html).not.toContain(REVIEW);
  });

  it("validated and changed: who, when, and the note", () => {
    const s = setup("drafted");
    s.post("/member/routine/send");
    const request = s.queue()[0];
    const kept = request.exercises.slice(0, 2).map((e) => ({ exerciseId: e.exerciseId, sets: e.sets, reps: e.reps }));
    s.post(`/reviewer/queue/${request.id}/change`, { exercises: kept, note: "Leave the tilt for now." });
    const html = card(s.today().routine);
    expect(html).toMatch(/data-testid="routine-status"[^>]*>Changed by Alan&#x27;s medical team, 16:00</);
    expect(html).toContain("Note from Alan&#x27;s medical team: Leave the tilt for now.");
    expect(html).not.toContain("Side tilt");
    expect(card(setup().today().routine)).toMatch(/data-testid="routine-status"[^>]*>Validated by Alan</);
  });
});

describe("the reviewer's change form", () => {
  const s = setup("drafted");
  s.post("/member/routine/send");
  const request = s.queue()[0];
  const [a, b, c] = request.exercises.map((e) => e.exerciseId);

  it("cannot be sent without a change and a note", () => {
    expect(changeFromDraft(request, emptyDraft)).toBeNull();
    expect(changeFromDraft(request, { ...emptyDraft, note: "a note alone" })).toBeNull();
    expect(changeFromDraft(request, stepReps(request, emptyDraft, a, -1))).toBeNull();
  });

  it("lowers reps, never below 1 and never above what was sent", () => {
    let draft = emptyDraft;
    for (let i = 0; i < 20; i++) draft = stepReps(request, draft, a, -1);
    expect(draft.exercises[a]).toBe(1);
    for (let i = 0; i < 20; i++) draft = stepReps(request, draft, a, 1);
    expect(draft.exercises[a]).toBe(6);
    expect(changeFromDraft(request, { ...draft, note: "back to the start" })).toBeNull();
  });

  it("removes an exercise, but not all of them", () => {
    let draft = { ...toggleRemoved(request, stepReps(request, stepReps(request, emptyDraft, b, -1), b, -1), c), note: " Leave the tilt for now. " };
    expect(changeFromDraft(request, draft)).toEqual({
      exercises: [
        { exerciseId: a, sets: 1, reps: 6 },
        { exerciseId: b, sets: 1, reps: 4 },
      ],
      note: "Leave the tilt for now.",
    });
    draft = toggleRemoved(request, toggleRemoved(request, draft, a), b);
    expect(changeFromDraft(request, draft)).toBeNull();
    // What the form builds is accepted by the server.
    const change = changeFromDraft(request, { ...toggleRemoved(request, emptyDraft, c), note: "Leave the tilt for now." });
    expect(s.post(`/reviewer/queue/${request.id}/change`, change).status).toBe(200);
  });

  it("the page shows the request with approve and change, and says when the queue is empty", () => {
    const actions: ReviewerActions = { onApprove: () => {}, onStep: () => {}, onToggleRemoved: () => {}, onNote: () => {}, onSendChange: () => {} };
    const html = renderToStaticMarkup(<ReviewerView queue={[request]} drafts={{}} busy={false} tapFailed={false} actions={actions} />);
    expect(html).toContain("Waiting for review");
    expect(html).toContain('data-testid="approve"');
    expect(html).toMatch(/data-testid="send-change"[^>]*disabled=""|disabled=""[^>]*data-testid="send-change"/);
    expect(renderToStaticMarkup(<ReviewerView queue={[]} drafts={{}} busy={false} tapFailed={false} actions={actions} />)).toContain("Nothing to review.");
  });
});
