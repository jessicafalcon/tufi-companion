// The replay: logged facts through a chosen provider, compared with what was logged.
import { describe, expect, it } from "vitest";
import { outputCheck } from "./check-config";
import { factsHash } from "./facts-hash";
import { createInterpreter } from "./interpret";
import { formatReplay, replay } from "./replay";
import { memoryStore } from "./store";
import { demoComparisonFacts, demoSlotFacts, scriptedProvider } from "./testing/fakes";

const clock = { now: () => "2026-11-28T15:05:30.000Z" };

describe("replaying logged facts through a provider", () => {
  it("runs each logged call's facts through the provider and reports both outputs with the check's verdict", async () => {
    // What the log holds: one sentence that passed, one that was rejected.
    const store = memoryStore();
    const first = scriptedProvider((task) => (task === "slot_sentence" ? { text: "You are free now, Nicolas: 3 exercises, 10 minutes." } : { sentences: ["Today 15 of 18 reps met the form, which is 83%.", "Yesterday it was 13 of 18."] }));
    const logged = createInterpreter({ provider: first, store, clock, check: outputCheck() });
    await logged.interpret("slot_sentence", demoSlotFacts);
    await logged.interpret("day_comparison", demoComparisonFacts);

    // Another provider, asked the same facts.
    const other = scriptedProvider((task) => (task === "slot_sentence" ? { text: "Nicolas, you have 10 minutes now for 3 exercises, and Jessica is waiting." } : { sentences: ["Today 15 of 18 reps met the form.", "Yesterday, in the sample data, it was 13 of 18."] }), "recorded");
    const lines = await replay(store.calls, other, outputCheck());

    expect(lines.map((l) => [l.task, l.logged.passed, l.replayed.passed, l.replayed.reason])).toEqual([
      ["slot_sentence", true, false, 'the name "Jessica" is not in the facts'],
      ["day_comparison", false, true, null],
    ]);
    expect(lines[0].factsHash).toBe(factsHash("slot_sentence", demoSlotFacts));
    expect(lines[1].logged.reason).toBe('the number "83%" is not in the facts');
    expect(other.calls).toHaveLength(2);
    // Nothing is written: the log still holds the two original calls.
    expect(store.calls).toHaveLength(2);

    const printed = formatReplay(lines);
    expect(printed).toContain("LOGGED: anthropic scripted-test-model");
    expect(printed).toContain("NOW: recorded scripted-test-model");
    expect(printed).toMatch(/You are free now, Nicolas: 3 exercises, 10 minutes\.\s+\|\s+Nicolas, you have 10 minutes now for 3 exercises, and/);
    expect(printed).toContain("2 logged call(s) replayed. 1 passed the check now; 1 would show the template. Nothing was written to the database.");
  });

  it("a provider that fails or is slow shows as rejected, with the reason", async () => {
    const store = memoryStore();
    await createInterpreter({ provider: scriptedProvider(() => ({ text: "You are free now, Nicolas." })), store, clock, check: outputCheck() }).interpret("slot_sentence", demoSlotFacts);
    const [down] = await replay(store.calls, scriptedProvider(() => { throw new Error("down"); }), outputCheck());
    expect(down.replayed).toMatchObject({ passed: false, output: null, reason: "call failed: Error" });
    const [slow] = await replay(store.calls, scriptedProvider(() => new Promise(() => {})), outputCheck(), 20);
    expect(slow.replayed).toMatchObject({ passed: false, reason: "slower than 20 ms" });
  });
});
