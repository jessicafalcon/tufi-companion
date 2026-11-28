import { describe, expect, it } from "vitest";
import { BerryBreakdown, BerryRules, type ExerciseTotal } from "@/contract";
import berryRulesFile from "../../data/berry-rules.json";
import { balance, berries, missedDay, nextSessionRewarded } from "./berries";

// The real values, from the data file.
const rules = BerryRules.parse(berryRulesFile);

/** Three exercises of six reps. `metForm` and `detected` are given per exercise. */
const totals = (metForm: number[], detected: number[] = [6, 6, 6]): ExerciseTotal[] =>
  ["lateral-raise", "band-pull-apart", "side-tilt"].map((exerciseId, i) => ({ exerciseId, detected: detected[i], metForm: metForm[i], target: 6 }));

describe("the berry rule, with the values of data/berry-rules.json", () => {
  it("the data file holds the brief's values", () => {
    expect(rules).toMatchObject({ showedUp: 10, formMax: 70, finished: 20, cap: 100, circleBoost: 0.1, rewardedSessionsPerDay: 1 });
  });

  it("worked example: three bad reps redone still earn 100, or 110 with the circle", () => {
    const breakdown = berries(rules, { totals: totals([6, 6, 6], [6, 7, 8]), circleJoined: true, rewarded: true });
    expect(breakdown).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: 10, total: 110, rewarded: true });
    expect(BerryBreakdown.safeParse(breakdown).success).toBe(true);
  });

  it("one bad rep redone still earns the full reward", () => {
    expect(berries(rules, { totals: totals([6, 6, 6], [7, 6, 6]), circleJoined: true, rewarded: true })).toEqual({
      showedUp: 10, form: 70, finished: 20, base: 100, boost: 10, total: 110, rewarded: true,
    });
  });

  it("both sessions without the circle earn 100", () => {
    expect(berries(rules, { totals: totals([6, 6, 6], [6, 7, 8]), circleJoined: false, rewarded: true })).toMatchObject({ base: 100, boost: 0, total: 100 });
    expect(berries(rules, { totals: totals([6, 6, 6], [7, 6, 6]), circleJoined: false, rewarded: true })).toMatchObject({ base: 100, boost: 0, total: 100 });
  });

  it("a session ended early, 8 met the form of 10 detected for a target of 18, gives 41", () => {
    // 10 + round(70 × 8 / 18) = 10 + 31; not finished.
    const early = berries(rules, { totals: totals([6, 2, 0], [6, 4, 0]), circleJoined: false, rewarded: true });
    expect(early).toEqual({ showedUp: 10, form: 31, finished: 0, base: 41, boost: 0, total: 41, rewarded: true });
  });

  it("a missed day gives 0", () => {
    expect(missedDay().total).toBe(0);
    // And so does a session in which no rep was detected, even with the circle.
    expect(berries(rules, { totals: totals([0, 0, 0], [0, 0, 0]), circleJoined: true, rewarded: true })).toEqual({
      showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 0, rewarded: true,
    });
  });

  it("a perfect session is capped at 100 before the boost, and 110 with it", () => {
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: false, rewarded: true }).total).toBe(100);
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: true, rewarded: true })).toMatchObject({ base: 100, boost: 10, total: 110 });
  });

  it("a short session still earns the 10 for showing up, and no 'finished'", () => {
    const one = berries(rules, { totals: totals([1, 0, 0], [1, 0, 0]), circleJoined: false, rewarded: true });
    expect(one).toMatchObject({ showedUp: 10, form: 4, finished: 0, total: 14 });
    const noForm = berries(rules, { totals: totals([0, 0, 0], [2, 0, 0]), circleJoined: false, rewarded: true });
    expect(noForm.total).toBe(10);
  });

  it("'finished' needs the reps that met the form to reach the target on every exercise (D-051)", () => {
    // Detected at the target everywhere, but fewer met the form: not finished.
    expect(berries(rules, { totals: totals([0, 0, 0], [6, 6, 6]), circleJoined: false, rewarded: true })).toMatchObject({ form: 0, finished: 0, total: 10 });
    expect(berries(rules, { totals: totals([6, 5, 4], [6, 6, 6]), circleJoined: true, rewarded: true })).toEqual({
      showedUp: 10, form: 58, finished: 0, base: 68, boost: 7, total: 75, rewarded: true,
    });
    expect(berries(rules, { totals: totals([6, 6, 5], [6, 6, 6]), circleJoined: false, rewarded: true }).finished).toBe(0);
    // One exercise short of its target is not finished either.
    expect(berries(rules, { totals: totals([6, 6, 5], [6, 6, 5]), circleJoined: false, rewarded: true }).finished).toBe(0);
    // Every exercise at its target of reps that met the form is, whatever else was attempted.
    expect(berries(rules, { totals: totals([6, 6, 6], [9, 6, 6]), circleJoined: false, rewarded: true }).finished).toBe(20);
  });

  it("a rep that did not meet the form never lowers the reward", () => {
    const clean = berries(rules, { totals: totals([6, 6, 6], [6, 6, 6]), circleJoined: false, rewarded: true });
    const redone = berries(rules, { totals: totals([6, 6, 6], [7, 6, 6]), circleJoined: false, rewarded: true });
    expect(clean.form).toBe(70);
    expect(redone.form).toBe(70);
  });

  it("reps beyond an exercise's target never raise the form share", () => {
    const asked = berries(rules, { totals: totals([6, 6, 3], [6, 6, 6]), circleJoined: false, rewarded: true });
    const more = berries(rules, { totals: totals([9, 6, 3], [9, 6, 6]), circleJoined: false, rewarded: true });
    // Extra attempts neither earn berries nor lower the reward for good reps.
    expect(asked.form).toBe(58);
    expect(more.form).toBe(58);
  });

  it("rounds to the nearest whole berry at each step", () => {
    // Good reps are divided by the target; the circle bonus is rounded afterwards.
    expect(berries(rules, { totals: totals([6, 5, 4]), circleJoined: true, rewarded: true }).form).toBe(58);
    expect(berries(rules, { totals: totals([6, 6, 6], [7, 6, 6]), circleJoined: true, rewarded: true })).toMatchObject({ form: 70, total: 110 });
    // 70 × 16 / 18 = 62.2 gives 62; 70 × 17 / 18 = 66.1 gives 66; 70 × 5 / 18 = 19.4 gives 19; 70 × 8 / 18 = 31.1 gives 31.
    expect(berries(rules, { totals: totals([6, 5, 5]), circleJoined: false, rewarded: true }).form).toBe(62);
    expect(berries(rules, { totals: totals([6, 6, 5]), circleJoined: false, rewarded: true }).form).toBe(66);
    expect(berries(rules, { totals: totals([5, 0, 0]), circleJoined: false, rewarded: true }).form).toBe(19);
    expect(berries(rules, { totals: totals([6, 2, 0], [6, 4, 0]), circleJoined: false, rewarded: true }).form).toBe(31);
  });

  it("the seed's sample days: 11 and 13 of 18, sets ended early, give 53 and 61", () => {
    expect(berries(rules, { totals: totals([4, 4, 3]), circleJoined: false, rewarded: true })).toMatchObject({ form: 43, finished: 0, total: 53 });
    expect(berries(rules, { totals: totals([5, 4, 4]), circleJoined: false, rewarded: true })).toMatchObject({ form: 51, finished: 0, total: 61 });
  });

  it("a further session the same day earns 0 on every line", () => {
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: true, rewarded: false })).toEqual({
      showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 0, rewarded: false,
    });
  });

  it("only a session that showed up uses the day's rewarded session (D-121)", () => {
    const zeroReps = { showedUp: false };
    const withReps = { showedUp: true };
    expect(nextSessionRewarded(rules, [])).toBe(true);
    expect(nextSessionRewarded(rules, [zeroReps])).toBe(true);
    expect(nextSessionRewarded(rules, [zeroReps, zeroReps])).toBe(true);
    expect(nextSessionRewarded(rules, [withReps])).toBe(false);
    expect(nextSessionRewarded(rules, [zeroReps, withReps])).toBe(false);
    // The number of rewarded sessions a day is data.
    expect(nextSessionRewarded({ rewardedSessionsPerDay: 2 }, [withReps])).toBe(true);
    expect(nextSessionRewarded({ rewardedSessionsPerDay: 2 }, [withReps, zeroReps, withReps])).toBe(false);
  });

  it("the values are data: other values give other berries", () => {
    const generous = { ...rules, showedUp: 20, circleBoost: 0.2 };
    // 20 + 60 + 20 = 100, then 120.
    expect(berries(generous, { totals: totals([6, 6, 6], [6, 7, 8]), circleJoined: true, rewarded: true })).toMatchObject({ base: 100, total: 120 });
    // 20 + 31 = 51, then 61.2 gives 61.
    expect(berries(generous, { totals: totals([6, 2, 0], [6, 4, 0]), circleJoined: true, rewarded: true })).toMatchObject({ base: 51, total: 61 });
  });
});

describe("the ledger", () => {
  it("adds up what was awarded", () => {
    const entry = (day: string, n: number) => ({ day, sessionId: day, berries: n, ruleVersion: "berries-1@00000000", isSample: false });
    expect(balance([entry("2026-11-26", 88), entry("2026-11-27", 0), entry("2026-11-28", 97)])).toBe(185);
    expect(balance([])).toBe(0);
  });
});


describe("a session the member opened themselves (D-249)", () => {
  it("earns the normal reward through Tufi's link, and when nothing says how it was opened", () => {
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: false, rewarded: true, openedByMember: false })).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: 0, total: 100, rewarded: true });
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: false, rewarded: true })).not.toHaveProperty("openedByMemberBonus");
  });
  it("doubles the reward after the circle bonus", () => {
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: false, rewarded: true, openedByMember: true })).toMatchObject({ base: 100, boost: 100, openedByMemberBonus: 100, total: 200 });
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: true, rewarded: true, openedByMember: true })).toMatchObject({ base: 100, boost: 120, openedByMemberBonus: 110, total: 220 });
    expect(berries(rules, { totals: totals([1, 0, 0], [1, 0, 0]), circleJoined: false, rewarded: true, openedByMember: true }).total).toBe(28);
  });
  it("keeps empty and further sessions at zero, and reads the multiplier from data", () => {
    for (const rewarded of [true, false]) expect(berries(rules, { totals: totals([0, 0, 0], [0, 0, 0]), circleJoined: true, rewarded, openedByMember: true }).total).toBe(0);
    expect(berries(rules, { totals: totals([6, 6, 6]), circleJoined: true, rewarded: false, openedByMember: true }).total).toBe(0);
    expect(berries({ ...rules, openedByMemberMultiplier: 3 }, { totals: totals([6, 6, 6]), circleJoined: false, rewarded: true, openedByMember: true }).total).toBe(300);
  });
});
