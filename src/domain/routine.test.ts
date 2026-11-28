import { describe, expect, it } from "vitest";
import database from "../../data/exercise-database.json";
import { checkReviewerChange, draftRoutine } from "./routine";

const routine = [
  { exerciseId: "shoulder-band-lateral-raise", sets: 1, reps: 6 },
  { exerciseId: "shoulder-band-pull-apart", sets: 1, reps: 6 },
  { exerciseId: "neck-side-tilt", sets: 1, reps: 6 },
];

describe("drafting a routine from the history, with the real exercise database", () => {
  it("tight neck and tight shoulders give the three locked exercises", () => {
    expect(draftRoutine(["neck", "shoulder"], database)).toEqual(routine);
  });
  it("one ache gives only its exercises, and no ache gives none", () => {
    expect(draftRoutine(["neck"], database).map((e) => e.exerciseId)).toEqual(["neck-side-tilt"]);
    expect(draftRoutine(["shoulder", "shoulder"], database).map((e) => e.exerciseId)).toEqual(["shoulder-band-lateral-raise", "shoulder-band-pull-apart"]);
    expect(draftRoutine([], database)).toEqual([]);
  });
});

describe("a reviewer's change", () => {
  const lowered = routine.map((e) => (e.exerciseId === "neck-side-tilt" ? { ...e, reps: 4 } : e));
  it("may remove an exercise, lower reps, or both", () => {
    expect(checkReviewerChange(routine, routine.slice(0, 2))).toEqual({ ok: true });
    expect(checkReviewerChange(routine, lowered)).toEqual({ ok: true });
    expect(checkReviewerChange(routine, lowered.slice(1))).toEqual({ ok: true });
  });
  it("may not add an exercise, raise reps, change sets, repeat one, remove all, or change nothing", () => {
    const reason = (proposed: typeof routine) => {
      const verdict = checkReviewerChange(routine, proposed);
      return verdict.ok ? "allowed" : verdict.reason;
    };
    expect(reason([...routine, { exerciseId: "neck-head-turn", sets: 1, reps: 3 }])).toMatch(/not add one/);
    expect(reason(routine.map((e) => ({ ...e, reps: 8 })))).toMatch(/not raised/);
    expect(reason(routine.map((e) => ({ ...e, sets: 2, reps: 3 })))).toMatch(/sets/);
    expect(reason([routine[0], routine[0]])).toMatch(/twice/);
    expect(reason([])).toMatch(/at least one/);
    expect(reason(routine)).toMatch(/Approve it instead/);
  });
});
