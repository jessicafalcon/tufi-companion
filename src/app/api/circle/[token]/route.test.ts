// The circle member's page, through the route functions, against a real database, with the
// seeded demo and the real exercise files. Needs TEST_DATABASE_URL; skipped without it.
// `circle_view` finds "today" with the database's clock, so the test clock starts at the real time.
import { afterAll, describe, expect, it, vi } from "vitest";
import { CircleView } from "@/contract";
import { fixtureCalendar } from "@/db/calendar";
import type { Database } from "@/db/event-store";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { realSet, seededDemo } from "@/db/testing/scenario";
import { finishSession } from "@/db/workflow/berries";
import { answerInvitation, hashToken, inviteCircle } from "@/db/workflow/circle";
import { recordSet, startSession } from "@/db/workflow/session";
import { acceptSlot, ensureSlot } from "@/db/workflow/slot";
import { POST as postCheer } from "./cheer/route";
import { GET } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

// A clock that can be moved forward. It starts now, because the view reads the database's date.
let offsetMs = 0;
const startedAt = Date.now();
const clock = { now: () => new Date(startedAt + offsetMs).toISOString() };
const wait = (seconds: number) => { offsetMs += seconds * 1000; };
const testDeps = { database: test?.database as Database, clock, calendar: fixtureCalendar(clock) };

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));

const context = (token: string) => ({ params: Promise.resolve({ token }) });
const get = (token: string) => GET(new Request(`http://localhost/api/circle/${token}`), context(token));
const cheer = (token: string) => postCheer(new Request(`http://localhost/api/circle/${token}/cheer`, { method: "POST" }), context(token));
const view = async (token: string) => (await get(token)).json();

/** The seeded demo with the slot accepted: the day is at `circle_suggested`. */
async function readyDay() {
  const demo = await seededDemo(testDeps.database, clock);
  await ensureSlot(testDeps, demo.memberId);
  await acceptSlot(testDeps, demo.memberId);
  return demo;
}

/** A whole session with the real exercises: three reps done wrong and redone, 18 of 21 meet the form (D-051). Returns after the sets, before finishing. */
async function sessionUpToTheSets(memberId: string) {
  const { sessionId, exercises } = await startSession(testDeps, memberId, "standin");
  for (const [i, exercise] of exercises.entries()) {
    await recordSet(testDeps, memberId, { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps: realSet(exercise, 6 + i, i) });
  }
  return { sessionId, exercises };
}

describe.skipIf(!test)("GET /api/circle/[token]", () => {
  it("cannot return a health field: at every step of the day the answer is the five fields and nothing else", async () => {
    const demo = await readyDay();
    const [juror, second, third] = demo.tokens;
    const answers: unknown[] = [];
    const everyone = async () => { for (const token of demo.tokens) answers.push(await view(token)); };

    await everyone();
    await inviteCircle(testDeps, demo.memberId);
    await answerInvitation(testDeps, juror, "accept");
    await answerInvitation(testDeps, second, "decline");
    await everyone();
    const { sessionId, exercises } = await sessionUpToTheSets(demo.memberId);
    expect((await cheer(juror)).status).toBe(200);
    await everyone();
    const finished = await finishSession(testDeps, demo.memberId, { sessionId, reason: "completed" });
    // berries-3 (D-249): 100, 110 with the circle, doubled since the member opened the session themselves.
    expect(finished.berries.total).toBe(220);
    await everyone();
    expect(await view(third)).toMatchObject({ invitation: "invited", session: "finished", showedUp: true });

    expect(answers).toHaveLength(12);
    const secrets = [
      demo.memberId, ...demo.seed.circle.map((c) => c.id), ...demo.tokens.map(hashToken), demo.seed.routine.id, sessionId,
      ...exercises.flatMap((e) => [e.id, e.name]),
      "neck", "shoulder", "tight", "berr", "rep", "form", "exercise", "ache", "target", "detected", "shrug",
    ];
    for (const answer of answers) {
      // The contract's schema is strict: an extra key fails.
      expect(CircleView.safeParse(answer).success).toBe(true);
      expect(Object.keys(answer as object).sort()).toEqual(["canCheer", "invitation", "memberFirstName", "session", "showedUp"]);
      const text = JSON.stringify(answer);
      // No count, no berry number, no id: the answer holds no digit at all.
      expect(text).not.toMatch(/\d/);
      for (const secret of secrets) expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  });

  it("tells each circle member only their own status, and the session only to those invited or joined", async () => {
    const demo = await readyDay();
    const [juror, second, third] = demo.tokens;
    await inviteCircle(testDeps, demo.memberId);
    await answerInvitation(testDeps, juror, "accept");
    await answerInvitation(testDeps, second, "decline");
    const { sessionId } = await sessionUpToTheSets(demo.memberId);

    expect(await view(juror)).toEqual({ memberFirstName: "Jessica", invitation: "joined", session: "started", showedUp: false, canCheer: true });
    expect(await view(second)).toEqual({ memberFirstName: "Jessica", invitation: "declined", session: "not_started", showedUp: false, canCheer: false });
    expect(await view(third)).toEqual({ memberFirstName: "Jessica", invitation: "invited", session: "started", showedUp: false, canCheer: false });

    await finishSession(testDeps, demo.memberId, { sessionId, reason: "completed" });
    expect(await view(juror)).toEqual({ memberFirstName: "Jessica", invitation: "joined", session: "finished", showedUp: true, canCheer: false });
    expect(await view(second)).toEqual({ memberFirstName: "Jessica", invitation: "declined", session: "not_started", showedUp: false, canCheer: false });
  });

  it("a person who was never asked learns nothing, while the session runs and after it", async () => {
    const demo = await readyDay();
    // The member starts alone, without asking the circle.
    const { sessionId } = await sessionUpToTheSets(demo.memberId);
    const nothing = { memberFirstName: "Jessica", invitation: "none", session: "not_started", showedUp: false, canCheer: false };
    for (const token of demo.tokens) expect(await view(token)).toEqual(nothing);
    expect((await cheer(demo.tokens[0])).status).toBe(403);
    await finishSession(testDeps, demo.memberId, { sessionId, reason: "completed" });
    for (const token of demo.tokens) expect(await view(token)).toEqual(nothing);
  });

  it("an unknown token is a 404 for the page and for the cheer", async () => {
    expect((await get("not-a-token")).status).toBe(404);
    expect((await cheer("not-a-token")).status).toBe(404);
  });
});

describe.skipIf(!test)("POST /api/circle/[token]/cheer", () => {
  it("is allowed once every five seconds per person, only for someone who joined, only during the session", async () => {
    const demo = await readyDay();
    const [juror, second, third] = demo.tokens;
    await inviteCircle(testDeps, demo.memberId);
    await answerInvitation(testDeps, juror, "accept");
    await answerInvitation(testDeps, third, "accept");
    await answerInvitation(testDeps, second, "decline");

    // Before the session: refused.
    const early = await cheer(juror);
    expect(early.status).toBe(403);
    expect(await early.json()).toEqual({ error: { code: "refused", message: "A cheer is possible only during the session." } });

    const { sessionId } = await sessionUpToTheSets(demo.memberId);
    expect((await cheer(juror)).status).toBe(200);
    expect((await view(juror)).canCheer).toBe(false);

    // Within five seconds: refused. Another person's limit is their own.
    wait(4);
    const tooSoon = await cheer(juror);
    expect(tooSoon.status).toBe(403);
    expect((await tooSoon.json()).error.message).toBe("One cheer every five seconds.");
    expect((await cheer(third)).status).toBe(200);

    // After five seconds: allowed again.
    wait(1);
    expect((await view(juror)).canCheer).toBe(true);
    expect((await cheer(juror)).status).toBe(200);

    // Someone who declined: refused.
    const declined = await cheer(second);
    expect(declined.status).toBe(403);
    expect((await declined.json()).error.message).toBe("Only someone who joined can cheer.");

    // After the session: refused.
    wait(10);
    await finishSession(testDeps, demo.memberId, { sessionId, reason: "completed" });
    expect((await cheer(juror)).status).toBe(403);
  });
});
