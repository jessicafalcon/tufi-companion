// What a model provider is. A provider turns one task's facts into raw output in the
// contract's shape, and nothing more: it does not check the output, fall back to a template,
// log the call or enforce the time limit. The wrapper in ./interpret.ts does all of that, the
// same way for every provider, which is what lets the provider change (Anthropic, Bedrock, recorded).
import { ComparisonOutput, SlotOutput, type FactsFor, type ModelProvider, type ModelTask } from "@/contract";
import type { z } from "zod";

export const outputSchemas = { slot_sentence: SlotOutput, day_comparison: ComparisonOutput } as const;
export type OutputFor<T extends ModelTask> = z.infer<(typeof outputSchemas)[T]>;

export interface Provider {
  /** One of the contract's provider names. Stored with every call. */
  readonly name: ModelProvider;
  /** The model's name, as stored with every call. For `recorded`, the recording's version and content hash. */
  readonly model: string;
  /**
   * True when the same facts always give the same answer, as with the recorded provider.
   * A failure of such a provider is not tried again: nothing would change (./retry.ts).
   */
  readonly repeatable?: boolean;
  /**
   * Writes the output for one task. May throw: the wrapper treats any error as a failed call.
   * Must stop when `signal` aborts; the wrapper aborts it at the time limit.
   */
  generate<T extends ModelTask>(task: T, facts: FactsFor<T>, options: { signal: AbortSignal }): Promise<unknown>;
}

/** A provider's own failures, with a short reason that is stored in `model_calls.check_reason`. */
export class ProviderError extends Error {
  readonly reason: string;
  constructor(reason: string, message = reason) {
    super(message);
    this.name = "ProviderError";
    this.reason = reason;
  }
}

/** The output as one text: the slot's sentence, or the comparison's two sentences joined by a space. */
export function outputText<T extends ModelTask>(task: T, output: OutputFor<T>): string {
  return task === "slot_sentence" ? (output as OutputFor<"slot_sentence">).text : (output as OutputFor<"day_comparison">).sentences.join(" ");
}
