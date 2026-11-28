// The recorded provider: replays saved outputs, keyed by task and the hash of the facts.
// It makes no network call, so it is what the tests and the demo test run with, and what
// can run on stage if the network fails. When it has no answer for some facts it says so,
// and the wrapper shows the template.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ModelTask, type FactsFor } from "@/contract";
import { canonicalJson, factsHash } from "../facts-hash";
import { ProviderError, type Provider } from "../provider";

/** data/recorded-model-outputs.json */
export const Recording = z.object({
  version: z.string().min(1),
  note: z.string().optional(),
  outputs: z.array(
    z.object({
      task: ModelTask,
      /** Kept for a person to read. The key is the hash of these. */
      facts: z.unknown(),
      factsHash: z.string().min(1),
      /** The provider's raw output: `{ text }` or `{ sentences }`. */
      output: z.unknown(),
      /** Where the output came from, for example "anthropic claude-haiku-5-5, 28 Nov 2026". */
      recordedFrom: z.string().min(1),
    }),
  ),
});
export type Recording = z.infer<typeof Recording>;

export const recordingPath = () => join(process.cwd(), "data", "recorded-model-outputs.json");

export function loadRecording(path = recordingPath()): Recording {
  return Recording.parse(JSON.parse(readFileSync(path, "utf8")));
}

export function recordedProvider(recording: Recording = loadRecording()): Provider {
  const byKey = new Map(recording.outputs.map((entry) => [`${entry.task}:${entry.factsHash}`, entry.output]));
  // The model name carries a hash of the recording's content, so that a recording that gained
  // answers is a different "model": its earlier misses are then tried again (./retry.ts).
  const fingerprint = createHash("sha256").update(canonicalJson(recording.outputs)).digest("hex").slice(0, 8);
  return {
    name: "recorded",
    model: `${recording.version}@${fingerprint}`,
    repeatable: true,
    async generate<T extends ModelTask>(task: T, facts: FactsFor<T>, { signal }: { signal: AbortSignal }) {
      signal.throwIfAborted();
      const output = byKey.get(`${task}:${factsHash(task, facts)}`);
      if (output === undefined) throw new ProviderError("no recorded answer for these facts");
      return output;
    },
  };
}
