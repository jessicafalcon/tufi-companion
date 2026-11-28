// The wrapper, with scripted providers and an in-memory log. No live model call, no database.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Sentence, type SlotFacts } from "@/contract";
import { canonicalJson, factsHash } from "./facts-hash";
import { createInterpreter, schemaOnlyCheck } from "./interpret";
import type { Provider } from "./provider";
import { recordedProvider } from "./providers/recorded";
import { memoryStore, type StoredCall } from "./store";
import { templateSentence } from "./templates";
import { demoComparisonFacts, demoSlotFacts, hangingProvider, scriptedProvider } from "./testing/fakes";

const clock = { now: () => "2026-11-28T15:05:30.000Z" };
const modelText = "You are free now, Nicolas: 3 exercises, 10 minutes for that tight neck and shoulders.";
const setup = <P extends Provider = ReturnType<typeof scriptedProvider>>(provider: P = scriptedProvider(() => ({ text: modelText })) as unknown as P, timeoutMs = 50) => {
  const store = memoryStore();
  return { store, provider, ...createInterpreter({ provider, store, clock, check: schemaOnlyCheck, timeoutMs }) };
};

describe("the facts hash", () => {
  it("is the same whatever the order of the keys, and different for different facts or tasks", () => {
    const reordered = { validated: true, minutes: 10, exerciseCount: 3, proposedSlotLabel: "now", skippedSlotLabel: "this morning at 10:00", aches: demoSlotFacts.aches.map((a) => ({ reportedDayLabel: a.reportedDayLabel, ache: a.ache })), memberFirstName: "Nicolas" };
    expect(canonicalJson(reordered)).toBe(canonicalJson(demoSlotFacts));
    expect(factsHash("slot_sentence", reordered)).toBe(factsHash("slot_sentence", demoSlotFacts));
    expect(factsHash("slot_sentence", { ...demoSlotFacts, minutes: 12 })).not.toBe(factsHash("slot_sentence", demoSlotFacts));
    expect(factsHash("day_comparison", demoSlotFacts)).not.toBe(factsHash("slot_sentence", demoSlotFacts));
  });
});

/** The key every sentence had before D-066: the task and the facts, with no version. */
const keyBeforeD066 = (task: string, facts: unknown) => createHash("sha256").update(`${task}\n${canonicalJson(facts)}`).digest("hex");

describe("a sentence stored before D-066 (D-140)", () => {
  // The stage's facts after D-066: nothing skipped, free now, with energy. An earlier live call may have stored
  // a sentence for these very facts, in the older wording.
  const stage: SlotFacts = { ...demoSlotFacts, skippedSlotLabel: null, energy: true };
  const stored = (hash: string): StoredCall => ({
    id: "11111111-1111-4111-8111-111111111111", task: "slot_sentence", factsHash: hash, provider: "anthropic", model: "claude-haiku-5-5", facts: stage,
    output: "Nicolas, you are free now, at a time when you usually have energy: 3 exercises, 10 minutes.", checkPassed: true, checkReason: null, usedTemplate: false, latencyMs: 900,
    createdAt: "2026-11-28T09:00:00.000Z",
  });

  it("the slot sentence's key carries its wording's version; the comparison's key is the one it had", () => {
    expect(factsHash("slot_sentence", stage)).not.toBe(keyBeforeD066("slot_sentence", stage));
    expect(factsHash("day_comparison", demoComparisonFacts)).toBe(keyBeforeD066("day_comparison", demoComparisonFacts));
  });

  it("is not reused: interpret asks the model again for the same facts, and sentenceNow shows the new template", async () => {
    const welcome = "Now it is a good moment, Nicolas! Let's start. You are available and have energy!";
    const { interpret, sentenceNow, idle, store, provider } = setup(scriptedProvider(() => ({ text: welcome })));
    await store.insert(stored(keyBeforeD066("slot_sentence", stage)));

    const shown = await sentenceNow("slot_sentence", stage);
    expect(shown).toEqual({ text: "Tight neck on Wednesday and tight shoulders today, Nicolas. Now it is a good moment! Let's start. You are available and have energy!", source: "template", callId: null });
    await idle();
    expect(await interpret("slot_sentence", stage)).toEqual({ text: welcome, source: "model", callId: store.calls[1].id });
    expect(provider.calls).toHaveLength(1);
    expect(store.calls[1].factsHash).toBe(factsHash("slot_sentence", stage));
  });

  it("a comparison stored before D-066 is still reused", async () => {
    const { interpret, store, provider } = setup(scriptedProvider(() => ({ sentences: ["Today 15 of 18 reps met the form.", "Yesterday it was 13 of 18."] })));
    await store.insert({ ...stored(keyBeforeD066("day_comparison", demoComparisonFacts)), task: "day_comparison", facts: demoComparisonFacts, output: "Stored earlier. Still good." });
    expect(await interpret("day_comparison", demoComparisonFacts)).toMatchObject({ text: "Stored earlier. Still good.", source: "model" });
    expect(provider.calls).toHaveLength(0);
  });
});

describe("interpret(task, facts)", () => {
  it("returns the model's sentence and logs the call", async () => {
    const { interpret, store } = setup();
    const sentence = await interpret("slot_sentence", demoSlotFacts);
    expect(Sentence.parse(sentence)).toEqual({ text: modelText, source: "model", callId: store.calls[0].id });
    expect(store.calls).toHaveLength(1);
    expect(store.calls[0]).toMatchObject({
      task: "slot_sentence",
      factsHash: factsHash("slot_sentence", demoSlotFacts),
      provider: "anthropic",
      model: "scripted-test-model",
      facts: demoSlotFacts,
      output: modelText,
      checkPassed: true,
      checkReason: null,
      usedTemplate: false,
      createdAt: "2026-11-28T15:05:30.000Z",
    });
    expect(store.calls[0].latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("writes a sentence once: the same facts never reach the provider twice", async () => {
    const { interpret, provider, store } = setup();
    const first = await interpret("slot_sentence", demoSlotFacts);
    const second = await interpret("slot_sentence", { ...demoSlotFacts });
    expect(second).toEqual(first);
    expect(provider.calls).toHaveLength(1);
    expect(store.calls).toHaveLength(1);
  });

  it("joins the comparison's two sentences into one text", async () => {
    const { interpret } = setup(scriptedProvider(() => ({ sentences: ["Today 15 of 18 reps met the form.", "Yesterday it was 13 of 18."] })));
    expect((await interpret("day_comparison", demoComparisonFacts)).text).toBe("Today 15 of 18 reps met the form. Yesterday it was 13 of 18.");
  });

  it("shows the template and logs why when the call fails", async () => {
    const { interpret, store } = setup(scriptedProvider(() => { throw new TypeError("fetch failed"); }));
    const sentence = await interpret("slot_sentence", demoSlotFacts);
    expect(sentence).toEqual({ ...templateSentence("slot_sentence", demoSlotFacts), callId: store.calls[0].id });
    expect(sentence.source).toBe("template");
    expect(store.calls[0]).toMatchObject({ output: null, checkPassed: false, checkReason: "call failed: TypeError", usedTemplate: true });
  });

  it("shows the template when the call is slower than the limit, and aborts the call", async () => {
    const provider = hangingProvider();
    const { interpret, store } = setup(provider, 20);
    const started = performance.now();
    const sentence = await interpret("slot_sentence", demoSlotFacts);
    expect(performance.now() - started).toBeLessThan(500);
    expect(sentence.source).toBe("template");
    expect(store.calls[0]).toMatchObject({ checkPassed: false, checkReason: "slower than 20 ms", usedTemplate: true });
  });

  it("shows the template when the output does not fit the schema, and keeps the raw output in the log", async () => {
    const { interpret, store } = setup(scriptedProvider(() => ({ sentence: "wrong key" })));
    expect((await interpret("slot_sentence", demoSlotFacts)).source).toBe("template");
    expect(store.calls[0].output).toBe('{"sentence":"wrong key"}');
    expect(store.calls[0].checkReason).toMatch(/^output does not fit the schema/);
  });

  it("straight after a failed call the template is shown again without a new call (the retry rule is in retry.test.ts)", async () => {
    const provider = scriptedProvider(() => { throw new Error("down"); });
    const { interpret, store } = setup(provider);
    await interpret("slot_sentence", demoSlotFacts);
    const again = await interpret("slot_sentence", demoSlotFacts);
    expect(provider.calls).toHaveLength(1);
    expect(again).toEqual({ ...templateSentence("slot_sentence", demoSlotFacts), callId: store.calls[0].id });
  });

  it("refuses facts that do not fit the contract, before any provider is called", async () => {
    const { interpret, provider } = setup();
    await expect(interpret("slot_sentence", { memberFirstName: "Nicolas" } as never)).rejects.toThrow();
    expect(provider.calls).toHaveLength(0);
  });
});

describe("sentenceNow: the polled route never waits for a model", () => {
  it("returns the template at once, then the stored model sentence on a later read", async () => {
    let release: (value: unknown) => void = () => {};
    const provider = scriptedProvider(() => new Promise((resolve) => { release = resolve; }));
    const { sentenceNow, idle, store } = setup(provider, 1000);

    const first = await sentenceNow("slot_sentence", demoSlotFacts);
    expect(first).toEqual(templateSentence("slot_sentence", demoSlotFacts));
    expect(store.calls).toHaveLength(0);

    // A second and a third poll while the call is still running: still the template, and no second call.
    await sentenceNow("slot_sentence", demoSlotFacts);
    await sentenceNow("slot_sentence", demoSlotFacts);
    expect(provider.calls).toHaveLength(1);

    release({ text: modelText });
    await idle();
    const later = await sentenceNow("slot_sentence", demoSlotFacts);
    expect(later).toEqual({ text: modelText, source: "model", callId: store.calls[0].id });
    expect(provider.calls).toHaveLength(1);
  });

  it("many simultaneous reads start one call", async () => {
    const { sentenceNow, interpret, idle, provider } = setup();
    await Promise.all([sentenceNow("slot_sentence", demoSlotFacts), sentenceNow("slot_sentence", demoSlotFacts), interpret("slot_sentence", demoSlotFacts), interpret("slot_sentence", demoSlotFacts)]);
    await idle();
    expect(provider.calls).toHaveLength(1);
  });
});

describe("the recorded provider", () => {
  const recording = {
    version: "recorded-test",
    outputs: [{ task: "slot_sentence" as const, facts: demoSlotFacts, factsHash: factsHash("slot_sentence", demoSlotFacts), output: { text: modelText }, recordedFrom: "written for this test" }],
  };

  it("replays a saved answer for the same facts, with no network", async () => {
    const { interpret, store } = setup(recordedProvider(recording));
    expect(await interpret("slot_sentence", demoSlotFacts)).toMatchObject({ text: modelText, source: "model" });
    expect(store.calls[0]).toMatchObject({ provider: "recorded", usedTemplate: false });
    expect(store.calls[0].model).toMatch(/^recorded-test@[0-9a-f]{8}$/);
  });

  it("has no answer for other facts, so the template is shown and the miss is logged", async () => {
    const { interpret, store } = setup(recordedProvider(recording));
    const facts = { ...demoSlotFacts, proposedSlotLabel: "this afternoon at 16:15" };
    expect(await interpret("slot_sentence", facts)).toMatchObject({ source: "template", text: templateSentence("slot_sentence", facts).text });
    expect(store.calls[0]).toMatchObject({ checkReason: "no recorded answer for these facts", usedTemplate: true, output: null });
  });

  it("the file in data/ loads, and falls back to the template for the demo's facts", async () => {
    const { interpret } = setup(recordedProvider());
    expect((await interpret("slot_sentence", demoSlotFacts)).source).toBe("template");
  });
});
