// A whole session through the route functions (start, sets, finish, scorecard), against a real database.
// Needs TEST_DATABASE_URL; skipped without it. The sign-in and the dependencies are replaced.
import { afterAll, describe, expect, it, vi } from "vitest";
import { Scorecard, SessionStartResponse } from "@/contract";
import { fixedClock } from "@/db/clock";
import { loadBerryRules } from "@/db/data-files";
import type { Database } from "@/db/event-store";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { seedMemberReadyForSession, setOf, testExerciseFiles } from "@/db/testing/scenario";
import { GET as getScorecard } from "../../scorecard/route";
import { POST as postSets } from "../sets/route";
import { POST as postStart } from "../start/route";
import { POST as postFinish } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const clock = fixedClock("2026-11-28T15:00:00.000Z");
const testDeps = { database: test?.database as Database, clock, exercises: testExerciseFiles, berryRules: loadBerryRules() };
let signedIn = "";

vi.mock("../../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("../../../_lib/auth", () => ({ requireMember: async () => ({ id: signedIn, role: "member", firstName: "Nicolas" }) }));

const request = (path: string, body: unknown) => new Request(`http://localhost/api/member/${path}`, { method: "POST", body: JSON.stringify(body) });

describe.skipIf(!test)("a session through the routes", () => {
  it("start, three sets and finish return a scorecard that fits the contract", async () => {
    const { memberId } = await seedMemberReadyForSession(testDeps.database, clock);
    signedIn = memberId;

    // Through Tufi's link: the route passes `via` on, so no bonus for opening the app yourself (D-249).
    const started = await postStart(request("session/start", { scorer: "standin", via: "tufi" }));
    expect(started.status).toBe(200);
    const { sessionId, exercises } = SessionStartResponse.parse(await started.json());
    expect(exercises).toHaveLength(3);

    // Three reps done wrong and redone, 18 of 21, no circle: 10 + 70 + 20 = 100; bad reps lower nothing (D-249).
    for (const [i, exercise] of exercises.entries()) {
      const sets = await postSets(request("session/sets", { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps: setOf(exercise.id, 6 + i, i) }));
      expect(sets.status).toBe(200);
    }

    const finished = await postFinish(request("session/finish", { sessionId, reason: "completed" }));
    expect(finished.status).toBe(200);
    const card = Scorecard.parse(await finished.json());
    expect(card.today?.berries).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: 0, total: 100, rewarded: true });
    expect(card.today?.totals.map((t) => `${t.detected}/${t.metForm}/${t.target}`)).toEqual(["6/6/6", "7/6/6", "8/6/6"]);
    expect(card).toMatchObject({ berryBalance: 100, physicianLogReady: true, physicianLogSentAt: null });
    expect(card.comparison).toEqual({
      text: "Today 18 of 18 reps met the form and you earned 100 berries. There is no earlier session to compare it with yet.",
      source: "template",
      callId: null,
    });

    // Finishing twice is refused, and the scorecard read on its own is the same.
    expect((await postFinish(request("session/finish", { sessionId, reason: "completed" }))).status).toBe(409);
    expect(await (await getScorecard()).json()).toEqual(card);
  });

  it("a wrong scorer is a 422", async () => {
    expect((await postStart(request("session/start", { scorer: "watch" }))).status).toBe(422);
  });
});
