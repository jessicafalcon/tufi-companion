import { describe, expect, it } from "vitest";
import { BLOCKED_WORDS, ComparisonFacts, ComparisonOutput, Sentence, SlotFacts, SlotOutput } from "@/contract";
import { comparisonFacts, slotFacts } from "@/domain/facts";
import { outputCheck } from "./check-config";
import { comparisonSentences, slotSentenceText, templateSentence } from "./templates";

/** The demo's facts since D-066: no missed slot is ever a fact, the member is free now. */
const demoSlot: SlotFacts = {
  memberFirstName: "Nicolas",
  aches: [
    { ache: "neck", reportedDayLabel: "Wednesday" },
    { ache: "shoulder", reportedDayLabel: "today" },
  ],
  skippedSlotLabel: null,
  proposedSlotLabel: "now",
  exerciseCount: 3,
  minutes: 10,
  validated: true,
};

const demoComparison: ComparisonFacts = {
  today: { detected: 18, metForm: 15, target: 18, berries: 97, circleJoined: true },
  earlierDays: [
    { dayLabel: "Wednesday", detected: 18, metForm: 11, target: 18, isSample: true },
    { dayLabel: "Thursday", detected: 0, metForm: 0, target: 18, isSample: true },
    { dayLabel: "yesterday", detected: 18, metForm: 13, target: 18, isSample: true },
  ],
};

/** Every number in the text must be a number in the facts (as the output check of task 4.3 will demand). */
function numbersNotInFacts(text: string, facts: unknown): string[] {
  const allowed = new Set(JSON.stringify(facts).match(/\d+/g) ?? []);
  return (text.match(/\d+/g) ?? []).filter((n) => !allowed.has(n));
}
const blocked = (text: string) => BLOCKED_WORDS.filter((word) => new RegExp(`\\b${word}\\b`, "i").test(text));

describe("the slot sentence template", () => {
  const check = outputCheck();

  it("welcomes a 'now' slot in Jessica's words, with 'and have energy' only with the energy fact (D-066)", () => {
    expect(slotSentenceText({ ...demoSlot, energy: true })).toBe(
      "Tight neck on Wednesday and tight shoulders today, Nicolas. Now it is a good moment! Let's start. You are available and have energy!",
    );
    expect(slotSentenceText(demoSlot)).toBe("Tight neck on Wednesday and tight shoulders today, Nicolas. Now it is a good moment! Let's start. You are available!");
    expect(slotSentenceText({ ...demoSlot, aches: [] })).toBe("Nicolas, your routine is ready. Now it is a good moment! Let's start. You are available!");
  });

  it("names a later slot when the member is not free now", () => {
    expect(slotSentenceText({ ...demoSlot, proposedSlotLabel: "this afternoon at 16:10" })).toBe(
      "Tight neck on Wednesday and tight shoulders today, Nicolas. Your next free slot is this afternoon at 16:10: 3 exercises, 10 minutes.",
    );
    expect(slotSentenceText({ ...demoSlot, aches: [], exerciseCount: 1, proposedSlotLabel: "tomorrow at 07:00" })).toBe(
      "Nicolas, your routine is ready. Your next free slot is tomorrow at 07:00: 1 exercise, 10 minutes.",
    );
  });

  it("never mentions a missed slot, even for facts that still carry one (D-066)", () => {
    for (const skippedSlotLabel of ["this morning at 10:00", "this afternoon at 16:02"]) {
      for (const proposedSlotLabel of ["now", "this evening at 20:05", "tomorrow at 07:00"]) {
        for (const energy of [undefined, true as const]) {
          const text = slotSentenceText({ ...demoSlot, skippedSlotLabel, proposedSlotLabel, ...(energy && { energy }) });
          expect(text).not.toMatch(/miss|skip|slipped|10:00|16:02/i);
        }
      }
    }
  });

  it("fits the output schema, uses only numbers from the facts, no blocked word, and passes the output check", () => {
    const cases: SlotFacts[] = [
      demoSlot,
      { ...demoSlot, energy: true },
      { ...demoSlot, aches: [] },
      { ...demoSlot, proposedSlotLabel: "this evening at 20:05" },
      { ...demoSlot, proposedSlotLabel: "this afternoon at 15:25", energy: true },
      // The longest case: both aches, a long name, a slot tomorrow, with energy.
      { ...demoSlot, memberFirstName: "Maximilien", proposedSlotLabel: "tomorrow at 08:30", energy: true },
    ];
    for (const facts of cases) {
      const text = slotSentenceText(facts);
      expect(SlotFacts.safeParse(facts).success).toBe(true);
      expect(SlotOutput.safeParse({ text }).success).toBe(true);
      expect(numbersNotInFacts(text, facts)).toEqual([]);
      expect(blocked(text)).toEqual([]);
      expect(check("slot_sentence", facts, text)).toEqual({ ok: true });
    }
  });

  it("with the energy fact for a later slot, says the time is one when the member usually has energy, and nothing about sleep (D-053)", () => {
    expect(slotSentenceText({ ...demoSlot, proposedSlotLabel: "this afternoon at 15:25", energy: true })).toBe(
      "Tight neck on Wednesday and tight shoulders today, Nicolas. Your next free slot is this afternoon at 15:25, at a time when you usually have energy: 3 exercises, 10 minutes.",
    );
    for (const proposedSlotLabel of ["now", "tomorrow at 08:30"]) {
      expect(slotSentenceText({ ...demoSlot, proposedSlotLabel, energy: true })).not.toMatch(/sleep|slept|night|tired|bed/i);
    }
  });

  it("comes back as a Sentence marked as a template, with no model call", () => {
    const sentence = templateSentence("slot_sentence", demoSlot);
    expect(Sentence.parse(sentence)).toEqual({ text: slotSentenceText(demoSlot), source: "template", callId: null });
  });
});

describe("the day comparison template", () => {
  it("writes two sentences: today, then the last earlier day with a session, named as sample data", () => {
    expect(comparisonSentences(demoComparison)).toEqual([
      "Today 15 of 18 reps met the form and you earned 97 berries, with someone from your circle there.",
      "Yesterday, in the sample data, it was 13 of 18, so today is up.",
    ]);
  });

  it("says down, the same, or that there is nothing to compare", () => {
    const today = (metForm: number) => ({ ...demoComparison, today: { ...demoComparison.today, metForm, circleJoined: false, berries: 60 } });
    expect(comparisonSentences(today(9))[1]).toBe("Yesterday, in the sample data, it was 13 of 18, so today is down.");
    expect(comparisonSentences(today(13))[1]).toBe("Yesterday, in the sample data, it was 13 of 18, the same as today.");
    expect(comparisonSentences({ ...today(9), earlierDays: [] })).toEqual([
      "Today 9 of 18 reps met the form and you earned 60 berries.",
      "There is no earlier session to compare it with yet.",
    ]);
    const real = { ...demoComparison, earlierDays: [{ dayLabel: "Tuesday", detected: 12, metForm: 10, target: 18, isSample: false }] };
    expect(comparisonSentences(real)[1]).toBe("On Tuesday it was 10 of 18, so today is up.");
  });

  it("fits the output schema, uses only numbers from the facts and no blocked word", () => {
    const sentences = comparisonSentences(demoComparison);
    expect(ComparisonOutput.safeParse({ sentences }).success).toBe(true);
    expect(numbersNotInFacts(sentences.join(" "), demoComparison)).toEqual([]);
    expect(blocked(sentences.join(" "))).toEqual([]);
    expect(templateSentence("day_comparison", demoComparison)).toEqual({ text: sentences.join(" "), source: "template", callId: null });
  });
});

describe("the facts the sentences are written from", () => {
  const now = "2026-11-28T15:05:30.000Z"; // Saturday, 16:05 in Paris
  const base = {
    memberFirstName: "Nicolas",
    history: [
      { ache: "neck" as const, reportedOn: "2026-11-25" },
      { ache: "shoulder" as const, reportedOn: "2026-11-28" },
    ],
    now,
    exerciseCount: 3,
    minutes: 10,
    validated: true,
  };
  const missed = { start: "2026-11-28T09:00:00.000Z", reason: "passed" as const };

  it("gives the demo's slot facts: free now, and no missed slot although the 10:00 slot passed (D-066)", () => {
    const day = { proposedSlot: { start: "2026-11-28T15:05:00.000Z", end: "2026-11-28T15:15:00.000Z", ruleVersion: "slot-1@x" }, skippedSlots: [missed] };
    expect(slotFacts({ ...base, day })).toEqual(demoSlot);
  });

  it("labels a later slot by its time, and never names a missed or declined slot (D-066)", () => {
    const declined = { start: "2026-11-28T15:05:00.000Z", reason: "declined" as const };
    const day = { proposedSlot: { start: "2026-11-28T15:15:00.000Z", end: "2026-11-28T15:25:00.000Z", ruleVersion: "slot-1@x" }, skippedSlots: [missed, declined] };
    expect(slotFacts({ ...base, day })).toMatchObject({ proposedSlotLabel: "this afternoon at 16:15", skippedSlotLabel: null });
    expect(slotFacts({ ...base, day: { ...day, skippedSlots: [declined] } })?.skippedSlotLabel).toBeNull();
    // A slot proposed as "now" is still "now" after its ten minutes; one proposed for a set time is named by its time (D-123).
    const nowSlot = { proposedSlot: { start: "2026-11-28T14:40:00.000Z", end: "2026-11-28T14:50:00.000Z", isNow: true }, skippedSlots: [missed] };
    expect(slotFacts({ ...base, day: nowSlot })).toEqual(demoSlot);
    expect(slotFacts({ ...base, day: { ...nowSlot, proposedSlot: { ...nowSlot.proposedSlot, isNow: false } } })).toMatchObject({ proposedSlotLabel: "this afternoon at 15:40" });
    const tomorrow = { proposedSlot: { start: "2026-11-29T06:00:00.000Z", end: "2026-11-29T06:10:00.000Z", ruleVersion: "slot-1@x" }, skippedSlots: [] };
    expect(slotFacts({ ...base, day: tomorrow })).toMatchObject({ proposedSlotLabel: "tomorrow at 07:00", skippedSlotLabel: null });
  });

  it("carries `energy` only when the slot's reason is 'free_and_energy', and no key at all otherwise (D-053)", () => {
    const slot = { start: "2026-11-28T15:05:00.000Z", end: "2026-11-28T15:15:00.000Z", ruleVersion: "slot-1@x" };
    const withReason = (reason?: "free" | "free_and_energy") => slotFacts({ ...base, day: { proposedSlot: { ...slot, ...(reason && { reason }) }, skippedSlots: [missed] } });
    expect(withReason("free_and_energy")).toStrictEqual({ ...demoSlot, energy: true });
    // The same facts as before D-053, key for key, so a sentence stored for them is still found.
    expect(withReason("free")).toStrictEqual(demoSlot);
    expect(withReason()).toStrictEqual(demoSlot);
  });

  it("has nothing to say when no slot is proposed, or before today has a session", () => {
    expect(slotFacts({ ...base, day: { proposedSlot: null, skippedSlots: [] } })).toBeNull();
    expect(comparisonFacts({ today: null, earlierDays: [] }, "2026-11-28")).toBeNull();
  });

  it("gives the comparison facts from a scorecard", () => {
    const totals = [6, 5, 4].map((metForm, i) => ({ exerciseId: `e${i}`, detected: 6, metForm, target: 6 }));
    const berries = { showedUp: 10, form: 58, finished: 20, base: 88, boost: 9, total: 97, rewarded: true };
    const earlierDays = [
      { day: "2026-11-25", detected: 18, metForm: 11, target: 18, berries: 73, isSample: true },
      { day: "2026-11-26", detected: 0, metForm: 0, target: 18, berries: 0, isSample: true },
      { day: "2026-11-27", detected: 18, metForm: 13, target: 18, berries: 81, isSample: true },
    ];
    expect(comparisonFacts({ today: { totals, berries, circleJoined: true }, earlierDays }, "2026-11-28")).toEqual(demoComparison);
  });
});
