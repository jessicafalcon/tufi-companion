// D-210: the scorecard reads again a few times while the comparison is the template, and then stops.
// The clock is the test's: fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Scorecard } from "@/contract";
import { COMPARISON_REREAD_WAITS_MS, comparisonIsTemplate } from "../(member)/scorecard/useScorecard";
import { startReading } from "./reading";

const card = (source: "template" | "model" | null): Scorecard => ({
  today: { totals: [], berries: { showedUp: 10, form: 66, finished: 20, base: 96, boost: 10, total: 106, rewarded: true }, circleJoined: true },
  earlierDays: [],
  berryBalance: 260,
  comparison: source && { text: `written by the ${source}`, source, callId: null },
  physicianLogReady: true,
  physicianLogSentAt: null,
});

/** Starts reading a scorecard whose nth read (from 1) answers with `answers(n)`, and records when each read happened. */
function reading(answers: (n: number) => Scorecard | Error) {
  const readsAt: number[] = [];
  const shown: (string | null)[] = [];
  const stop = startReading<Scorecard>({
    name: "the scorecard",
    load: async () => {
      readsAt.push(Date.now() / 1000);
      const answer = answers(readsAt.length);
      if (answer instanceof Error) throw answer;
      return answer;
    },
    onData: (value) => shown.push(value.comparison?.text ?? null),
    followUp: { wanted: comparisonIsTemplate, delaysMs: COMPARISON_REREAD_WAITS_MS },
  });
  return { readsAt, shown, stop };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("reading the scorecard again for the model's sentence (D-210)", () => {
  it("template, then model: the new text is shown and the reads stop", async () => {
    const r = reading((n) => card(n >= 3 ? "model" : "template"));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(r.readsAt).toEqual([0, 6, 9]);
    expect(r.shown).toEqual(["written by the template", "written by the template", "written by the model"]);
  });

  it("template that stays template: four further reads at 6, 9, 29 and 32 seconds, then none", async () => {
    const r = reading(() => card("template"));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(r.readsAt).toEqual([0, 6, 9, 29, 32]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("model at first: no further read", async () => {
    const r = reading(() => card("model"));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(r.readsAt).toEqual([0]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("no comparison at all (no session yet): no further read", async () => {
    const r = reading(() => card(null));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(r.readsAt).toEqual([0]);
  });

  it("the model's sentence on the last read is still shown", async () => {
    const r = reading((n) => card(n >= 5 ? "model" : "template"));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(r.readsAt).toEqual([0, 6, 9, 29, 32]);
    expect(r.shown.at(-1)).toBe("written by the model");
  });

  it("a further read that fails is not repeated: the next one in the list is the next try, and the count stays four", async () => {
    const r = reading((n) => (n === 2 || n === 4 ? new Error("connection dropped") : card("template")));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(r.readsAt).toEqual([0, 6, 9, 29, 32]);
    expect(r.shown).toHaveLength(3);
  });

  it("a first read that fails is tried again every second, as before, and the further reads count from the first answer", async () => {
    const r = reading((n) => (n <= 2 ? new Error("connection dropped") : card("template")));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(r.readsAt).toEqual([0, 1, 2, 8, 11, 31, 34]);
  });

  it("stopping (leaving the screen) cancels the reads still to come", async () => {
    const r = reading(() => card("template"));
    await vi.advanceTimersByTimeAsync(7000);
    r.stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(r.readsAt).toEqual([0, 6]);
  });

  it("fits the backend's waits: a read after 5 s and one after 20 s more, each followed by a read that collects", () => {
    const [a, b, c, d] = COMPARISON_REREAD_WAITS_MS;
    expect(a).toBeGreaterThan(5000);
    expect(b).toBeGreaterThanOrEqual(2000); // a call is cut off at 2 s
    expect(c).toBeGreaterThanOrEqual(20000); // the second failure is logged no later than the collecting read
    expect(d).toBeGreaterThanOrEqual(2000);
  });
});
