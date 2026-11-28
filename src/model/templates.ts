// The template for each sentence a model may write (docs/contract.md, section 9).
// A template writes the same kind of sentence from the same facts, with no model:
// it is what is shown when a call fails, is slow or is rejected, and it is all there
// is until the model layer exists (tasks 4.1 to 4.3). Pure functions of the facts.
import type { ComparisonFacts, FactsFor, ModelTask, Sentence, SlotFacts } from "@/contract";

const acheWord = { neck: "neck", shoulder: "shoulders" } as const;

const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * One or two sentences, at most 240 characters. Never a missed slot (D-066).
 * - "now": the opening, then Jessica's welcome, with "and have energy" only with `energy` (D-066).
 * - a later slot: "Your next free slot is <label>[, at a time when you usually have energy]: <n> exercises, <m> minutes."
 */
export function slotSentenceText(facts: SlotFacts): string {
  const aches = list(facts.aches.map((a) => `tight ${acheWord[a.ache]} ${a.reportedDayLabel === "today" || a.reportedDayLabel === "yesterday" ? a.reportedDayLabel : `on ${a.reportedDayLabel}`}`));
  const opening = aches ? `${capitalise(aches)}, ${facts.memberFirstName}.` : `${facts.memberFirstName}, your routine is ready.`;
  if (facts.proposedSlotLabel === "now") {
    return `${opening} Now it is a good moment! Let's start. You are available${facts.energy ? " and have energy" : ""}!`;
  }
  // With `energy`, the slot was also picked outside the member's low-energy hours (D-053). Only that is said: no sleep time, no number.
  const withEnergy = facts.energy ? ", at a time when you usually have energy" : "";
  const routine = `${facts.exerciseCount} ${facts.exerciseCount === 1 ? "exercise" : "exercises"}, ${facts.minutes} minutes`;
  return `${opening} Your next free slot is ${facts.proposedSlotLabel}${withEnergy}: ${routine}.`;
}

/** Two sentences, at most 280 characters in all. The first is about today, the second about an earlier day. */
export function comparisonSentences(facts: ComparisonFacts): [string, string] {
  const { today } = facts;
  const withCircle = today.circleJoined ? ", with someone from your circle there" : "";
  const first = `Today ${today.metForm} of ${today.target} reps met the form and you earned ${today.berries} berries${withCircle}.`;

  // The most recent earlier day with a session.
  const earlier = facts.earlierDays.findLast((d) => d.detected > 0);
  if (!earlier) return [first, "There is no earlier session to compare it with yet."];
  const when = earlier.dayLabel === "yesterday" ? "Yesterday" : `On ${earlier.dayLabel}`;
  const sample = earlier.isSample ? ", in the sample data," : "";
  const direction =
    today.metForm > earlier.metForm ? "so today is up" : today.metForm < earlier.metForm ? "so today is down" : "the same as today";
  return [first, `${when}${sample} it was ${earlier.metForm} of ${earlier.target}, ${direction}.`];
}

const text = {
  slot_sentence: (facts: SlotFacts) => slotSentenceText(facts),
  day_comparison: (facts: ComparisonFacts) => comparisonSentences(facts).join(" "),
} as const;

/** The sentence as the screens receive it when no model wrote it. */
export function templateSentence<T extends ModelTask>(task: T, facts: FactsFor<T>): Sentence {
  return { text: (text[task] as (f: FactsFor<T>) => string)(facts), source: "template", callId: null };
}
