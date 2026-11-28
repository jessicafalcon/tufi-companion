// Test doubles for the model layer. No test makes a live model call.
import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { ComparisonFacts, FactsFor, ModelTask, SlotFacts } from "@/contract";
import { ProviderError, type Provider } from "../provider";
import type { MessagesClient } from "../providers/anthropic";
import type { ModelCallStore } from "../store";

/** Saturday afternoon, free now, with a missed slot label as the facts had before D-066 (since then the rules always give null; the schema still allows one, and the check tests read its time). */
export const demoSlotFacts: SlotFacts = {
  memberFirstName: "Nicolas",
  aches: [
    { ache: "neck", reportedDayLabel: "Wednesday" },
    { ache: "shoulder", reportedDayLabel: "today" },
  ],
  skippedSlotLabel: "this morning at 10:00",
  proposedSlotLabel: "now",
  exerciseCount: 3,
  minutes: 10,
  validated: true,
};

export const demoComparisonFacts: ComparisonFacts = {
  today: { detected: 18, metForm: 15, target: 18, berries: 97, circleJoined: true },
  earlierDays: [
    { dayLabel: "Wednesday", detected: 18, metForm: 11, target: 18, isSample: true },
    { dayLabel: "Thursday", detected: 0, metForm: 0, target: 18, isSample: true },
    { dayLabel: "yesterday", detected: 18, metForm: 13, target: 18, isSample: true },
  ],
};

type Script = (task: ModelTask, facts: unknown, signal: AbortSignal) => unknown | Promise<unknown>;

/** A provider that answers from a function, and counts how often it was asked. */
export function scriptedProvider(script: Script, name: Provider["name"] = "anthropic"): Provider & { calls: { task: ModelTask; facts: unknown }[] } {
  const calls: { task: ModelTask; facts: unknown }[] = [];
  return {
    name,
    model: "scripted-test-model",
    calls,
    async generate<T extends ModelTask>(task: T, facts: FactsFor<T>, { signal }: { signal: AbortSignal }) {
      calls.push({ task, facts });
      return script(task, facts, signal);
    },
  };
}

/** A provider that never answers until it is aborted. */
export const hangingProvider = () =>
  scriptedProvider(
    (_task, _facts, signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new ProviderError("aborted")));
      }),
  );

/**
 * A stand-in for the Anthropic SDK client: `messages.create` answers from a function and records
 * the request it was given, so a test can read the model, the prompt and the options that were sent.
 * The answer is the text the model would write; it comes back as one text block, as the API returns it.
 */
export function fakeAnthropicClient(answer: (request: { system?: unknown; messages: { content: unknown }[] }) => { stop_reason: string; text: string } | Promise<never>) {
  const requests: { body: Record<string, unknown>; options: Record<string, unknown> }[] = [];
  const client = {
    messages: {
      create: async (body: Record<string, unknown>, options: Record<string, unknown>) => {
        requests.push({ body, options });
        // As the SDK does: a request whose signal is already aborted never reaches the API.
        if ((options.signal as AbortSignal | undefined)?.aborted) throw new Anthropic.APIUserAbortError();
        const { stop_reason, text } = await answer(body as never);
        return { stop_reason, content: text === "" ? [] : [{ type: "text", text, citations: null }] };
      },
    },
  } as unknown as MessagesClient;
  return { client, requests };
}

/**
 * A store whose lookups are private to one test. The test database is never emptied and a
 * sentence is keyed by its facts alone, so without this a test would find the sentence an
 * earlier test or an earlier run stored for the same facts. Rows are still real rows.
 */
export function privateStore(store: ModelCallStore, salt: string = randomUUID()): ModelCallStore {
  return {
    attempts: (task, hash) => store.attempts(task, `${salt}:${hash}`),
    findById: (id) => store.findById(id),
    insert: (call) => store.insert({ ...call, factsHash: `${salt}:${call.factsHash}` }),
  };
}
