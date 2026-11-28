// The route itself, called as the framework calls it, against a real database.
// Needs TEST_DATABASE_URL; skipped without it. The sign-in and the dependencies are replaced.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { fixedClock } from "@/db/clock";
import type { Database } from "@/db/event-store";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { seedMemberReadyForSession, setOf, testBerryRules, testExerciseFiles } from "@/db/testing/scenario";
import { startSession } from "@/db/workflow/session";
import { HttpError } from "../../../_lib/http";
import { POST } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const clock = fixedClock("2026-11-28T15:00:00.000Z");
const testDeps = { database: test?.database as Database, clock, exercises: testExerciseFiles, berryRules: testBerryRules };
let signedIn: string | null = null;

vi.mock("../../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("../../../_lib/auth", () => ({
  requireMember: async () => {
    if (!signedIn) throw new HttpError("not_signed_in", "Not signed in. Open /demo first.");
    return { id: signedIn, role: "member", firstName: "Nicolas" };
  },
}));

const post = (body: unknown) =>
  POST(new Request("http://localhost/api/member/session/sets", { method: "POST", body: JSON.stringify(body) }));

describe.skipIf(!test)("POST /api/member/session/sets", () => {
  it("answers 401 without a sign-in and 422 for a body that does not fit", async () => {
    signedIn = null;
    expect((await post({})).status).toBe(401);
    signedIn = randomUUID();
    const response = await post({ sessionId: "nope" });
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("invalid_body");
  });

  it("answers 409 when no session is active", async () => {
    const { memberId } = await seedMemberReadyForSession(testDeps.database, clock);
    signedIn = memberId;
    const response = await post({ sessionId: randomUUID(), exerciseId: "lateral-raise", setIndex: 0, frameRate: null, reps: [] });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("invalid_transition");
  });

  it("returns the three counts, and the same counts when the same request is sent again", async () => {
    const { memberId } = await seedMemberReadyForSession(testDeps.database, clock);
    signedIn = memberId;
    const { sessionId } = await startSession(testDeps, memberId, "standin");
    const body = { sessionId, exerciseId: "lateral-raise", setIndex: 0, frameRate: 29.97, reps: setOf("lateral-raise", 6, 1) };

    const first = await post(body);
    expect(first.status).toBe(200);
    const expected = {
      totals: [
        { exerciseId: "lateral-raise", detected: 6, metForm: 5, target: 6 },
        { exerciseId: "band-pull-apart", detected: 0, metForm: 0, target: 6 },
        { exerciseId: "side-tilt", detected: 0, metForm: 0, target: 6 },
      ],
    };
    expect(await first.json()).toEqual(expected);

    const again = await post(body);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(expected);
  });
});
