// The output check, case by case. Pure: no provider, no database.
import { describe, expect, it } from "vitest";
import { BLOCKED_WORDS, type ComparisonFacts, type SlotFacts } from "@/contract";
import { checkOutput } from "./check";
import { loadCheckConfig } from "./check-config";
import { comparisonSentences, slotSentenceText } from "./templates";
import { demoComparisonFacts, demoSlotFacts } from "./testing/fakes";

const config = loadCheckConfig();
const slot = (text: string, facts: SlotFacts = demoSlotFacts) => checkOutput("slot_sentence", facts, text, config);
const comparison = (text: string, facts: ComparisonFacts = demoComparisonFacts) => checkOutput("day_comparison", facts, text, config);
const reason = (verdict: ReturnType<typeof slot>) => (verdict.ok ? "passes" : verdict.reason);
const later = { ...demoSlotFacts, skippedSlotLabel: "this afternoon at 16:05", proposedSlotLabel: "this afternoon at 16:15" };

describe("good sentences pass", () => {
  it.each([
    ["the template's own sentence", slotSentenceText(demoSlotFacts)],
    ["a warm rewrite", "Your neck was tight on Wednesday and your shoulders today, Nicolas. You missed this morning at 10:00, but you are free now: 3 exercises, 10 minutes."],
    ["starting with an ordinary capitalised word", "Good news, Nicolas: you are free now. Three exercises, ten minutes."],
    ["numbers written as words, when they are the facts' numbers", "Nicolas, you have ten minutes now for three exercises."],
    ["the facts' time copied as written", "You missed the slot this morning at 10:00, Nicolas. You are free now for 10 minutes."],
    ["a time on the hour said shorter", "You missed the slot at 10 this morning, Nicolas, and you are free now."],
    ["a time on the hour with am", "You missed the 10 am slot, Nicolas. You are free now: 3 exercises."],
    ["the allowed names", "Tufi saw in your Mo history that your neck was tight on Wednesday. Alan's team validated the routine: 3 exercises, 10 minutes, now."],
    ["a possessive of the member's name", "Nicolas's routine is ready now: 3 exercises in 10 minutes."],
    ["contractions and the pronoun I", "You're free now, Nicolas. Let's do it: I have 3 exercises ready, 10 minutes."],
    ["'one' as a pronoun, not a number", "No one else needs to know, Nicolas: you are free now, and this one takes 10 minutes."],
    ["a colon before a capital", "Free now, Nicolas: Three exercises, 10 minutes."],
    ["typographic quotes and a dash", "You’re free now, Nicolas — 3 exercises, 10 minutes."],
    ["a word that only looks like a blocked one", "Your shoulders will thank you, Nicolas: 3 exercises now, a healthy 10 minutes."],
  ])("%s", (_name, text) => {
    expect(reason(slot(text))).toBe("passes");
  });

  it("a later slot, with both of the facts' times", () => {
    expect(reason(slot("You skipped 16:05, Nicolas. Your next free slot is this afternoon at 16:15: 3 exercises, 10 minutes.", later))).toBe("passes");
  });

  it("the template's sentence for a slot picked by energy, and a model's rewrite of it (D-053)", () => {
    const energyNow = { ...demoSlotFacts, energy: true as const };
    const energyLater = { ...later, energy: true as const };
    expect(reason(slot(slotSentenceText(energyNow), energyNow))).toBe("passes");
    expect(reason(slot(slotSentenceText(energyLater), energyLater))).toBe("passes");
    expect(reason(slot("Nicolas, you are free now, and it is a time when you usually have energy: 3 exercises, 10 minutes.", energyNow))).toBe("passes");
    // A sleep figure is never a fact, so a sentence that states one is rejected.
    expect(slot("Nicolas, you slept 367 minutes, so now is a good time: 3 exercises, 10 minutes.", energyNow).ok).toBe(false);
  });

  it("the seeded member's name, Jessica (D-067): the template's sentences and a rewrite pass with her name in the facts", () => {
    const jessica: SlotFacts = { ...demoSlotFacts, memberFirstName: "Jessica", skippedSlotLabel: null, energy: true };
    const welcome = "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available and have energy!";
    expect(slotSentenceText(jessica)).toBe(welcome);
    expect(reason(slot(welcome, jessica))).toBe("passes");
    const jessicaLater: SlotFacts = { ...jessica, proposedSlotLabel: "this afternoon at 16:15" };
    expect(reason(slot(slotSentenceText(jessicaLater), jessicaLater))).toBe("passes");
    expect(reason(slot("Jessica, you are free now, and it is a time when you usually have energy: 3 exercises, 10 minutes.", jessica))).toBe("passes");
    expect(reason(slot("Jessica's routine is ready now: 3 exercises in 10 minutes.", jessica))).toBe("passes");
    // The old name is now a name the facts do not hold.
    expect(reason(slot("Now it is a good moment, Nicolas! Let's start.", jessica))).toBe('the name "Nicolas" is not in the facts');
    // The comparison has no name in its facts; its template's sentences pass as before.
    expect(reason(comparison(comparisonSentences(demoComparisonFacts).join(" ")))).toBe("passes");
  });

  it("the comparison template's own sentences, and a rewrite with a day label from the facts", () => {
    expect(reason(comparison(comparisonSentences(demoComparisonFacts).join(" ")))).toBe("passes");
    expect(reason(comparison("Today 15 of your 18 reps met the form, and you earned 97 berries with someone from your circle there. On Wednesday, in the sample data, it was 11 of 18."))).toBe("passes");
    expect(reason(comparison("Fifteen of eighteen reps met the form today. Yesterday, in the sample data, it was thirteen."))).toBe("passes");
  });

  it("every template sentence passes for a range of facts", () => {
    for (const exerciseCount of [1, 2, 3]) {
      for (const proposedSlotLabel of ["now", "this evening at 20:05", "tomorrow at 07:00"]) {
        for (const skippedSlotLabel of [null, "this morning at 10:00"]) {
          const facts = { ...demoSlotFacts, exerciseCount, proposedSlotLabel, skippedSlotLabel };
          expect(reason(slot(slotSentenceText(facts), facts))).toBe("passes");
        }
      }
    }
    for (const metForm of [0, 9, 13, 18]) {
      const facts = { ...demoComparisonFacts, today: { ...demoComparisonFacts.today, metForm } };
      expect(reason(comparison(comparisonSentences(facts).join(" "), facts))).toBe("passes");
    }
  });
});

describe("a number that is not in the facts is rejected", () => {
  it.each([
    ["an invented count", "You are free now, Nicolas: 4 exercises, 10 minutes.", 'the number "4" is not in the facts'],
    ["an invented duration", "You are free now, Nicolas: 3 exercises in 15 minutes.", 'the number "15" is not in the facts'],
    ["an invented number written as a word", "You are free now, Nicolas: three exercises, twelve minutes.", 'the number "twelve" is not in the facts'],
    ["a compound number word", "Nicolas, you are free now for twenty-five minutes.", 'the number "twenty five" is not in the facts'],
    ["an invented time", "You missed the slot this morning at 10:30, Nicolas.", 'the number "10:30" is not in the facts'],
    ["a time reworded to the 12-hour clock", "Your next free slot is at 4:15 pm, Nicolas: 3 exercises.", 'the number "4:15" is not in the facts'],
    ["a counted 'one'", "You are free now, Nicolas, for one exercise.", 'the number "one" is not in the facts'],
    ["a decimal", "You are free now, Nicolas: 3 exercises, 10.5 minutes.", 'the number "10.5" is not in the facts'],
    ["an ordinal", "This is your 2nd slot today, Nicolas.", 'the number "2" is not in the facts'],
  ])("%s", (_name, text, expected) => {
    expect(reason(slot(text, text.includes("4:15") ? later : demoSlotFacts))).toBe(expected);
  });

  it("the hour alone is not accepted for a time that is not on the hour", () => {
    expect(reason(slot("Your next slot is at 16, Nicolas.", later))).toBe('the number "16" is not in the facts');
  });

  it("a computed percentage or difference is not in the facts", () => {
    expect(reason(comparison("Today 83% of your reps met the form. That is 2 more than yesterday."))).toBe('the number "83%" is not in the facts');
    expect(reason(comparison("Today 15 of 18 reps met the form. That is 2 more than yesterday."))).toBe('the number "2" is not in the facts');
    expect(reason(comparison("Today 15 of 18 reps met the form. That is two more than yesterday."))).toBe('the number "two" is not in the facts');
  });
});

describe("a name that is not in the facts is rejected", () => {
  it.each([
    ["another person", "Jessica is waiting, Nicolas: you are free now.", 'the name "Jessica" is not in the facts'],
    ["a name in the middle of a sentence", "You are free now, Nicolas, and Doctor Martin approved it.", 'the name "Doctor" is not in the facts'],
    ["a product", "You are free now, Nicolas: 3 exercises, then check Alan Play.", 'the name "Play" is not in the facts'],
    ["a weekday that is not a label in the facts, even at the start of a sentence", "Monday was missed, Nicolas. You are free now.", 'the name "Monday" is not in the facts'],
    ["a month", "You are free now, Nicolas, on this November day.", 'the name "November" is not in the facts'],
    ["a place", "You are free now in Paris, Nicolas.", 'the name "Paris" is not in the facts'],
    ["an exercise name the facts do not hold", "You are free now, Nicolas: Lateral raises first.", 'the name "Lateral" is not in the facts'],
    ["shouting", "You are free NOW, Nicolas.", 'the name "NOW" is not in the facts'],
  ])("%s", (_name, text, expected) => {
    expect(reason(slot(text))).toBe(expected);
  });

  it("the member's first name is not in the comparison's facts, so it is rejected there", () => {
    expect(reason(comparison("Today 15 of 18 reps met the form, Nicolas. Yesterday it was 13 of 18."))).toBe('the name "Nicolas" is not in the facts');
  });

  it("a day label is allowed only when the facts hold it", () => {
    expect(reason(comparison("Today 15 of 18 reps met the form. On Thursday, in the sample data, there was no session."))).toBe("passes");
    expect(reason(comparison("Today 15 of 18 reps met the form. On Friday it was 13 of 18."))).toBe('the name "Friday" is not in the facts');
  });
});

describe("length, language and blocked words", () => {
  it("rejects an output over the limit: 240 for the slot, 280 for the comparison", () => {
    const long = `You are free now, Nicolas. ${"So do it now. ".repeat(16)}`;
    expect(long.length).toBeGreaterThan(240);
    expect(reason(slot(long))).toBe(`longer than 240 characters (${long.length})`);
    expect(reason(comparison(long.replace(", Nicolas", "")))).toBe("passes");
    const longer = "Today is today. ".repeat(18);
    expect(reason(comparison(longer))).toBe(`longer than 280 characters (${longer.length})`);
  });

  it("rejects an output that is not in English", () => {
    expect(reason(slot("Vous êtes libre maintenant, Nicolas : 3 exercices, 10 minutes."))).toBe('not plain English text: contains "ê"');
    expect(reason(slot("Nicolas, vous avez 10 minutes pour les 3 exercices."))).toBe('not in English: contains "les" and "vous"');
    expect(reason(slot("You are free now, Nicolas 💪 3 exercises, 10 minutes."))).toMatch(/^not plain English text/);
    expect(reason(slot("   "))).toBe("empty");
  });

  it("rejects every word of the contract's block list, and its inflections", () => {
    for (const word of BLOCKED_WORDS) {
      expect(reason(slot(`You are free now, Nicolas, and this will ${word} it.`))).toMatch(/^uses the blocked word "/);
    }
    expect(reason(slot("You are free now, Nicolas: this heals a tight neck."))).toBe('uses the blocked word "heal"');
    expect(reason(slot("You are free now, Nicolas, to prevent injuries."))).toBe('uses the blocked word "injury"');
    expect(reason(slot("You are free now, Nicolas. Your neck is being treated."))).toBe('uses the blocked word "treat"');
    expect(reason(slot("Cured in 10 minutes, Nicolas."))).toBe('uses the blocked word "cure"');
  });
});
