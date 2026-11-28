// The model call log in the database. Needs TEST_DATABASE_URL; skipped without it.
import { afterAll, describe, expect, it } from "vitest";
import { ModelCall } from "@/contract";
import type { Database } from "@/db/event-store";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { createInterpreter, schemaOnlyCheck } from "./interpret";
import { databaseStore } from "./store";
import { demoSlotFacts, scriptedProvider } from "./testing/fakes";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

describe.skipIf(!test)("model_calls", () => {
  const store = () => databaseStore(test?.database as Database);
  const clock = { now: () => "2026-11-28T15:05:30.000Z" };
  // Fresh facts per test, so each has its own hash in a database that keeps earlier runs.
  const freshFacts = () => ({ ...demoSlotFacts, memberFirstName: `Nicolas${Math.random().toString(36).slice(2, 8)}` });

  it("holds one row per call, found again by task and facts, and the sentence is written once across processes", async () => {
    const facts = freshFacts();
    const provider = scriptedProvider(() => ({ text: "You are free now." }));
    const first = createInterpreter({ provider, store: store(), clock, check: schemaOnlyCheck });
    const sentence = await first.interpret("slot_sentence", facts);
    expect(sentence.source).toBe("model");

    const row = await store().findById(sentence.callId!);
    expect(ModelCall.safeParse(row).success).toBe(true);
    expect(row).toMatchObject({ task: "slot_sentence", provider: "anthropic", model: "scripted-test-model", facts, output: "You are free now.", checkPassed: true, usedTemplate: false, createdAt: "2026-11-28T15:05:30.000Z" });

    // Another interpreter, as another server process would have: it finds the row and calls no provider.
    const other = scriptedProvider(() => ({ text: "A different sentence." }));
    const second = createInterpreter({ provider: other, store: store(), clock, check: schemaOnlyCheck });
    expect(await second.interpret("slot_sentence", facts)).toEqual(sentence);
    expect(await second.sentenceNow("slot_sentence", facts)).toEqual(sentence);
    expect(other.calls).toHaveLength(0);
  });

  it("keeps every attempt as its own row: a failure, then after the wait a call that passes", async () => {
    const facts = freshFacts();
    let seconds = 0;
    const moving = { now: () => new Date(Date.parse("2026-11-28T15:05:30.000Z") + seconds * 1000).toISOString() };
    let asked = 0;
    const provider = scriptedProvider(() => {
      asked += 1;
      if (asked === 1) throw new Error("down");
      return { text: "You are free now." };
    });
    const interpreter = createInterpreter({ provider, store: store(), clock: moving, check: schemaOnlyCheck });
    const failed = await interpreter.interpret("slot_sentence", facts);
    seconds = 5;
    const passed = await interpreter.interpret("slot_sentence", facts);
    expect([failed.source, passed.source]).toEqual(["template", "model"]);

    const { factsHash } = await import("./facts-hash");
    const rows = await store().attempts("slot_sentence", factsHash("slot_sentence", facts));
    expect(rows.map((r) => [r.id, r.checkPassed, r.createdAt])).toEqual([
      [passed.callId, true, "2026-11-28T15:05:35.000Z"],
      [failed.callId, false, "2026-11-28T15:05:30.000Z"],
    ]);
    // Later requests reuse the call that passed.
    seconds = 4000;
    expect(await interpreter.interpret("slot_sentence", facts)).toEqual(passed);
    expect(asked).toBe(2);
  });

  it("logs a failed call too", async () => {
    const facts = freshFacts();
    const interpreter = createInterpreter({ provider: scriptedProvider(() => { throw new Error("down"); }), store: store(), clock, check: schemaOnlyCheck });
    const sentence = await interpreter.interpret("slot_sentence", facts);
    expect(sentence.source).toBe("template");
    expect(await store().findById(sentence.callId!)).toMatchObject({ output: null, checkPassed: false, checkReason: "call failed: Error", usedTemplate: true });
  });
});
