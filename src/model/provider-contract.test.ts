// The provider contract, run for every provider there is.
//   recorded            always, with a recording made for this test
//   anthropic (faked)   always, against a stand-in for the SDK client: no network
//   anthropic (live)    only when ANTHROPIC_API_KEY is set; otherwise skipped, and the report says so
import { factsHash } from "./facts-hash";
import { anthropicProvider } from "./providers/anthropic";
import { recordedProvider, type Recording } from "./providers/recorded";
import { fakeAnthropicClient } from "./testing/fakes";
import { contractFacts, describeProviderContract } from "./testing/provider-contract";

// Sentences written by hand for this test. They stand in for a model's output; they are not one.
const slotText = "You missed the slot this morning at 10:00, Nicolas, but you are free now: 3 exercises, 10 minutes for that tight neck and shoulders.";
const comparisonTexts = ["Today 15 of 18 reps met the form, and someone from your circle was there.", "Yesterday, in the sample data, it was 13 of 18."];

const recording: Recording = {
  version: "recorded-contract-test",
  outputs: [
    { task: "slot_sentence", facts: contractFacts.slot_sentence, factsHash: factsHash("slot_sentence", contractFacts.slot_sentence), output: { text: slotText }, recordedFrom: "written by hand for the contract test" },
    { task: "day_comparison", facts: contractFacts.day_comparison, factsHash: factsHash("day_comparison", contractFacts.day_comparison), output: { sentences: comparisonTexts }, recordedFrom: "written by hand for the contract test" },
  ],
};

describeProviderContract("recorded", () => recordedProvider(recording));

describeProviderContract("anthropic, against a faked SDK client", () => {
  // The fake answers as the API would for a plain-text request: the sentence, or two lines.
  const { client } = fakeAnthropicClient((request) => {
    const isSlot = String(request.system).includes("propose the member's next slot");
    return { stop_reason: "end_turn", text: isSlot ? slotText : comparisonTexts.join("\n") };
  });
  return anthropicProvider({ client });
});

describeProviderContract("anthropic, live", () => anthropicProvider({ model: process.env.MODEL_NAME }), {
  skip: process.env.ANTHROPIC_API_KEY ? undefined : "ANTHROPIC_API_KEY is not set, so no live call was made",
  timeoutMs: 15_000,
});
