// Task 4.2: the two sentences, written by the model layer from their facts, through the same
// functions the routes call. The provider is scripted: no live model call.
// Needs TEST_DATABASE_URL; skipped without it.
import { afterAll, describe, expect, it } from "vitest";
import type { ComparisonFacts, SlotFacts } from "@/contract";
import { createInterpreter, schemaOnlyCheck } from "@/model/interpret";
import { databaseStore } from "@/model/store";
import { templateSentence } from "@/model/templates";
import { hangingProvider, privateStore, scriptedProvider } from "@/model/testing/fakes";
import { fixtureCalendar } from "../calendar";
import { fixedClock } from "../clock";
import type { Database } from "../event-store";
import { closeTestDatabase, openTestDatabase } from "../testing/database";
import { realSet, seededDemo } from "../testing/scenario";
import { finishSession, scorecard } from "./berries";
import { recordSet, startSession } from "./session";
import { acceptSlot, skipSlot } from "./slot";
import { memberToday, provenance } from "./today";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

/** A stand-in model that writes its sentence from the facts it is given, as a real one would. */
const writesFromFacts = () =>
  scriptedProvider((task, facts) => {
    if (task === "slot_sentence") {
      const f = facts as SlotFacts;
      return { text: `${f.memberFirstName}, your slot is ${f.proposedSlotLabel}: ${f.exerciseCount} exercises, ${f.minutes} minutes.` };
    }
    const f = facts as ComparisonFacts;
    return { sentences: [`Today ${f.today.metForm} of ${f.today.target} reps met the form.`, `You earned ${f.today.berries} berries.`] };
  });

describe.skipIf(!test)("the slot sentence and the day comparison, from their facts", () => {
  const database = test?.database as Database;
  const at = (time: string, provider = writesFromFacts()) => {
    const clock = fixedClock(`2026-11-28T${time}.000Z`);
    const sentences = createInterpreter({ provider, store: privateStore(databaseStore(database)), clock, check: schemaOnlyCheck, timeoutMs: 200 });
    return { database, clock, calendar: fixtureCalendar(clock), sentences, provider };
  };

  it("the polled route returns the template at once, and the model's sentence once it is stored", async () => {
    const pitch = at("15:05:30");
    const { memberId } = await seededDemo(database, pitch.clock);

    const first = await memberToday(pitch, memberId);
    expect(first.day.slotSentence).toEqual({
      text: "Tight neck on Wednesday and tight shoulders today, Jessica. Now it is a good moment! Let's start. You are available!",
      source: "template",
      callId: null,
    });
    await pitch.sentences.idle();

    const second = await memberToday(pitch, memberId);
    expect(second.day.slotSentence).toMatchObject({ text: "Jessica, your slot is now: 3 exercises, 10 minutes.", source: "model" });
    // Polling on: the same sentence, the same call, and the model was asked once.
    for (let poll = 0; poll < 5; poll += 1) expect((await memberToday(pitch, memberId)).day.slotSentence).toEqual(second.day.slotSentence);
    expect(pitch.provider.calls).toHaveLength(1);
  });

  it("changing the facts changes the sentence: the member skips the slot, and the next slot is named", async () => {
    const pitch = at("15:05:30");
    const { memberId } = await seededDemo(database, pitch.clock);
    await memberToday(pitch, memberId);
    await pitch.sentences.idle();
    const before = (await memberToday(pitch, memberId)).day.slotSentence!;

    await skipSlot(pitch, memberId);
    await memberToday(pitch, memberId);
    await pitch.sentences.idle();
    const after = (await memberToday(pitch, memberId)).day.slotSentence!;

    expect(before.text).toBe("Jessica, your slot is now: 3 exercises, 10 minutes.");
    expect(after.text).toBe("Jessica, your slot is this afternoon at 16:15: 3 exercises, 10 minutes.");
    expect(after.callId).not.toBe(before.callId);
    expect(pitch.provider.calls.map((c) => (c.facts as SlotFacts).proposedSlotLabel)).toEqual(["now", "this afternoon at 16:15"]);
  });

  it("never waits for a model: with a provider that does not answer, the route still returns the template at once", async () => {
    const stuck = at("15:05:30", hangingProvider());
    const { memberId } = await seededDemo(database, stuck.clock);
    const started = performance.now();
    const today = await memberToday(stuck, memberId);
    const took = performance.now() - started;
    expect(today.day.slotSentence?.source).toBe("template");
    expect(took).toBeLessThan(150); // The provider's limit in this test is 200 ms; the route did not wait for it.
    await stuck.sentences.idle();
    // The call was given up at the limit, logged, and the template is kept for these facts.
    const later = (await memberToday(stuck, memberId)).day.slotSentence!;
    expect(later.source).toBe("template");
    expect(later.callId).not.toBeNull();
    expect((await provenance(stuck, memberId, "slot")).modelCall).toMatchObject({ checkPassed: false, checkReason: "slower than 200 ms", usedTemplate: true, output: null });
  });

  /** A finished session of sets of six, with `faulty[i]` reps of exercise i done wrong and not redone ("Finish set"). */
  async function finish(deps: Omit<ReturnType<typeof at>, "sentences"> & { sentences?: ReturnType<typeof at>["sentences"] }, faulty: number[]) {
    const { memberId } = await seededDemo(database, deps.clock);
    await memberToday(deps, memberId);
    await acceptSlot(deps, memberId);
    const { sessionId, exercises } = await startSession(deps, memberId, "standin");
    for (const [i, exercise] of exercises.entries()) {
      await recordSet(deps, memberId, { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps: realSet(exercise, 6, faulty[i]) });
    }
    await finishSession(deps, memberId, { sessionId, reason: "completed" });
    return memberId;
  }

  it("the comparison is written inside the finish request, and different counts give a different sentence", async () => {
    const deps = at("15:20:00");
    const good = await scorecard(deps, await finish(deps, [0, 1, 2]), { waitForModel: true });
    const worse = await scorecard(deps, await finish(deps, [3, 3, 3]), { waitForModel: true });
    expect(good.comparison).toMatchObject({ text: "Today 15 of 18 reps met the form. You earned 136 berries.", source: "model" });
    expect(worse.comparison).toMatchObject({ text: "Today 9 of 18 reps met the form. You earned 90 berries.", source: "model" });
    expect(good.comparison?.callId).not.toBe(worse.comparison?.callId);
  });

  it("a later read of the scorecard finds the stored comparison and asks no model", async () => {
    const deps = at("15:20:00");
    const memberId = await finish(deps, [1, 1, 1]);
    const written = await scorecard(deps, memberId, { waitForModel: true });
    const asked = deps.provider.calls.length;
    expect(await scorecard(deps, memberId)).toEqual(written);
    expect(deps.provider.calls).toHaveLength(asked);
    const where = await provenance(deps, memberId, "comparison");
    expect(where.modelCall).toMatchObject({ id: written.comparison?.callId, task: "day_comparison", provider: "anthropic", output: written.comparison?.text, checkPassed: true, usedTemplate: false });
    expect(where.modelCall).not.toHaveProperty("factsHash");
  });

  it("without a model layer the sentences are the templates, and still follow the facts", async () => {
    const plain = { ...at("15:20:00"), sentences: undefined };
    const card = await scorecard(plain, await finish(plain, [0, 1, 2]));
    expect(card.comparison?.source).toBe("template");
    expect(card.comparison?.text).toMatch(/^Today 15 of 18 reps met the form and you earned 136 berries\./);
    expect(templateSentence("day_comparison", { today: { detected: 18, metForm: 9, target: 18, berries: 65, circleJoined: false }, earlierDays: [] }).text).toMatch(/^Today 9 of 18/);
  });
});
