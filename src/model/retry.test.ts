// A failed model call is tried again on a later request (D-116). Scripted providers, an
// in-memory log and a clock that the test moves: no real time passes and no live call is made.
import { describe, expect, it } from "vitest";
import { outputCheck } from "./check-config";
import { factsHash } from "./facts-hash";
import { createInterpreter } from "./interpret";
import { ProviderError, type Provider } from "./provider";
import { recordedProvider, type Recording } from "./providers/recorded";
import { decideRetry, RETRY_WAITS_SECONDS, waitAfterFailures } from "./retry";
import { memoryStore, type StoredCall } from "./store";
import { templateSentence } from "./templates";
import { demoSlotFacts, hangingProvider, scriptedProvider } from "./testing/fakes";

const good = "You missed this morning at 10:00, Nicolas, but you are free now: 3 exercises, 10 minutes.";
const template = templateSentence("slot_sentence", demoSlotFacts).text;
const start = Date.parse("2026-11-28T15:00:00.000Z");

/** An interpreter whose clock the test moves, with the app's full output check. */
function setup<P extends Provider>(provider: P, store = memoryStore(), timeoutMs = 30) {
  let seconds = 0;
  const clock = { now: () => new Date(start + seconds * 1000).toISOString() };
  const interpreter = createInterpreter({ provider, store, clock, check: outputCheck(), timeoutMs });
  return { ...interpreter, provider, store, clock, wait: (s: number) => { seconds += s; } };
}

/** A provider that answers with each item in turn: an error, or an output. */
const inTurn = (...answers: (unknown | Error)[]) => {
  let i = 0;
  return scriptedProvider(() => {
    const answer = answers[Math.min(i, answers.length - 1)];
    i += 1;
    if (answer instanceof Error) throw answer;
    return answer;
  });
};

describe("the retry rule", () => {
  const call = (over: Partial<StoredCall>): StoredCall => ({
    id: crypto.randomUUID(), task: "slot_sentence", factsHash: "h", provider: "anthropic", model: "claude-haiku-5-5", facts: {}, output: null,
    checkPassed: false, checkReason: "slower than 2000 ms", usedTemplate: true, latencyMs: 2001, createdAt: "2026-11-28T15:00:00.000Z", ...over,
  });
  const live = { name: "anthropic" as const, model: "claude-haiku-5-5" };
  const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();

  it("waits 5 s after the first failure, 20 s after the second, 80 s after the third, and 5 minutes after every later one", () => {
    expect(RETRY_WAITS_SECONDS).toEqual([5, 20, 80, 300]);
    expect([1, 2, 3, 4, 5, 50].map((n) => waitAfterFailures(n) / 1000)).toEqual([5, 20, 80, 300, 300, 300]);
  });

  it("with nothing logged, asks the provider", () => {
    expect(decideRetry([], live, at(0))).toEqual({ kind: "call", last: null });
  });

  it("after one failure: waits until 5 s have passed, then asks again", () => {
    const failed = call({});
    expect(decideRetry([failed], live, at(4.999))).toEqual({ kind: "wait", last: failed, retryAt: at(5) });
    expect(decideRetry([failed], live, at(5))).toEqual({ kind: "call", last: failed });
  });

  it("counts the wait from the latest failure, and it grows", () => {
    const failures = [call({ createdAt: at(0) }), call({ createdAt: at(6) }), call({ createdAt: at(30) })];
    expect(decideRetry(failures, live, at(109))).toMatchObject({ kind: "wait", retryAt: at(110) });
    expect(decideRetry(failures, live, at(110)).kind).toBe("call");
  });

  it("a call that passed is reused for good, whatever failed before or after it and whoever wrote it", () => {
    const passed = call({ id: "passed", output: good, checkPassed: true, checkReason: null, usedTemplate: false, createdAt: at(6), provider: "recorded", model: "recorded-1@aaaa" });
    const calls = [call({ createdAt: at(0) }), passed, call({ createdAt: at(9) })];
    expect(decideRetry(calls, live, at(100_000))).toEqual({ kind: "reuse", call: passed });
  });

  it("another provider's failure does not delay this one", () => {
    const miss = call({ provider: "recorded", model: "recorded-1@aaaa", checkReason: "no recorded answer for these facts" });
    expect(decideRetry([miss], live, at(0))).toEqual({ kind: "call", last: miss });
    expect(decideRetry([call({ model: "claude-opus-5-5" })], live, at(0)).kind).toBe("call");
  });

  it("a provider that always gives the same answer is never asked the same thing twice", () => {
    const recorded = { name: "recorded" as const, model: "recorded-1@aaaa", repeatable: true };
    const miss = call({ provider: "recorded", model: "recorded-1@aaaa" });
    expect(decideRetry([miss], recorded, at(100_000))).toEqual({ kind: "wait", last: miss, retryAt: null });
    // The recording changed (another content hash): its earlier miss no longer counts.
    expect(decideRetry([miss], { ...recorded, model: "recorded-1@bbbb" }, at(1)).kind).toBe("call");
  });
});

describe("a failed call is tried again on a later request", () => {
  it.each([
    ["a call slower than the limit", () => hangingThen({ text: good }), "slower than 30 ms"],
    ["a provider error", () => inTurn(new ProviderError("call failed: no connection"), { text: good }), "call failed: no connection"],
    ["an output that failed the check", () => inTurn({ text: "You are free now, Nicolas: 3 exercises in 7 minutes." }, { text: good }), 'the number "7" is not in the facts'],
  ])("%s does not stop a new call for the same facts", async (_name, make, reason) => {
    const { interpret, store, provider, wait } = setup(make());

    const first = await interpret("slot_sentence", demoSlotFacts);
    expect(first).toEqual({ text: template, source: "template", callId: store.calls[0].id });
    expect(store.calls[0]).toMatchObject({ checkPassed: false, checkReason: reason, usedTemplate: true });
    const firstRow = structuredClone(store.calls[0]);

    // Before the wait is over: the template again, and the provider is left alone.
    wait(4);
    expect(await interpret("slot_sentence", demoSlotFacts)).toEqual(first);
    expect(provider.calls).toHaveLength(1);

    // After it: a new call, and this time the model's sentence.
    wait(1);
    const second = await interpret("slot_sentence", demoSlotFacts);
    expect(second).toEqual({ text: good, source: "model", callId: store.calls[1].id });
    expect(provider.calls).toHaveLength(2);

    // Each attempt is its own row, and the first one is as it was written.
    expect(store.calls).toHaveLength(2);
    expect(store.calls[0]).toEqual(firstRow);
    expect(store.calls[1]).toMatchObject({ checkPassed: true, checkReason: null, usedTemplate: false, output: good });
    expect(store.calls[1].createdAt).toBe("2026-11-28T15:00:05.000Z");
  });

  it("a call that passed the check is still reused and causes no new call, however much later", async () => {
    const { interpret, sentenceNow, idle, store, provider, wait } = setup(inTurn({ text: good }, { text: "Another sentence, Nicolas." }));
    const first = await interpret("slot_sentence", demoSlotFacts);
    for (const seconds of [1, 5, 20, 80, 300, 86_400]) {
      wait(seconds);
      expect(await interpret("slot_sentence", demoSlotFacts)).toEqual(first);
      expect(await sentenceNow("slot_sentence", demoSlotFacts)).toEqual(first);
    }
    await idle();
    expect(provider.calls).toHaveLength(1);
    expect(store.calls).toHaveLength(1);
  });

  it("the polled route's path: the template at once, the retry in the background, then the model's sentence", async () => {
    let release: (value: unknown) => void = () => {};
    let asked = 0;
    const provider = scriptedProvider(() => {
      asked += 1;
      if (asked === 1) throw new ProviderError("call failed: no connection");
      return new Promise((resolve) => { release = resolve; });
    });
    const { sentenceNow, idle, store, wait } = setup(provider, memoryStore(), 5_000);

    await sentenceNow("slot_sentence", demoSlotFacts);
    await idle();
    expect(store.calls).toHaveLength(1);
    const failedId = store.calls[0].id;

    // The poll that triggers the retry does not wait for it: the second call is still running when it returns.
    wait(5);
    const during = await sentenceNow("slot_sentence", demoSlotFacts);
    expect(during).toEqual({ text: template, source: "template", callId: failedId });
    await new Promise((resolve) => setImmediate(resolve)); // let the background call reach the provider
    expect(asked).toBe(2);
    expect(store.calls).toHaveLength(1);

    release({ text: good });
    await idle();
    expect(await sentenceNow("slot_sentence", demoSlotFacts)).toEqual({ text: good, source: "model", callId: store.calls[1].id });
  });

  it("interpret, on the request that triggers the retry, still answers within the time limit", async () => {
    const { interpret, store, wait } = setup(hangingProvider(), memoryStore(), 30);
    await interpret("slot_sentence", demoSlotFacts);
    wait(5);
    const started = performance.now();
    const sentence = await interpret("slot_sentence", demoSlotFacts);
    expect(performance.now() - started).toBeLessThan(400);
    expect(sentence).toEqual({ text: template, source: "template", callId: store.calls[1].id });
    expect(store.calls.map((c) => c.checkReason)).toEqual(["slower than 30 ms", "slower than 30 ms"]);
  });

  it("two requests at the same moment still make one provider call, on the first try and on the retry", async () => {
    const { interpret, sentenceNow, idle, provider, store, wait } = setup(inTurn(new ProviderError("call failed: HTTP 529"), { text: good }));
    await Promise.all([interpret("slot_sentence", demoSlotFacts), interpret("slot_sentence", demoSlotFacts), sentenceNow("slot_sentence", demoSlotFacts)]);
    await idle();
    expect(provider.calls).toHaveLength(1);

    wait(5);
    const answers = await Promise.all([interpret("slot_sentence", demoSlotFacts), sentenceNow("slot_sentence", demoSlotFacts), interpret("slot_sentence", demoSlotFacts), sentenceNow("slot_sentence", demoSlotFacts)]);
    await idle();
    expect(provider.calls).toHaveLength(2);
    expect(store.calls).toHaveLength(2);
    expect(answers[0]).toMatchObject({ text: good, source: "model" });
    expect(answers[2]).toEqual(answers[0]);
  });

  it("two server processes sharing the log: the second sees the first's failure and waits too", async () => {
    const store = memoryStore();
    const one = setup(inTurn(new ProviderError("call failed: no connection")), store);
    const two = setup(inTurn({ text: good }), store);
    await one.interpret("slot_sentence", demoSlotFacts);
    expect((await two.interpret("slot_sentence", demoSlotFacts)).source).toBe("template");
    expect(two.provider.calls).toHaveLength(0);
    two.wait(5);
    expect((await two.interpret("slot_sentence", demoSlotFacts)).source).toBe("model");
  });
});

describe("the bound: a provider that is down is not called on every poll", () => {
  it("ten minutes of polling every 2 seconds reach a dead provider 5 times, at growing intervals", async () => {
    const { sentenceNow, idle, provider, store, wait, clock } = setup(inTurn(new ProviderError("call failed: no connection")));
    const calledAt: number[] = [];
    for (let poll = 0; poll < 300; poll += 1) {
      const before = provider.calls.length;
      const sentence = await sentenceNow("slot_sentence", demoSlotFacts);
      await idle();
      expect(sentence).toMatchObject({ text: template, source: "template" });
      if (provider.calls.length > before) calledAt.push((Date.parse(clock.now()) - start) / 1000);
      wait(2);
    }
    // Asked at the first poll, then at the first poll after 5 s, 20 s, 80 s and 300 s of waiting.
    expect(calledAt).toEqual([0, 6, 26, 106, 406]);
    expect(store.calls).toHaveLength(5);
  });

  it("with the recorded provider and no recording, 300 polls make one lookup and one row", async () => {
    const empty: Recording = { version: "recorded-empty", outputs: [] };
    const { sentenceNow, interpret, idle, store, wait } = setup(recordedProvider(empty));
    for (let poll = 0; poll < 300; poll += 1) {
      expect(await sentenceNow("slot_sentence", demoSlotFacts)).toMatchObject({ text: template, source: "template" });
      await idle();
      wait(2);
    }
    expect((await interpret("slot_sentence", demoSlotFacts)).source).toBe("template");
    expect(store.calls).toHaveLength(1);
    expect(store.calls[0]).toMatchObject({ provider: "recorded", checkReason: "no recorded answer for these facts", usedTemplate: true });
  });

  it("when the recording gains the answer, the earlier miss no longer blocks it", async () => {
    const store = memoryStore();
    const before = setup(recordedProvider({ version: "recorded-1", outputs: [] }), store);
    expect((await before.interpret("slot_sentence", demoSlotFacts)).source).toBe("template");

    const recording: Recording = { version: "recorded-1", outputs: [{ task: "slot_sentence", facts: demoSlotFacts, factsHash: factsHash("slot_sentence", demoSlotFacts), output: { text: good }, recordedFrom: "written for this test" }] };
    const after = setup(recordedProvider(recording), store);
    expect(await after.interpret("slot_sentence", demoSlotFacts)).toMatchObject({ text: good, source: "model" });
    expect(store.calls.map((c) => c.usedTemplate)).toEqual([true, false]);
    expect(store.calls[0].model).not.toBe(store.calls[1].model);
  });

  it("switching from the recorded provider to a live one asks the live one at once", async () => {
    const store = memoryStore();
    await setup(recordedProvider({ version: "recorded-1", outputs: [] }), store).interpret("slot_sentence", demoSlotFacts);
    const live = setup(inTurn({ text: good }), store);
    expect(await live.interpret("slot_sentence", demoSlotFacts)).toMatchObject({ text: good, source: "model" });
  });
});

/** Never answers the first time (until aborted at the limit), then answers. */
function hangingThen(answer: unknown) {
  let asked = 0;
  return scriptedProvider((_task, _facts, signal) => {
    asked += 1;
    if (asked > 1) return answer;
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new ProviderError("aborted"))));
  });
}
