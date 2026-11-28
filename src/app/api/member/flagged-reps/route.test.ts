// GET /api/member/flagged-reps and GET /api/member/reps/[repId]/trace (D-061) through the route functions, against a
// real database, next to the reviewer's two routes they share their queries with. Needs TEST_DATABASE_URL; skipped
// without it. The sign-in check is the real one, reading a replaced, signed cookie.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ApiError, FlaggedRep, type Trace } from "@/contract";
import { fixtureCalendar } from "@/db/calendar";
import { fixedClock } from "@/db/clock";
import type { Database } from "@/db/event-store";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { realSet, seededDemo } from "@/db/testing/scenario";
import { finishSession } from "@/db/workflow/berries";
import { setTraceOptIn } from "@/db/workflow/routine";
import { recordSet, startSession } from "@/db/workflow/session";
import { acceptSlot } from "@/db/workflow/slot";
import { memberToday } from "@/db/workflow/today";
import { GET as reviewerList } from "../../reviewer/flagged-reps/route";
import { GET as reviewerTraceRoute } from "../../reviewer/reps/[repId]/trace/route";
import { signedAccount } from "../../_lib/sign-in";
import { GET as memberTraceRoute } from "../reps/[repId]/trace/route";
import { GET as memberList } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const clock = fixedClock("2026-11-28T15:05:30.000Z");
const testDeps = { database: test?.database as Database, clock, calendar: fixtureCalendar(clock) };
let cookie: string | undefined;
const TEST_KEY = "a key for the member's flagged reps route test";
vi.stubEnv("DEMO_KEY", TEST_KEY);

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => testDeps.database }));

const params = (repId: string) => ({ params: Promise.resolve({ repId }) });
const request = (repId: string) => new Request(`http://localhost/api/member/reps/${repId}/trace`);
const memberTrace = (repId: string) => memberTraceRoute(request(repId), params(repId));
const reviewerTrace = (repId: string) => reviewerTraceRoute(request(repId), params(repId));
const as = (accountId: string | undefined) => {
  cookie = accountId === undefined ? undefined : signedAccount(accountId, TEST_KEY);
};
const listOf = async (response: Response) => {
  expect(response.status).toBe(200);
  return FlaggedRep.array().parse(await response.json());
};
const notFound = async (response: Response) => {
  expect(response.status).toBe(404);
  expect(ApiError.parse(await response.json()).error.code).toBe("not_found");
};

/** A seeded member (opted in to traces) who finished a session whose faulty reps carry a trace: 0, 1 and 2 faults. */
async function memberWithFlaggedReps(trace: Trace) {
  const { memberId, reviewerId } = await seededDemo(testDeps.database, clock);
  await memberToday(testDeps, memberId);
  await acceptSlot(testDeps, memberId);
  const { sessionId, exercises } = await startSession(testDeps, memberId, "standin");
  const faultyIds: string[] = [];
  for (const [i, exercise] of exercises.entries()) {
    const reps = realSet(exercise, 6, i).map((r) => ({ ...r, trace }));
    faultyIds.push(...reps.slice(0, i).map((r) => r.repId));
    await recordSet(testDeps, memberId, { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps });
  }
  await finishSession(testDeps, memberId, { sessionId, reason: "completed" });
  return { memberId, reviewerId, faultyIds };
}

describe.skipIf(!test)("GET /api/member/flagged-reps and GET /api/member/reps/[repId]/trace", () => {
  it("the member reads their own flagged reps and traces, never another member's; the reviewer's routes are unchanged", async () => {
    const traceA: Trace = { fps: 30, frames: [{ t: 0, points: [[0.4, 0.3], [0.6, 0.3]] }] };
    const traceB: Trace = { fps: 30, frames: [{ t: 0, points: [[0.1, 0.2], [0.3, 0.4]] }] };
    const a = await memberWithFlaggedReps(traceA);
    const b = await memberWithFlaggedReps(traceB);
    expect(a.memberId).not.toBe(b.memberId);

    // No cookie: 401 on both routes. The reviewer's cookie is not a member's: 401 too.
    for (const who of [undefined, a.reviewerId]) {
      as(who);
      expect((await memberList()).status).toBe(401);
      expect((await memberTrace(a.faultyIds[0])).status).toBe(401);
    }

    // The reviewer's list, as before: every opted-in member's flagged reps, A's and B's.
    as(a.reviewerId);
    const reviewerItems = await listOf(await reviewerList());
    const reviewerIds = reviewerItems.map((r) => r.repId);
    for (const id of [...a.faultyIds, ...b.faultyIds]) expect(reviewerIds).toContain(id);

    // Member A: exactly their own three, in the reviewer's order and with the reviewer's fault and cue.
    as(a.memberId);
    const mine = await listOf(await memberList());
    expect(mine.map((r) => r.repId).sort()).toEqual([...a.faultyIds].sort());
    expect(mine).toEqual(reviewerItems.filter((r) => a.faultyIds.includes(r.repId)));
    for (const id of a.faultyIds) {
      const response = await memberTrace(id);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(traceA);
    }
    // Another member's rep: not in the list, and its trace is not found.
    for (const id of b.faultyIds) await notFound(await memberTrace(id));
    // A rep with no such id, and an id that is not one.
    await notFound(await memberTrace(randomUUID()));
    await notFound(await memberTrace("not-an-id"));

    // Member B sees B's, not A's.
    as(b.memberId);
    expect((await listOf(await memberList())).map((r) => r.repId).sort()).toEqual([...b.faultyIds].sort());
    await notFound(await memberTrace(a.faultyIds[0]));

    // A opts out: an empty list and a 404 for A's own trace.
    await setTraceOptIn(testDeps, a.memberId, false);
    as(a.memberId);
    expect(await listOf(await memberList())).toEqual([]);
    for (const id of a.faultyIds) await notFound(await memberTrace(id));

    // The reviewer's routes: A's reps gone with A's opt-out, as before; B's still listed and served.
    as(a.reviewerId);
    const after = (await listOf(await reviewerList())).map((r) => r.repId);
    for (const id of a.faultyIds) expect(after).not.toContain(id);
    for (const id of b.faultyIds) expect(after).toContain(id);
    await notFound(await reviewerTrace(a.faultyIds[0]));
    const served = await reviewerTrace(b.faultyIds[0]);
    expect(served.status).toBe(200);
    expect(await served.json()).toEqual(traceB);
    // And the member's cookie still answers 401 there.
    as(b.memberId);
    expect((await reviewerList()).status).toBe(401);
    expect((await reviewerTrace(b.faultyIds[0])).status).toBe(401);
  });
});
