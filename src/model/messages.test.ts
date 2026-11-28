// Task 1.7's "done when": every message in the five beats renders from a template.
// The scenario is the demo's: the seed file, the real exercise files and the worked example.
import { describe, expect, it } from "vitest";
import { BLOCKED_WORDS, circleTexts, type Sentence } from "@/contract";
import { loadExercises } from "@/db/data-files";
import { loadSeed } from "@/db/seed";
import { comparisonFacts, slotFacts } from "@/domain/facts";
import { judgeRep } from "@/domain/judge";
import { measurementsFor } from "@/domain/seed";
import { berriesLine, circleJoinedLine, cueFor, physicianLogLine, routineStatusLine, SAMPLE_DATA_LABEL } from "./messages";
import { templateSentence } from "./templates";

const seed = loadSeed();
const exercises = loadExercises();
const now = "2026-11-28T15:05:30.000Z"; // Saturday, 16:05 in Paris
const member = seed.member.firstName;
const juror = seed.circle[0].firstName;
const berries = { showedUp: 10, form: 58, finished: 20, base: 88, boost: 9, total: 97, rewarded: true };

const slot = slotFacts({
  memberFirstName: member,
  history: [
    { ache: "neck", reportedOn: "2026-11-25" },
    { ache: "shoulder", reportedOn: "2026-11-28" },
  ],
  day: {
    proposedSlot: { start: "2026-11-28T15:05:00.000Z", end: "2026-11-28T15:15:00.000Z", ruleVersion: "slot-1@x" },
    skippedSlots: [{ start: "2026-11-28T09:00:00.000Z", reason: "passed" }],
  },
  now,
  exerciseCount: seed.routine.exercises.length,
  minutes: 10,
  validated: true,
})!;

const comparison = comparisonFacts(
  {
    today: { totals: [6, 5, 4].map((metForm, i) => ({ exerciseId: seed.routine.exercises[i].exerciseId, detected: 6, metForm, target: 6 })), berries, circleJoined: true },
    earlierDays: [
      { day: "2026-11-25", detected: 18, metForm: 11, target: 18, berries: 73, isSample: true },
      { day: "2026-11-26", detected: 0, metForm: 0, target: 18, berries: 0, isSample: true },
      { day: "2026-11-27", detected: 18, metForm: 13, target: 18, berries: 81, isSample: true },
    ],
  },
  "2026-11-28",
)!;

const lateralRaise = exercises["shoulder-band-lateral-raise"].data;
const faultyRep = judgeRep(measurementsFor(lateralRaise, "faulty"), lateralRaise);

/** Every message of the five beats that carries data, with the template that renders it. */
const beats: Record<string, Record<string, string | Sentence>> = {
  "1. The skipped slot": {
    "Tufi's sentence proposing the slot": templateSentence("slot_sentence", slot),
    "the routine card, validated": routineStatusLine({ status: "validated", decidedAt: "2026-11-28T08:40:00.000Z", note: null }),
  },
  "2. The circle": {
    "the invitation on the circle member's phone": circleTexts.invitation(member),
    "after accepting, on the phone": circleTexts.joined(member),
    "who is with her, on the member's screen": circleJoinedLine(juror),
  },
  "3. The session, together": {
    "the cue for the rep done wrong": cueFor(lateralRaise, faultyRep.faults)!.text,
    "the cheer button": circleTexts.cheerButton,
    "the cheer on the member's screen": circleTexts.cheerOnMemberScreen(juror),
  },
  "4. The proof": {
    "on the circle member's phone": circleTexts.showedUp(member),
  },
  "5. Berries and the close": {
    "the berries earned": berriesLine(berries),
    "the two sentences comparing today with earlier days": templateSentence("day_comparison", comparison),
    "the label on earlier days": SAMPLE_DATA_LABEL,
    "the physician log card": physicianLogLine(null),
  },
};

const textOf = (message: string | Sentence) => (typeof message === "string" ? message : message.text);

describe("every message in the five beats renders from a template", () => {
  for (const [beat, messages] of Object.entries(beats)) {
    for (const [name, message] of Object.entries(messages)) {
      it(`${beat}: ${name}`, () => {
        const text = textOf(message);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/undefined|null|NaN|\[object/);
        expect(BLOCKED_WORDS.filter((word) => new RegExp(`\\b${word}\\b`, "i").test(text))).toEqual([]);
        if (typeof message !== "string") expect(message).toMatchObject({ source: "template", callId: null });
      });
    }
  }

  it("the texts, as the demo would show them", () => {
    const shown = Object.fromEntries(Object.values(beats).flatMap((messages) => Object.entries(messages).map(([name, m]) => [name, textOf(m)])));
    expect(shown).toMatchObject({
      "Tufi's sentence proposing the slot": "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available!",
      "the routine card, validated": "Validated by Alan's medical team, 09:40",
      "the invitation on the circle member's phone": "Free for ten minutes with Jessica?",
      "after accepting, on the phone": "You joined. Jessica will see you are there.",
      "who is with her, on the member's screen": "Camille is with you.",
      "the cue for the rep done wrong": lateralRaise.checkpoints.find((c) => c.id === "shrug")!.cue.text,
      "the cheer on the member's screen": "Camille is cheering you on.",
      "on the circle member's phone": "Jessica showed up today.",
      "the berries earned": "97 berries, including 9 because someone from your circle joined",
      "the two sentences comparing today with earlier days": "Today 15 of 18 reps met the form and you earned 97 berries, with someone from your circle there. Yesterday, in the sample data, it was 13 of 18, so today is up.",
      "the label on earlier days": "sample data",
      "the physician log card": "Log for a physician: ready",
    });
  });
});

describe("the other states of the same messages", () => {
  it("the routine card in every state", () => {
    expect(routineStatusLine({ status: "drafted", decidedAt: null, note: null })).toBe("Not reviewed");
    expect(routineStatusLine({ status: "sent", decidedAt: null, note: null })).toBe("Sent to Alan's medical team");
    expect(routineStatusLine({ status: "changed", decidedAt: "2026-11-28T08:40:00.000Z", note: "Fewer reps this week." })).toBe(
      "Changed by Alan's medical team, 09:40: Fewer reps this week.",
    );
  });

  it("every checkpoint of every real exercise has a cue, and the highest priority wins", () => {
    for (const { data } of Object.values(exercises)) {
      for (const checkpoint of data.checkpoints) expect(cueFor(data, [{ checkpointId: checkpoint.id }])?.text).toBe(checkpoint.cue.text);
      const all = data.checkpoints.map((c) => ({ checkpointId: c.id }));
      expect(cueFor(data, all)?.checkpointId).toBe([...data.checkpoints].sort((a, b) => a.priority - b.priority)[0].id);
      expect(cueFor(data, [])).toBeNull();
    }
  });

  it("berries without the circle, an unrewarded session, and a sent log", () => {
    expect(berriesLine({ ...berries, boost: 0, total: 88 })).toBe("88 berries");
    expect(berriesLine({ showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 0, rewarded: false })).toBe("Not rewarded: one rewarded session a day.");
    expect(physicianLogLine("2026-11-28T15:30:00.000Z")).toBe("Log for a physician: sent, 16:30");
  });
});
