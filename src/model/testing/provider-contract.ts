// The contract every model provider must pass (task 4.4). A provider that passes it can be
// put behind `interpret` with no other change: that is what lets Anthropic be swapped for
// Bedrock or for the recorded answers.
//
// Usage, in a test file:  describeProviderContract("recorded", () => recordedProvider(recording));
import { describe, expect, it } from "vitest";
import { ModelProvider, type ModelTask } from "@/contract";
import { outputCheck } from "../check-config";
import { createInterpreter } from "../interpret";
import { outputSchemas, outputText, type Provider } from "../provider";
import { memoryStore } from "../store";
import { demoComparisonFacts, demoSlotFacts } from "./fakes";

/** The facts every provider is asked about: the demo's own. */
export const contractFacts = { slot_sentence: demoSlotFacts, day_comparison: demoComparisonFacts } as const;
const tasks = Object.keys(contractFacts) as ModelTask[];

export function describeProviderContract(title: string, make: () => Provider, options: { skip?: string; timeoutMs?: number } = {}): void {
  const timeout = options.timeoutMs ?? 5_000;
  // A skipped contract says why in its title, so the reason shows in the test report.
  describe.skipIf(Boolean(options.skip))(`provider contract: ${title}${options.skip ? ` (SKIPPED: ${options.skip})` : ""}`, () => {
    const check = outputCheck();
    const signal = () => new AbortController().signal;

    it("has one of the contract's provider names and names its model", () => {
      const provider = make();
      expect(ModelProvider.options).toContain(provider.name);
      expect(provider.model.length).toBeGreaterThan(0);
    });

    for (const task of tasks) {
      it(`${task}: returns output in the contract's shape, from the facts alone`, { timeout }, async () => {
        const facts = contractFacts[task];
        const before = JSON.stringify(facts);
        const raw = await make().generate(task, facts as never, { signal: signal() });
        expect(outputSchemas[task].safeParse(raw).success, JSON.stringify(raw)).toBe(true);
        expect(JSON.stringify(facts), "the provider must not change the facts").toBe(before);
      });

      it(`${task}: its output passes the output check for those facts`, { timeout }, async () => {
        const facts = contractFacts[task];
        const output = outputSchemas[task].parse(await make().generate(task, facts as never, { signal: signal() }));
        const text = outputText(task, output as never);
        expect(check(task, facts as never, text), text).toEqual({ ok: true });
      });
    }

    it("does not answer once its signal is aborted", { timeout }, async () => {
      const abort = new AbortController();
      abort.abort();
      await expect(make().generate("slot_sentence", demoSlotFacts, { signal: abort.signal })).rejects.toBeInstanceOf(Error);
    });

    it("behind interpret: a sentence marked as the model's, and one logged call with the provider's name and model", { timeout: timeout * 2 }, async () => {
      const provider = make();
      const store = memoryStore();
      const { interpret } = createInterpreter({ provider, store, clock: { now: () => "2026-11-28T15:05:30.000Z" }, check });
      for (const task of tasks) {
        const sentence = await interpret(task as "slot_sentence", contractFacts[task] as never);
        expect(sentence.source, store.calls.at(-1)?.checkReason ?? "").toBe("model");
      }
      expect(store.calls.map((c) => [c.task, c.provider, c.model, c.checkPassed, c.usedTemplate])).toEqual(
        tasks.map((task) => [task, provider.name, provider.model, true, false]),
      );
    });
  });
}
