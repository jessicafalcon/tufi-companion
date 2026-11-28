// Finishing a session, the ledger, the scorecard and the replay, against a real database.
// Needs TEST_DATABASE_URL; skipped without it.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId, Scorecard } from "@/contract";
import { fixedClock } from "../clock";
import { loadBerryRules } from "../data-files";
import { appendEvent, InvalidTransitionError, readStream, type Database } from "../event-store";
import { accounts } from "../schema";
import { closeTestDatabase, openTestDatabase } from "../testing/database";
import { seedMemberReadyForSession, setOf, testExerciseFiles } from "../testing/scenario";
import { berryLedger, finishSession, replayBerries, scorecard } from "./berries";
import { answerInvitation, createCircleLink, inviteCircle } from "./circle";
import { recordSet, startSession } from "./session";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

describe.skipIf(!test)("berries", () => {
  // The sessions here start through Tufi's link (`"tufi"`), so they earn the base rule; the last test
  // is a session the member opened themselves, which is doubled (D-249).
  const database = test?.database as Database;
  // The real values, from data/berry-rules.json.
  const berryRules = loadBerryRules();
  const at = (instant: string) => ({ database, clock: fixedClock(instant), exercises: testExerciseFiles, berryRules });
  const saturday = at("2026-11-28T15:00:00.000Z");

  /** Three sets of six reps, with `faulty[i]` reps of exercise i failing the form. */
  async function doSets(deps: typeof saturday, memberId: string, sessionId: string, faulty: number[], counts = [6, 6, 6]) {
    const ids = ["lateral-raise", "band-pull-apart", "side-tilt"];
    for (const [i, exerciseId] of ids.entries()) {
      if (counts[i] === 0) continue;
      await recordSet(deps, memberId, { sessionId, exerciseId, setIndex: 0, frameRate: 30, reps: setOf(exerciseId, counts[i], faulty[i]) });
    }
  }

  /** One circle member with a link, who can join the member's day. */
  async function circleMember(memberId: string) {
    const circleAccountId = randomUUID();
    await database.insert(accounts).values({ id: circleAccountId, role: "circle", firstName: "Jessica" });
    return createCircleLink(database, { memberId, circleAccountId, expiresAt: "2030-01-01T00:00:00.000Z" });
  }

  /** The worked example (D-051): three reps done wrong and redone, 18 of 21 met the form, every set finished, the circle joined. */
  async function workedExample(deps = saturday) {
    const seeded = await seedMemberReadyForSession(database, deps.clock);
    const { token } = await circleMember(seeded.memberId);
    await inviteCircle(deps, seeded.memberId);
    await answerInvitation(deps, token, "accept");
    const { sessionId } = await startSession(deps, seeded.memberId, "standin", "tufi");
    await doSets(deps, seeded.memberId, sessionId, [0, 1, 2], [6, 7, 8]);
    const result = await finishSession(deps, seeded.memberId, { sessionId, reason: "completed" });
    return { ...seeded, sessionId, result };
  }

  it("the worked example gives 110: 18 of 21 reps, all sets finished, circle joined", async () => {
    const { result, dayRef, sessionId } = await workedExample();
    expect(result.totals.map((t) => `${t.metForm}/${t.detected}/${t.target}`)).toEqual(["6/6/6", "6/7/6", "6/8/6"]);
    expect(result.circleJoined).toBe(true);
    expect(result.berries).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: 10, total: 110, rewarded: true });

    const written = (await readStream(database, dayRef)).slice(-3);
    expect(written.map((e) => e.type)).toEqual(["session_scored", "showed_up", "berries_awarded"]);
    expect(written[2].payload).toEqual({ sessionId, breakdown: result.berries, ruleVersion: berryRules.versionId });
    expect(berryRules.versionId).toMatch(/^berries-3@[0-9a-f]{8}$/);
  });

  it("without the circle the same session gives 100, and joining after the session changes nothing", async () => {
    const seeded = await seedMemberReadyForSession(database, saturday.clock);
    const { token } = await circleMember(seeded.memberId);
    await inviteCircle(saturday, seeded.memberId);
    const { sessionId } = await startSession(saturday, seeded.memberId, "standin", "tufi");
    await doSets(saturday, seeded.memberId, sessionId, [0, 1, 2], [6, 7, 8]);
    const { berries } = await finishSession(saturday, seeded.memberId, { sessionId, reason: "completed" });
    expect(berries).toMatchObject({ base: 100, boost: 0, total: 100 });

    await answerInvitation(saturday, token, "accept");
    const card = await scorecard(saturday, seeded.memberId);
    expect(card.today).toMatchObject({ circleJoined: false, berries: { total: 100 } });
    expect(card.berryBalance).toBe(100);
  });

  it("a session with no rep earns 0 and tells nobody the member showed up", async () => {
    const seeded = await seedMemberReadyForSession(database, saturday.clock);
    const { sessionId } = await startSession(saturday, seeded.memberId, "camera", "tufi");
    const { berries } = await finishSession(saturday, seeded.memberId, { sessionId, reason: "ended_early" });
    expect(berries.total).toBe(0);
    expect((await readStream(database, seeded.dayRef)).slice(-2).map((e) => e.type)).toEqual(["session_scored", "berries_awarded"]);
  });

  it("a missed day gives 0: it has no entry, and the balance is what the other days earned", async () => {
    // Thursday: the worked example. Friday: nothing. Saturday: the scorecard is read.
    const thursday = at("2026-11-26T15:00:00.000Z");
    const { memberId } = await workedExample(thursday);
    const card = await scorecard(saturday, memberId);
    expect(Scorecard.safeParse(card).success).toBe(true);
    expect(card.today).toBeNull();
    expect(card.earlierDays).toEqual([{ day: "2026-11-26", detected: 21, metForm: 18, target: 18, berries: 110, isSample: false }]);
    expect(card.berryBalance).toBe(110);
    const ledger = await berryLedger(database, memberId);
    expect(ledger.entries.map((e) => e.day)).toEqual(["2026-11-26"]);
    expect(ledger.entries.find((e) => e.day === "2026-11-27")).toBeUndefined();
  });

  it("berries already awarded stay as given after a value changes, and the replay shows the new value", async () => {
    const { memberId, dayRef, sessionId } = await workedExample();
    const eventsBefore = await readStream(database, dayRef);

    // The value changes: showing up is now worth 20, and the circle's boost 20%.
    const changed = {
      ...saturday,
      berryRules: { data: { ...berryRules.data, version: "berries-3", showedUp: 20, circleBoost: 0.2 }, versionId: "berries-3@changed0" },
    };

    // The scorecard and the balance still show what was given.
    const card = await scorecard(changed, memberId);
    expect(card.today!.berries).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: 10, total: 110, rewarded: true });
    expect(card.berryBalance).toBe(110);

    // The replay prints both, and writes nothing.
    const lines = await replayBerries(changed, memberId);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      day: "2026-11-28",
      sessionId,
      totals: { detected: 21, metForm: 18, target: 18 },
      circleJoined: true,
      awarded: { total: 110, ruleVersion: berryRules.versionId },
      // 20 + 60 + 20 = 100 (the cap), then 120.
      wouldEarn: { total: 120, ruleVersion: "berries-3@changed0", breakdown: { showedUp: 20, base: 100, boost: 20 } },
    });
    expect(await readStream(database, dayRef)).toEqual(eventsBefore);
    expect((await berryLedger(database, memberId)).balance).toBe(110);

    // Under the unchanged rules the replay agrees with what was awarded.
    expect((await replayBerries(saturday, memberId))[0].wouldEarn.total).toBe(110);
  });

  it("a second session the same day is not rewarded", async () => {
    const { memberId, dayRef } = await workedExample();
    const second = await startSession(saturday, memberId, "standin", "tufi");
    const started = (await readStream(database, dayRef)).at(-1)!;
    expect(started.payload.rewarded).toBe(false);
    await doSets(saturday, memberId, second.sessionId, [0, 0, 0]);
    const { berries } = await finishSession(saturday, memberId, { sessionId: second.sessionId, reason: "completed" });
    expect(berries).toEqual({ showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 0, rewarded: false });
    const card = await scorecard(saturday, memberId);
    expect(card.berryBalance).toBe(110);
    expect(card.today!.berries.total).toBe(110);
  });

  it("a session with no rep does not use up the day's rewarded session, and its zeros stay as awarded (D-121)", async () => {
    const seeded = await seedMemberReadyForSession(database, saturday.clock);
    const { memberId, dayRef } = seeded;
    const { token } = await circleMember(memberId);
    await inviteCircle(saturday, memberId);
    await answerInvitation(saturday, token, "accept");

    // The first session ends with no rep: zeros, no `showed_up`, and the day is at `berries_awarded`.
    const empty = await startSession(saturday, memberId, "standin", "tufi");
    const first = await finishSession(saturday, memberId, { sessionId: empty.sessionId, reason: "ended_early" });
    expect(first.berries).toEqual({ showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 0, rewarded: true });
    expect((await readStream(database, dayRef)).slice(-3).map((e) => e.type)).toEqual(["session_started", "session_scored", "berries_awarded"]);
    expect((await scorecard(saturday, memberId)).today!.berries.total).toBe(0);

    // The next session starts from `berries_awarded` and is rewarded: the worked example's 110.
    const again = await startSession(saturday, memberId, "standin", "tufi");
    expect((await readStream(database, dayRef)).at(-1)).toMatchObject({ type: "session_started", payload: { sessionId: again.sessionId, rewarded: true } });
    await doSets(saturday, memberId, again.sessionId, [0, 1, 2], [6, 7, 8]);
    const second = await finishSession(saturday, memberId, { sessionId: again.sessionId, reason: "completed" });
    expect(second.berries).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: 10, total: 110, rewarded: true });

    // The scorecard shows the session that showed up, and the first session's zeros are still in the ledger.
    const card = await scorecard(saturday, memberId);
    expect(card.today!.berries.total).toBe(110);
    expect(card.berryBalance).toBe(110);
    expect((await berryLedger(database, memberId)).entries.map((e) => e.berries)).toEqual([0, 110]);

    // A third session is a further one: not rewarded.
    const third = await startSession(saturday, memberId, "standin", "tufi");
    expect((await readStream(database, dayRef)).at(-1)!.payload).toMatchObject({ rewarded: false });
    await doSets(saturday, memberId, third.sessionId, [0, 0, 0]);
    expect((await finishSession(saturday, memberId, { sessionId: third.sessionId, reason: "completed" })).berries.total).toBe(0);
    expect((await scorecard(saturday, memberId)).today!.berries.total).toBe(110);
  });

  it("18 reps with no measurements earn 10, not 100: detected, but none met the form, so not finished (D-122, D-051)", async () => {
    const { memberId } = await seedMemberReadyForSession(database, saturday.clock);
    const { sessionId } = await startSession(saturday, memberId, "standin", "tufi");
    for (const exerciseId of ["lateral-raise", "band-pull-apart", "side-tilt"]) {
      const reps = setOf(exerciseId, 6).map((r) => ({ ...r, measurements: {} }));
      await recordSet(saturday, memberId, { sessionId, exerciseId, setIndex: 0, frameRate: 30, reps });
    }
    const { totals, berries } = await finishSession(saturday, memberId, { sessionId, reason: "completed" });
    expect(totals.map((t) => `${t.metForm}/${t.detected}/${t.target}`)).toEqual(["0/6/6", "0/6/6", "0/6/6"]);
    expect(berries).toEqual({ showedUp: 10, form: 0, finished: 0, base: 10, boost: 0, total: 10, rewarded: true });
  });

  it("refuses to finish when no session is active, or another session, and writes nothing", async () => {
    const seeded = await seedMemberReadyForSession(database, saturday.clock);
    await expect(finishSession(saturday, seeded.memberId, { sessionId: randomUUID(), reason: "completed" })).rejects.toThrow(InvalidTransitionError);
    const { sessionId } = await startSession(saturday, seeded.memberId, "standin", "tufi");
    await expect(finishSession(saturday, seeded.memberId, { sessionId: randomUUID(), reason: "completed" })).rejects.toThrow(
      "session_scored names a session that is not the day's current one",
    );
    await finishSession(saturday, seeded.memberId, { sessionId, reason: "completed" });
    await expect(finishSession(saturday, seeded.memberId, { sessionId, reason: "completed" })).rejects.toThrow(InvalidTransitionError);
    const types = (await readStream(database, { stream: "day", streamId: dayStreamId(seeded.memberId, "2026-11-28") })).map((e) => e.type);
    expect(types).toEqual(["slot_proposed", "slot_accepted", "session_started", "session_scored", "berries_awarded"]);
  });

  it("an awarded breakdown cannot be edited in the database", async () => {
    const { dayRef } = await workedExample();
    const awarded = (await readStream(database, dayRef)).at(-1)!;
    await expect(test!.sql`update events set payload = '{}' where id = ${awarded.id}`).rejects.toThrow(/append-only/);
    await expect(
      appendEvent(database, dayRef.streamId, saturday.clock, {
        type: "berries_awarded",
        payload: { sessionId: randomUUID(), breakdown: { showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 999, rewarded: true }, ruleVersion: "x" },
        actor: "system",
        actorId: null,
      }),
    ).rejects.toThrow(InvalidTransitionError);
  });

  it("a session the member opened themselves is doubled; the same session through Tufi's link is not (D-249)", async () => {
    for (const [via, total] of [[undefined, 200], ["tufi", 100]] as const) {
      const { memberId, dayRef } = await seedMemberReadyForSession(database, saturday.clock);
      const { sessionId } = await startSession(saturday, memberId, "standin", via);
      expect((await readStream(database, dayRef)).at(-1)!.payload).toMatchObject({ openedByMember: via === undefined });
      // Three bad reps redone: they lower nothing (D-249).
      await doSets(saturday, memberId, sessionId, [0, 1, 2], [6, 7, 8]);
      const { berries } = await finishSession(saturday, memberId, { sessionId, reason: "completed" });
      expect(berries).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: total - 100, total, rewarded: true, ...(via ? {} : { openedByMemberBonus: 100 }) });
      expect((await scorecard(saturday, memberId)).berryBalance).toBe(total);
    }
  });
});
