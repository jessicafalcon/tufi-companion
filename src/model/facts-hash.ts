// The key of a sentence: the task and the facts it is written from. The same facts give the
// same hash whatever order their keys are in, so a sentence is written once per change of facts.
import { createHash } from "node:crypto";
import type { ModelTask } from "@/contract";

/** JSON with every object's keys in alphabetical order. Arrays keep their order: it carries meaning. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * The wording a task's sentence is asked in, when it changed in a way that must not bring stored
 * sentences back. The version is part of the key, so a call stored under an earlier wording, even
 * for facts that are now identical, is never found again: not in `model_calls`, not in a recording.
 * A task without a version keeps the key it always had (D-140).
 *
 * - `slot_sentence` "d066": no missed slot, and Jessica's welcome for a "now" slot (D-066).
 */
export const SENTENCE_VERSIONS: Partial<Record<ModelTask, string>> = { slot_sentence: "d066" };

/** The key of a sentence: the task, its wording's version when it has one, and the facts. */
export function factsHash(task: ModelTask, facts: unknown): string {
  const version = SENTENCE_VERSIONS[task];
  const key = version ? `${task}@${version}` : task;
  return createHash("sha256").update(`${key}\n${canonicalJson(facts)}`).digest("hex");
}
