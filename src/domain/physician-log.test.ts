import { describe, expect, it } from "vitest";
import { PhysicianLog } from "@/contract";
import { physicianLog } from "./physician-log";
import { goodRep, shrugRep, testExercises, testRoutine } from "./testing/exercises";

const rep = (id: string, exerciseId: string, measurements: Record<string, number>, hasTrace = false) => ({ id, exerciseId, measurements, hasTrace });
const routine = { exercises: testRoutine, status: "validated" as const, validatedBy: "Claire" };

describe("the log for a physician", () => {
  const days = [
    { day: "2026-11-26", isSample: true, reps: [] },
    {
      day: "2026-11-28",
      isSample: false,
      reps: [
        rep("00000000-0000-4000-8000-000000000001", "lateral-raise", goodRep),
        rep("00000000-0000-4000-8000-000000000002", "lateral-raise", shrugRep, true),
        rep("00000000-0000-4000-8000-000000000003", "lateral-raise", { ...shrugRep, shrugRatio: 0.4 }, true),
        rep("00000000-0000-4000-8000-000000000004", "side-tilt", { ...goodRep, peakAngle: 60 }),
      ],
    },
  ];
  const log = physicianLog({ routine, days, exercises: testExercises, traceOptIn: true });

  it("fits the contract and states the routine and who validated it", () => {
    expect(PhysicianLog.safeParse(log).success).toBe(true);
    expect(log.routine).toEqual({ exercises: testRoutine, status: "validated", validatedBy: "Claire" });
  });

  it("lists sessions done and missed, with the sample-data label", () => {
    expect(log.days.map((d) => [d.day, d.isSample, d.done])).toEqual([
      ["2026-11-26", true, false],
      ["2026-11-28", false, true],
    ]);
  });

  it("per exercise: reps detected, reps that met the form, the faults and how far off each was on average", () => {
    const [lateral, pullApart, tilt] = log.days[1].exercises;
    expect(lateral).toMatchObject({ exerciseId: "lateral-raise", detected: 3, metForm: 1, target: 6 });
    expect(lateral.faults).toHaveLength(1);
    expect(lateral.faults[0]).toMatchObject({ checkpointId: "shrug", count: 2 });
    expect(lateral.faults[0].meanOffBy).toBeCloseTo((0.15 + 0.25) / 2);
    expect(pullApart).toEqual({ exerciseId: "band-pull-apart", detected: 0, metForm: 0, target: 6, faults: [] });
    expect(tilt.faults).toEqual([{ checkpointId: "range", count: 1, meanOffBy: 20 }]);
  });

  it("links to flagged reps only when the member opted in, and only those with a trace", () => {
    expect(log.flaggedRepIds).toEqual(["00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"]);
    expect(physicianLog({ routine, days, exercises: testExercises, traceOptIn: false }).flaggedRepIds).toEqual([]);
  });

  it("contains no sentence: every string in it is an id, a day, a status or a name", () => {
    const strings: string[] = [];
    JSON.stringify(log, (_key, value) => {
      if (typeof value === "string") strings.push(value);
      return value;
    });
    for (const text of strings) expect(text).not.toMatch(/\s\S+\s/);
  });
});
