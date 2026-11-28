// The Anthropic provider against a faked SDK client. No live call is made here.
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODEL_TIMEOUT_MS } from "@/contract";
import { providerFromEnv } from "../index";
import { demoComparisonFacts, demoSlotFacts, fakeAnthropicClient } from "../testing/fakes";
import { ProviderError } from "../provider";
import { anthropicClientOptions, anthropicErrorReason, anthropicProvider, DEFAULT_ANTHROPIC_MODEL, parseAnswer, thinkingOff } from "./anthropic";

describe("hackathon gateway configuration", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("passes the gateway URL and key together without changing direct Anthropic defaults", () => {
    vi.stubEnv("HACKATHON_AI_BASE_URL", "");
    vi.stubEnv("HACKATHON_AI_KEY", "");
    expect(anthropicClientOptions()).toEqual({});
    vi.stubEnv("HACKATHON_AI_BASE_URL", "https://gateway.example/");
    vi.stubEnv("HACKATHON_AI_KEY", "test-gateway-key");
    expect(anthropicClientOptions()).toEqual({ baseURL: "https://gateway.example", apiKey: "test-gateway-key" });
  });

  it("refuses incomplete gateway credentials instead of sending a key to the direct API", () => {
    vi.stubEnv("HACKATHON_AI_BASE_URL", "");
    vi.stubEnv("HACKATHON_AI_KEY", "test-gateway-key");
    expect(anthropicClientOptions).toThrow(/both be configured/);
    vi.stubEnv("HACKATHON_AI_BASE_URL", "https://gateway.example");
    vi.stubEnv("HACKATHON_AI_KEY", "");
    expect(anthropicClientOptions).toThrow(/both be configured/);
  });

  it("refuses malformed or insecure gateway URLs", () => {
    vi.stubEnv("HACKATHON_AI_KEY", "test-gateway-key");
    for (const url of ["not a URL", "http://gateway.example", "https://user:password@gateway.example"]) {
      vi.stubEnv("HACKATHON_AI_BASE_URL", url);
      expect(anthropicClientOptions).toThrow(/valid HTTPS URL/);
    }
  });
});

const signal = new AbortController().signal;
const answered = (text: string, stop_reason = "end_turn") => fakeAnthropicClient(() => ({ stop_reason, text }));

describe("the Anthropic provider", () => {
  it("sends one request: the model, the task's prompt, the facts as JSON, no output format, low effort, one attempt inside the time limit", async () => {
    const { client, requests } = answered("You are free now, Nicolas.");
    const output = await anthropicProvider({ client }).generate("slot_sentence", demoSlotFacts, { signal });
    expect(output).toEqual({ text: "You are free now, Nicolas." });

    expect(requests).toHaveLength(1);
    const { body, options } = requests[0];
    expect(body.model).toBe("claude-haiku-5-5");
    // Built for speed: thinking off, room for the answer only, and plain text asked for.
    expect(body.thinking).toEqual({ type: "disabled" });
    expect(body.max_tokens).toBe(200);
    expect(body.output_config).toEqual({ effort: "low" });
    expect(JSON.stringify(body)).not.toMatch(/json_schema|"format"/);
    expect(body.system).toMatch(/propose the member's next slot/);
    // D-066: the missed slot is never mentioned, and a "now" slot is welcomed in Jessica's words.
    expect(body.system).toMatch(/Never mention a missed, earlier or declined slot/);
    expect(body.system).not.toMatch(/Say the member missed that slot|the missed slot if there is one|was skipped|the skipped slot/);
    expect(body.system).toMatch(/When the slot is "now", welcome the member to start: say that now is a good moment, that they can start, and that they are available; only when the facts have "energy": true, add that they have energy\./);
    expect(body.system).toMatch(/Answer with the text of the sentence or sentences only: no JSON, no label, nothing before or after it\.$/);
    expect(body.messages).toEqual([{ role: "user", content: JSON.stringify(demoSlotFacts) }]);
    // Nothing the newer models reject, and nothing that is not needed: no sampling parameters, no tools, no streaming.
    for (const key of ["temperature", "top_p", "top_k", "tools", "stream", "betas", "output_format"]) expect(body).not.toHaveProperty(key);
    expect(options).toEqual({ signal, timeout: MODEL_TIMEOUT_MS, maxRetries: 0 });
  });

  it("asks for the comparison's two sentences on two lines, with the same settings, and returns them in the contract's shape", async () => {
    const { client, requests } = answered("Today 15 of 18 reps met the form.\nYesterday it was 13 of 18.");
    const output = await anthropicProvider({ client }).generate("day_comparison", demoComparisonFacts, { signal });
    expect(output).toEqual({ sentences: ["Today 15 of 18 reps met the form.", "Yesterday it was 13 of 18."] });
    const { body } = requests[0];
    expect(body.system).toMatch(/exactly two short sentences: about 80 characters each, about 160 in all, and never more than 280\./);
    expect(body.system).toMatch(/each on its own line: the first sentence on the first line and the second on the second line\. No JSON, no numbering, no blank line, nothing before or after them\.$/);
    expect(body).toMatchObject({ model: "claude-haiku-5-5", thinking: { type: "disabled" }, max_tokens: 200, output_config: { effort: "low" } });
    expect(JSON.stringify(body)).not.toMatch(/json_schema|"format"/);
  });

  it("turns thinking off in the way each model accepts, and leaves the field out for models that always think", async () => {
    expect(thinkingOff("claude-haiku-5-5")).toEqual({ thinking: { type: "disabled" } });
    expect(thinkingOff("claude-opus-5")).toEqual({ thinking: { type: "disabled" } });
    expect(thinkingOff("claude-sonnet-5")).toEqual({ thinking: { type: "disabled" } });
    expect(thinkingOff("claude-sonnet-5-5")).toEqual({ thinking: { type: "between_tools" } });
    for (const model of ["claude-opus-5-5", "claude-fable-5-2", "claude-mythos-5-2"]) expect(thinkingOff(model)).toEqual({});

    const { client, requests } = answered("You are free now.");
    await anthropicProvider({ client, model: "claude-opus-5-5" }).generate("slot_sentence", demoSlotFacts, { signal });
    expect(requests[0].body).not.toHaveProperty("thinking");
    expect(requests[0].body.max_tokens).toBe(200);
  });

  it("takes the model from MODEL_NAME, and a fast Claude model when it is empty", () => {
    expect(DEFAULT_ANTHROPIC_MODEL).toBe("claude-haiku-5-5");
    expect(anthropicProvider({ model: "" }).model).toBe("claude-haiku-5-5");
    expect(anthropicProvider({ model: "claude-opus-5-5" }).model).toBe("claude-opus-5-5");
    expect(providerFromEnv("anthropic", "claude-sonnet-5-5")).toMatchObject({ name: "anthropic", model: "claude-sonnet-5-5" });
    expect(providerFromEnv("recorded", "")).toMatchObject({ name: "recorded", repeatable: true });
    expect(providerFromEnv("recorded", "").model).toMatch(/^recorded-1@[0-9a-f]{8}$/);
    expect(providerFromEnv("anthropic", "").repeatable).toBeUndefined();
    expect(providerFromEnv("", "")).toMatchObject({ name: "recorded" });
    expect(() => providerFromEnv("bedrock", "")).toThrow(/not built yet/);
    expect(() => providerFromEnv("openai", "")).toThrow();
  });

  it("fails with a plain reason when the model declines, is cut off, or answers nothing", async () => {
    const reason = async (text: string, stop: string) =>
      anthropicProvider({ client: answered(text, stop).client })
        .generate("slot_sentence", demoSlotFacts, { signal })
        .then(() => "no error", (error: { reason: string }) => error.reason);
    expect(await reason("", "refusal")).toBe("the model declined to answer");
    expect(await reason("You are free now, Nicolas: 3 exerc", "max_tokens")).toBe("the answer was cut off at the token limit");
    expect(await reason("", "end_turn")).toBe("the answer was empty");
    expect(await reason("  \n \n", "end_turn")).toBe("the answer was empty");
  });

  it("turns an SDK error into a short reason that holds no request detail", async () => {
    const { client } = fakeAnthropicClient(() => Promise.reject(new Anthropic.APIConnectionTimeoutError({ message: "Request timed out." })));
    await expect(anthropicProvider({ client }).generate("slot_sentence", demoSlotFacts, { signal })).rejects.toMatchObject({ name: "ProviderError", reason: "call timed out" });
    expect(anthropicErrorReason(new Anthropic.APIUserAbortError())).toBe("call aborted at the time limit");
    expect(anthropicErrorReason(new Anthropic.APIConnectionError({ message: "x" }))).toBe("call failed: no connection");
    expect(anthropicErrorReason(new Anthropic.AuthenticationError(401, undefined, "invalid x-api-key", new Headers()))).toBe("call failed: the API key was not accepted");
    expect(anthropicErrorReason(new Anthropic.RateLimitError(429, undefined, "slow down", new Headers()))).toBe("call failed: rate limited");
    expect(anthropicErrorReason(new Anthropic.InternalServerError(500, undefined, "boom", new Headers()))).toBe("call failed: HTTP 500");
    expect(anthropicErrorReason(new Error("anything else"))).toBe("call failed");
  });
});

describe("reading the plain-text answer", () => {
  const first = "Today 15 of 18 reps met the form.";
  const second = "Yesterday, in the sample data, it was 13 of 18.";
  const refused = (task: "slot_sentence" | "day_comparison", answer: string) => {
    try {
      parseAnswer(task, answer);
      return "accepted";
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderError);
      return (error as ProviderError).reason;
    }
  };

  it("slot sentence: the whole answer is the text", () => {
    expect(parseAnswer("slot_sentence", "You are free now, Nicolas: 3 exercises, 10 minutes.")).toEqual({ text: "You are free now, Nicolas: 3 exercises, 10 minutes." });
  });

  it("slot sentence: surrounding whitespace and one pair of surrounding quotes are dropped; a line break inside becomes a space", () => {
    expect(parseAnswer("slot_sentence", "\n  You are free now, Nicolas.  \n")).toEqual({ text: "You are free now, Nicolas." });
    expect(parseAnswer("slot_sentence", '"You are free now, Nicolas."')).toEqual({ text: "You are free now, Nicolas." });
    expect(parseAnswer("slot_sentence", "“You are free now, Nicolas.”")).toEqual({ text: "You are free now, Nicolas." });
    expect(parseAnswer("slot_sentence", "You missed this morning at 10:00.\nYou are free now, Nicolas.")).toEqual({ text: "You missed this morning at 10:00. You are free now, Nicolas." });
    // Quotes inside the sentence are part of it.
    expect(parseAnswer("slot_sentence", 'You said "later", Nicolas, and now is later.')).toEqual({ text: 'You said "later", Nicolas, and now is later.' });
  });

  it("comparison: two lines are the two sentences; blank lines, spaces, Windows line ends and quotes around a line are dropped", () => {
    const expected = { sentences: [first, second] };
    expect(parseAnswer("day_comparison", `${first}\n${second}`)).toEqual(expected);
    expect(parseAnswer("day_comparison", `\n  ${first}  \n\n${second}\n`)).toEqual(expected);
    expect(parseAnswer("day_comparison", `${first}\r\n${second}`)).toEqual(expected);
    expect(parseAnswer("day_comparison", `"${first}"\n"${second}"`)).toEqual(expected);
  });

  it("comparison: one sentence is refused", () => {
    expect(refused("day_comparison", first)).toBe("the answer had 1 line, not the two sentences on two lines that were asked for");
  });

  it("comparison: two sentences on one line are refused too, because the code does not guess where a sentence ends", () => {
    expect(refused("day_comparison", `${first} ${second}`)).toBe("the answer had 1 line, not the two sentences on two lines that were asked for");
  });

  it("comparison: three sentences are refused", () => {
    expect(refused("day_comparison", `${first}\n${second}\nKeep it up.`)).toBe("the answer had 3 lines, not the two sentences on two lines that were asked for");
  });

  it("comparison and slot: empty text is refused", () => {
    for (const answer of ["", "   ", "\n\n", '""']) {
      expect(refused("day_comparison", answer)).toBe("the answer was empty");
      expect(refused("slot_sentence", answer)).toBe("the answer was empty");
    }
  });

  it("an answer that is JSON or a code block after all is refused, so it is never shown as it stands", () => {
    const reason = "the answer was JSON or code, not the plain text that was asked for";
    expect(refused("slot_sentence", '{"text": "You are free now."}')).toBe(reason);
    expect(refused("slot_sentence", "```\nYou are free now.\n```")).toBe(reason);
    expect(refused("day_comparison", `["${first}", "${second}"]`)).toBe(reason);
    expect(refused("day_comparison", `{"first": "${first}",\n"second": "${second}"}`)).toBe(reason);
  });

  it("through the provider: a one-line comparison ends as a ProviderError, so the wrapper shows the template", async () => {
    const { client } = answered(first);
    await expect(anthropicProvider({ client }).generate("day_comparison", demoComparisonFacts, { signal })).rejects.toMatchObject({
      name: "ProviderError",
      reason: "the answer had 1 line, not the two sentences on two lines that were asked for",
    });
  });
});
