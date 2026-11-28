// The model wrapper: the only way to get a sentence from a model (docs/contract.md, sections 8 and 9).
//
//   typed facts in  ->  a stored sentence if a call for these facts already passed the check
//                   ->  else one provider call, limited in time (a failed call is tried again
//                       on a later request, after a wait: ./retry.ts)
//                   ->  the output checked by code
//                   ->  the model's sentence, or the template when the call failed, was slow or was rejected
//                   ->  one row in model_calls, whatever happened
//
// A sentence that passed is written once: the same task and facts never reach a provider again.
// A failure is not kept for good: the template is shown, and a later request asks again.
import { randomUUID } from "node:crypto";
import { factsByTask, MODEL_TIMEOUT_MS, type Clock, type FactsFor, type Interpret, type ModelTask, type Sentence } from "@/contract";
import { factsHash } from "./facts-hash";
import { outputSchemas, outputText, ProviderError, type OutputFor, type Provider } from "./provider";
import { decideRetry } from "./retry";
import type { ModelCallStore, StoredCall } from "./store";
import { templateSentence } from "./templates";

/** Decides whether a model's output may be shown. The app uses the full check in ./check.ts. */
export type OutputCheck = <T extends ModelTask>(task: T, facts: FactsFor<T>, text: string) => { ok: true } | { ok: false; reason: string };

export type InterpreterOptions = {
  provider: Provider;
  store: ModelCallStore;
  clock: Clock;
  check: OutputCheck;
  /** Defaults to the contract's MODEL_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Measures the call. Defaults to the process clock; tests pass their own. */
  elapsedMs?: () => number;
};

export type Interpreter = {
  /** The contract's `interpret`: waits for the model, at most the time limit, and always returns a sentence. */
  interpret: Interpret;
  /**
   * Never waits for a model. Returns the stored sentence when a call for these facts passed;
   * otherwise returns the template and, when a call is due, starts it in the background.
   */
  sentenceNow<T extends ModelTask>(task: T, facts: FactsFor<T>): Promise<Sentence>;
  /** Resolves when every background call started so far has finished. For tests and commands. */
  idle(): Promise<void>;
};

/** The sentence a stored call stands for: the model's text if it passed, else the template for the same facts. */
function sentenceOf<T extends ModelTask>(task: T, facts: FactsFor<T>, call: StoredCall): Sentence {
  if (!call.usedTemplate && call.checkPassed && call.output) return { text: call.output, source: "model", callId: call.id };
  return { ...templateSentence(task, facts), callId: call.id };
}

export function createInterpreter({ provider, store, clock, check, timeoutMs = MODEL_TIMEOUT_MS, elapsedMs = () => performance.now() }: InterpreterOptions): Interpreter {
  // Calls under way in this process, by task and facts hash: a second request for the same
  // facts joins the first call instead of starting another.
  const inFlight = new Map<string, Promise<Sentence>>();

  async function callProvider<T extends ModelTask>(task: T, facts: FactsFor<T>, hash: string): Promise<Sentence> {
    const started = elapsedMs();
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let output: string | null = null;
    let reason: string | null = null;

    try {
      const raw = await Promise.race([
        provider.generate(task, facts, { signal: abort.signal }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new ProviderError(`slower than ${timeoutMs} ms`)), timeoutMs);
        }),
      ]);
      const parsed = outputSchemas[task].safeParse(raw);
      if (!parsed.success) {
        output = typeof raw === "string" ? raw : JSON.stringify(raw);
        reason = `output does not fit the schema: ${parsed.error.issues[0]?.message ?? "invalid"}`;
      } else {
        output = outputText(task, parsed.data as OutputFor<T>);
        const verdict = check(task, facts, output);
        if (!verdict.ok) reason = verdict.reason;
      }
    } catch (error) {
      reason = error instanceof ProviderError ? error.reason : `call failed: ${error instanceof Error ? error.name : "unknown error"}`;
    } finally {
      clearTimeout(timer);
      abort.abort();
    }

    const call: StoredCall = {
      id: randomUUID(),
      task,
      factsHash: hash,
      provider: provider.name,
      model: provider.model,
      facts,
      output,
      checkPassed: reason === null,
      checkReason: reason,
      usedTemplate: reason !== null,
      latencyMs: Math.round(elapsedMs() - started),
      createdAt: clock.now(),
    };
    try {
      await store.insert(call);
    } catch (error) {
      // The log could not be written. The sentence is still shown, without a call to point at.
      console.error("model call could not be logged", error);
      return reason === null && output ? { text: output, source: "model", callId: null } : templateSentence(task, facts);
    }
    return sentenceOf(task, facts, call);
  }

  /** The template for these facts, pointing at the failed call it stands in for when there is one. */
  const fallback = <T extends ModelTask>(task: T, facts: FactsFor<T>, last: StoredCall | null): Sentence => ({
    ...templateSentence(task, facts),
    callId: last?.id ?? null,
  });

  /** What the log says to do for these facts now: reuse a call, ask the provider, or wait. */
  const decide = async (task: ModelTask, hash: string) => decideRetry(await store.attempts(task, hash), provider, clock.now());

  function written<T extends ModelTask>(task: T, facts: FactsFor<T>, hash: string): Promise<Sentence> {
    const key = `${task}:${hash}`;
    const running = inFlight.get(key);
    if (running) return running;
    const promise = (async () => {
      // Decided again here, so that two requests that both saw "ask the provider" do not both ask.
      const decision = await decide(task, hash);
      if (decision.kind === "reuse") return sentenceOf(task, facts, decision.call);
      if (decision.kind === "wait") return fallback(task, facts, decision.last);
      return callProvider(task, facts, hash);
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  }

  async function interpret<T extends ModelTask>(task: T, input: FactsFor<T>): Promise<Sentence> {
    const facts = factsByTask[task].parse(input) as FactsFor<T>;
    try {
      return await written(task, facts, factsHash(task, facts));
    } catch (error) {
      console.error("interpret failed; the template is shown", error);
      return templateSentence(task, facts);
    }
  }

  async function sentenceNow<T extends ModelTask>(task: T, input: FactsFor<T>): Promise<Sentence> {
    const facts = factsByTask[task].parse(input) as FactsFor<T>;
    const hash = factsHash(task, facts);
    try {
      const decision = await decide(task, hash);
      if (decision.kind === "reuse") return sentenceOf(task, facts, decision.call);
      if (decision.kind === "call") {
        // Not awaited: the request that asked returns the template now, and a later one finds the stored sentence.
        void written(task, facts, hash).catch((error) => console.error("background model call failed", error));
      }
      return fallback(task, facts, decision.last);
    } catch (error) {
      console.error("stored sentence could not be read; the template is shown", error);
    }
    return templateSentence(task, facts);
  }

  return {
    interpret: interpret as Interpret,
    sentenceNow,
    idle: async () => {
      while (inFlight.size > 0) await Promise.allSettled([...inFlight.values()]);
    },
  };
}

/** A check that accepts any output that fits the schema. Only for tests of the wrapper itself; the app uses ./check.ts. */
export const schemaOnlyCheck: OutputCheck = () => ({ ok: true });
