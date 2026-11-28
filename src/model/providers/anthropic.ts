// The Anthropic provider: one request to the Messages API per sentence, answered in plain
// text that this file parses. This is the only file that imports the Anthropic SDK.
// It does not check the sentence, fall back or log: the wrapper does (./interpret.ts).
import Anthropic from "@anthropic-ai/sdk";
import { MODEL_TIMEOUT_MS, type FactsFor, type ModelTask } from "@/contract";
import { systemPrompts } from "../prompts";
import { ProviderError, type OutputFor, type Provider } from "../provider";

/** The brief asks for a fast Claude model. Used when MODEL_NAME is empty (D-112). */
export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";

/** The part of the SDK client this provider uses. Tests pass a fake with the same method. */
export type MessagesClient = { messages: Pick<Anthropic["messages"], "create"> };

/**
 * Room for the answer only: two sentences of at most 280 characters are about 70 to 90 tokens.
 * The model's thinking is off, so none of this is spent on it.
 */
export const ANSWER_MAX_TOKENS = 200;

// One SDK client for the whole process, created on first use, so that building the app or
// running with another provider needs no key, and so that the slot sentence and the
// comparison go through the same client and its open connection (D-118).
let sharedClient: MessagesClient | undefined;

/** Gateway credentials stay on the server and must never fall back to the public API. */
export function anthropicClientOptions(): { baseURL?: string; apiKey?: string } {
  const baseURL = process.env.HACKATHON_AI_BASE_URL?.trim();
  const apiKey = process.env.HACKATHON_AI_KEY?.trim();
  if (!baseURL && !apiKey) return {};
  if (!baseURL || !apiKey) throw new ProviderError("gateway URL and key must both be configured");
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new ProviderError("gateway URL must be a valid HTTPS URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new ProviderError("gateway URL must be a valid HTTPS URL");
  }
  return { baseURL: url.toString().replace(/\/$/, ""), apiKey };
}

// --- Reading the plain-text answer (D-118) ------------------------------------------------------

// One pair of quotation marks around a whole line is dropped; quotes inside a sentence are kept.
const QUOTES = /^(["“”'‘’])(.*)(["“”'‘’])$/su;
const unquote = (line: string) => line.trim().replace(QUOTES, "$2").trim();

/**
 * Turns the model's text into the contract's output, or throws a ProviderError with the reason,
 * in which case the wrapper shows the template.
 * - Whitespace around the answer and around each line is dropped, and so are blank lines.
 * - slot_sentence: the whole answer is the text; line breaks inside it become spaces.
 * - day_comparison: exactly two lines, one sentence each. One line, or three or more, is refused:
 *   this code does not guess where a sentence ends.
 * - An answer that begins with a brace, a bracket or a backtick is refused: it is JSON or code.
 */
export function parseAnswer<T extends ModelTask>(task: T, answer: string): OutputFor<T> {
  const lines = answer.split(/\r?\n/).map(unquote).filter((line) => line !== "");
  if (lines.length === 0) throw new ProviderError("the answer was empty");
  // JSON or a code fence would otherwise be shown to the member as it stands.
  if (/^[{[`]/.test(lines[0])) throw new ProviderError("the answer was JSON or code, not the plain text that was asked for");
  if (task === "slot_sentence") return { text: unquote(lines.join(" ")) } as OutputFor<T>;
  if (lines.length !== 2) {
    throw new ProviderError(`the answer had ${lines.length} ${lines.length === 1 ? "line" : "lines"}, not the two sentences on two lines that were asked for`);
  }
  return { sentences: [lines[0], lines[1]] } as OutputFor<T>;
}

/**
 * The setting that turns the model's thinking off, or nothing when the model has no such setting.
 * A sentence built from given facts needs no reasoning, and thinking is time taken from a
 * 2-second limit. Which models accept which value comes from the SDK's documentation (D-117):
 * most accept `disabled` at low effort; Claude Sonnet 5.5 rejects it and takes `between_tools`;
 * Claude Opus 5.5 and the Fable and Mythos models always think, and reject any attempt to stop them.
 */
export function thinkingOff(model: string): { thinking: Anthropic.ThinkingConfigParam } | Record<string, never> {
  if (/^claude-(opus-5-5|fable|mythos)/.test(model)) return {};
  if (model.startsWith("claude-sonnet-5-5")) return { thinking: { type: "between_tools" } };
  return { thinking: { type: "disabled" } };
}

export function anthropicProvider(options: { model?: string; client?: MessagesClient } = {}): Provider {
  const model = options.model || DEFAULT_ANTHROPIC_MODEL;

  return {
    name: "anthropic",
    model,
    async generate<T extends ModelTask>(task: T, facts: FactsFor<T>, { signal }: { signal: AbortSignal }) {
      const client = options.client ?? (sharedClient ??= new Anthropic(anthropicClientOptions()));
      const response = await client.messages
        .create(
          {
            model,
            max_tokens: ANSWER_MAX_TOKENS,
            ...thinkingOff(model),
            system: systemPrompts[task],
            messages: [{ role: "user", content: JSON.stringify(facts) }],
            // Low effort keeps the answer short and direct. No output format is sent: the answer
            // is plain text, in the form the system prompt asks for (D-118).
            output_config: { effort: "low" },
          },
          // One attempt inside the time limit: the wrapper retries on a later request (D-116).
          { signal, timeout: MODEL_TIMEOUT_MS, maxRetries: 0 },
        )
        .catch((error: unknown) => {
          throw new ProviderError(anthropicErrorReason(error));
        });

      if (response.stop_reason === "refusal") throw new ProviderError("the model declined to answer");
      if (response.stop_reason === "max_tokens") throw new ProviderError("the answer was cut off at the token limit");
      const answer = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
      return parseAnswer(task, answer);
    },
  };
}

/** A short reason for an SDK error, for `model_calls.check_reason`. Never the error's message, which can hold request details. */
export function anthropicErrorReason(error: unknown): string {
  if (error instanceof Anthropic.APIUserAbortError) return "call aborted at the time limit";
  if (error instanceof Anthropic.APIConnectionTimeoutError) return "call timed out";
  if (error instanceof Anthropic.AuthenticationError) return "call failed: the API key was not accepted";
  if (error instanceof Anthropic.RateLimitError) return "call failed: rate limited";
  if (error instanceof Anthropic.APIConnectionError) return "call failed: no connection";
  if (error instanceof Anthropic.APIError) return `call failed: HTTP ${error.status ?? "error"}`;
  return "call failed";
}
