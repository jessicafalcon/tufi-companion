import { describe, expect, it } from "vitest";
import { Exercise } from "@/contract";
import lateralRaise from "../../data/exercises/shoulder-band-lateral-raise.json";
import pullApart from "../../data/exercises/shoulder-band-pull-apart.json";
import sideTilt from "../../data/exercises/neck-side-tilt.json";
import { checkpointCue, judgeRep, judgeStoredRep } from "./judge";
import { measurementsFor } from "./seed";
import { goodRep, shrugRep, testExercises, testRoutine } from "./testing/exercises";
import { exerciseTotals, sumTotals } from "./totals";

const exercise = testExercises["lateral-raise"];

describe("judging a rep", () => {
  it("a rep within every threshold met the form", () => {
    expect(judgeRep(goodRep, exercise)).toEqual({ faults: [], metForm: true, notMeasured: [] });
  });

  it("a 'max' checkpoint faults above the threshold plus the margin, and says how far off", () => {
    const { faults, metForm } = judgeRep(shrugRep, exercise);
    expect(metForm).toBe(false);
    expect(faults).toHaveLength(1);
    expect(faults[0]).toMatchObject({ checkpointId: "shrug", value: 0.3, threshold: 0.15 });
    expect(faults[0].offBy).toBeCloseTo(0.15);
  });

  it("a 'min' checkpoint faults below the threshold minus the margin", () => {
    const { faults } = judgeRep({ ...goodRep, peakAngle: 70 }, exercise);
    expect(faults).toEqual([{ checkpointId: "range", value: 70, threshold: 80, offBy: 10 }]);
  });

  it("inside the margin is not a fault; just past it is", () => {
    expect(judgeRep({ ...goodRep, shrugRatio: 0.165 }, exercise).metForm).toBe(true);
    expect(judgeRep({ ...goodRep, peakAngle: 75 }, exercise).metForm).toBe(true);
    expect(judgeRep({ ...goodRep, shrugRatio: 0.175 }, exercise).metForm).toBe(false);
    expect(judgeRep({ ...goodRep, peakAngle: 74.9 }, exercise).metForm).toBe(false);
  });

  it("lists several faults by priority: shrug, then range, then tempo", () => {
    const { faults } = judgeRep({ seconds: 0.5, peakAngle: 40, shrugRatio: 0.4 }, exercise);
    expect(faults.map((f) => f.checkpointId)).toEqual(["shrug", "range", "tempo"]);
  });

  it("does not judge a checkpoint whose measure is missing, and says so", () => {
    expect(judgeRep({ shrugRatio: 0.05 }, exercise)).toEqual({ faults: [], metForm: true, notMeasured: ["range", "tempo"] });
  });

  it("a changed threshold re-judges the same measurements", () => {
    const stricter = { checkpoints: exercise.checkpoints.map((c) => (c.id === "range" ? { ...c, threshold: 100 } : c)) };
    expect(judgeRep(goodRep, exercise).metForm).toBe(true);
    expect(judgeRep(goodRep, stricter).metForm).toBe(false);
  });
});

describe("the server's judgement of a stored rep (D-122)", () => {
  it("a rep with no measurement at all did not meet the form, and has no fault to name", () => {
    expect(judgeStoredRep({}, exercise)).toEqual({ faults: [], metForm: false, notMeasured: ["shrug", "range", "tempo"] });
    // The function the browser shares is unchanged: it does not judge what was not measured.
    expect(judgeRep({}, exercise).metForm).toBe(true);
  });

  it("a rep that has some measurements is judged as before: a checkpoint whose measure is missing is not a fault", () => {
    expect(judgeStoredRep({ shrugRatio: 0.05 }, exercise)).toEqual(judgeRep({ shrugRatio: 0.05 }, exercise));
    expect(judgeStoredRep({ shrugRatio: 0.05 }, exercise).metForm).toBe(true);
    // A camera rep always carries its signal's peak and the frame rate, also when no checkpoint was measured.
    expect(judgeStoredRep({ headTiltAbsDegPeak: 31, fps: 30 }, exercise).metForm).toBe(true);
    expect(judgeStoredRep(goodRep, exercise)).toEqual(judgeRep(goodRep, exercise));
    expect(judgeStoredRep(shrugRep, exercise)).toEqual(judgeRep(shrugRep, exercise));
  });

  it("the stand-in's and the seed's reps for the three real exercise files are judged as before", () => {
    for (const file of [lateralRaise, pullApart, sideTilt]) {
      const real = Exercise.parse(file);
      // The stand-in scorer and the seed build a good rep on every checkpoint's threshold, and a faulty one past the first.
      const good = measurementsFor(real, "good");
      const faulty = measurementsFor(real, "faulty");
      expect(Object.keys(good).length).toBeGreaterThan(0);
      expect(judgeStoredRep(good, real)).toEqual({ faults: [], metForm: true, notMeasured: [] });
      expect(judgeStoredRep(faulty, real).metForm).toBe(false);
      expect(judgeStoredRep(faulty, real)).toEqual(judgeRep(faulty, real));
    }
  });
});

describe("totals per exercise", () => {
  const rep = (exerciseId: string, measurements: Record<string, number> = goodRep) => ({ exerciseId, measurements });

  it("gives the three counts for each exercise of the routine, in order", () => {
    const reps = [
      ...Array.from({ length: 6 }, () => rep("lateral-raise")),
      ...Array.from({ length: 4 }, () => rep("band-pull-apart")),
      rep("band-pull-apart", shrugRep),
      rep("band-pull-apart", shrugRep),
      rep("side-tilt"),
    ];
    expect(exerciseTotals(testRoutine, reps, testExercises)).toEqual([
      { exerciseId: "lateral-raise", detected: 6, metForm: 6, target: 6 },
      { exerciseId: "band-pull-apart", detected: 6, metForm: 4, target: 6 },
      { exerciseId: "side-tilt", detected: 1, metForm: 1, target: 6 },
    ]);
  });

  it("reps with no measurements are detected and none of them met the form (D-122)", () => {
    const empty = testRoutine.flatMap(({ exerciseId }) => Array.from({ length: 6 }, () => rep(exerciseId, {})));
    expect(sumTotals(exerciseTotals(testRoutine, empty, testExercises))).toEqual({ detected: 18, metForm: 0, target: 18 });
  });

  it("no reps gives zeros and the targets", () => {
    const totals = exerciseTotals(testRoutine, [], testExercises);
    expect(sumTotals(totals)).toEqual({ detected: 0, metForm: 0, target: 18 });
  });

  it("the target follows the routine: sets times reps, lowered when the reviewer lowers it", () => {
    const totals = exerciseTotals([{ exerciseId: "side-tilt", sets: 2, reps: 4 }], [], testExercises);
    expect(totals).toEqual([{ exerciseId: "side-tilt", detected: 0, metForm: 0, target: 8 }]);
  });

  it("does not count a rep of an exercise outside the routine", () => {
    const totals = exerciseTotals([testRoutine[0]], [rep("lateral-raise"), rep("side-tilt")], testExercises);
    expect(sumTotals(totals)).toEqual({ detected: 1, metForm: 1, target: 6 });
  });
});

describe("a checkpoint's cue (D-051)", () => {
  it("is the checkpoint's cue text from the exercise file, and absent when the file or the checkpoint is not there", () => {
    const file = Exercise.parse(pullApart);
    const shrug = file.checkpoints.find((c) => c.id === "shrug")!;
    expect(checkpointCue(file, "shrug")).toBe(shrug.cue.text);
    expect(checkpointCue(file, "a-checkpoint-that-was-removed")).toBeUndefined();
    expect(checkpointCue(undefined, "shrug")).toBeUndefined();
  });
});
