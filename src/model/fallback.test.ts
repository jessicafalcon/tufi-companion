// Task 4.3's "done when": a response with an invented number is rejected and the template appears.
// The wrapper with the full check and a scripted provider. No live model call, no database.
import { describe, expect, it } from "vitest";
import { outputCheck } from "./check-config";
import { createInterpreter } from "./interpret";
import { memoryStore } from "./store";
import { templateSentence } from "./templates";
import { demoComparisonFacts, demoSlotFacts, hangingProvider, scriptedProvider } from "./testing/fakes";

const clock = { now: () => "2026-11-28T15:05:30.000Z" };
const run = (provider: ReturnType<typeof scriptedProvider>, timeoutMs = 50) => {
  const store = memoryStore();
  return { store, provider, ...createInterpreter({ provider, store, clock, check: outputCheck(), timeoutMs }) };
};
const template = templateSentence("slot_sentence", demoSlotFacts).text;

describe("the output check and the template fallback", () => {
  it("a response with an invented number is rejected and the template appears", async () => {
    const invented = "You are free now, Nicolas: 3 exercises, and it only takes 7 minutes.";
    const { interpret, store } = run(scriptedProvider(() => ({ text: invented })));
    const sentence = await interpret("slot_sentence", demoSlotFacts);

    expect(sentence).toEqual({ text: template, source: "template", callId: store.calls[0].id });
    expect(sentence.text).not.toContain("7 minutes");
    // The rejected output is kept in the log, with the reason.
    expect(store.calls[0]).toMatchObject({ output: invented, checkPassed: false, checkReason: 'the number "7" is not in the facts', usedTemplate: true });
  });

  it("a good response passes and is shown as the model's", async () => {
    const good = "You missed this morning at 10:00, Nicolas, but you are free now: 3 exercises, 10 minutes.";
    const { interpret, store } = run(scriptedProvider(() => ({ text: good })));
    expect(await interpret("slot_sentence", demoSlotFacts)).toEqual({ text: good, source: "model", callId: store.calls[0].id });
    expect(store.calls[0]).toMatchObject({ checkPassed: true, checkReason: null, usedTemplate: false });
  });

  it.each([
    ["an invented name", { text: "Jessica is ready, Nicolas: you are free now." }, 'the name "Jessica" is not in the facts'],
    ["a blocked word", { text: "You are free now, Nicolas: 10 minutes to heal that neck." }, 'uses the blocked word "heal"'],
    ["too long", { text: `You are free now, Nicolas. ${"Go on, start now. ".repeat(13)}` }, "output does not fit the schema: Too big: expected string to have <=240 characters"],
    ["not English", { text: "Nicolas, vous avez 10 minutes pour les 3 exercices." }, 'not in English: contains "les" and "vous"'],
  ])("%s gives the template, and the reason is logged", async (_name, output, reason) => {
    const { interpret, store } = run(scriptedProvider(() => output));
    expect(await interpret("slot_sentence", demoSlotFacts)).toMatchObject({ text: template, source: "template" });
    expect(store.calls[0].checkReason).toBe(reason);
  });

  it("a comparison with a computed number gives the comparison's template", async () => {
    const { interpret, store } = run(scriptedProvider(() => ({ sentences: ["Today 15 of 18 reps met the form, which is 83%.", "Yesterday, in the sample data, it was 13 of 18."] })));
    const sentence = await interpret("day_comparison", demoComparisonFacts);
    expect(sentence).toMatchObject({ text: templateSentence("day_comparison", demoComparisonFacts).text, source: "template" });
    expect(store.calls[0].checkReason).toBe('the number "83%" is not in the facts');
  });

  it("a call that fails gives the template", async () => {
    const { interpret, store } = run(scriptedProvider(() => { throw new Error("no connection"); }));
    expect(await interpret("slot_sentence", demoSlotFacts)).toMatchObject({ text: template, source: "template" });
    expect(store.calls[0]).toMatchObject({ checkReason: "call failed: Error", output: null });
  });

  it("a call slower than the limit gives the template, at the limit", async () => {
    const { interpret, store } = run(hangingProvider(), 30);
    const started = performance.now();
    expect(await interpret("slot_sentence", demoSlotFacts)).toMatchObject({ text: template, source: "template" });
    expect(performance.now() - started).toBeLessThan(400);
    expect(store.calls[0].checkReason).toBe("slower than 30 ms");
  });

  it("the contract's limit is 2 seconds", async () => {
    const { MODEL_TIMEOUT_MS } = await import("@/contract");
    expect(MODEL_TIMEOUT_MS).toBe(2000);
  });

  it("the polled route's path shows the template too, never the rejected text", async () => {
    const { sentenceNow, idle, store } = run(scriptedProvider(() => ({ text: "You are free now, Nicolas: 99 exercises." })));
    expect((await sentenceNow("slot_sentence", demoSlotFacts)).text).toBe(template);
    await idle();
    expect(await sentenceNow("slot_sentence", demoSlotFacts)).toEqual({ text: template, source: "template", callId: store.calls[0].id });
  });
});
