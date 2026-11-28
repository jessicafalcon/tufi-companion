// CIRCLE_ENABLED (D-053), for both values, through the route functions and the member's day.
// The parts that need a database need TEST_DATABASE_URL and are skipped without it.
// `circle_view` finds "today" with the database's clock, so the test clock is the real time.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CircleView, DemoAccounts, MemberToday, dayStreamId } from "@/contract";
import { fixtureCalendar } from "@/db/calendar";
import { readStream, type Database } from "@/db/event-store";
import { loadSeed } from "@/db/seed";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { realSet, seededDemo } from "@/db/testing/scenario";
import { finishSession } from "@/db/workflow/berries";
import { answerInvitation, circleEnabled, inviteCircle } from "@/db/workflow/circle";
import { recordSet, startSession } from "@/db/workflow/session";
import { acceptSlot, ensureSlot } from "@/db/workflow/slot";
import { memberToday } from "@/db/workflow/today";
import { parisDay } from "@/domain/time";
import { POST as postAccept } from "../circle/[token]/accept/route";
import { POST as postCheer } from "../circle/[token]/cheer/route";
import { POST as postDecline } from "../circle/[token]/decline/route";
import { GET as getCircle } from "../circle/[token]/route";
import { POST as postAccounts } from "../demo/accounts/route";
import { POST as postInvite } from "../member/circle/invite/route";
import { signedAccount } from "./sign-in";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const clock = { now: () => new Date().toISOString() };
const testDeps = { database: test?.database as Database, clock, calendar: fixtureCalendar(clock) };
let cookie: string | undefined;
const KEY = "the-demo-key-of-the-circle-flag-test";

vi.mock("./deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === "tufi_account" && cookie ? { value: cookie } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => testDeps.database }));

beforeEach(() => {
  vi.stubEnv("DEMO_RESET_ENABLED", "true");
  vi.stubEnv("DEMO_KEY", KEY);
  cookie = undefined;
});
afterEach(() => vi.unstubAllEnvs());

const hide = () => vi.stubEnv("CIRCLE_ENABLED", "false");
const context = (token: string) => ({ params: Promise.resolve({ token }) });
const request = (path: string, method = "POST") => new Request(`http://localhost/api/${path}`, { method });
const circleRoutes = (token: string) => ({
  page: () => getCircle(request(`circle/${token}`, "GET"), context(token)),
  accept: () => postAccept(request(`circle/${token}/accept`), context(token)),
  decline: () => postDecline(request(`circle/${token}/decline`), context(token)),
  cheer: () => postCheer(request(`circle/${token}/cheer`), context(token)),
});
const accountsWithKey = () => postAccounts(new Request("http://localhost/api/demo/accounts", { method: "POST", body: JSON.stringify({ key: KEY }) }));
const dayTypes = async (memberId: string) =>
  (await readStream(testDeps.database, { stream: "day", streamId: dayStreamId(memberId, parisDay(clock.now())) })).map((e) => e.type);

/** The seeded demo with the slot accepted: the day is at `circle_suggested`. */
async function readyDay() {
  const demo = await seededDemo(testDeps.database, clock);
  await ensureSlot(testDeps, demo.memberId);
  await acceptSlot(testDeps, demo.memberId);
  cookie = signedAccount(demo.memberId, KEY);
  return demo;
}

describe("CIRCLE_ENABLED", () => {
  it("is true by default, and only the value 'false' hides the circle", () => {
    expect(circleEnabled({})).toBe(true);
    expect(circleEnabled({ CIRCLE_ENABLED: "" })).toBe(true);
    expect(circleEnabled({ CIRCLE_ENABLED: "true" })).toBe(true);
    expect(circleEnabled({ CIRCLE_ENABLED: "false" })).toBe(false);
  });
});

describe("POST /api/demo/accounts and the flag", () => {
  it("by default and with 'true': the three circle members", async () => {
    for (const value of [undefined, "true"]) {
      if (value) vi.stubEnv("CIRCLE_ENABLED", value);
      const body = DemoAccounts.parse(await (await accountsWithKey()).json());
      expect(body.circle.map((c) => c.firstName)).toEqual(loadSeed().circle.map((c) => c.firstName));
    }
  });

  it("with 'false': no circle member and no circle address; the member and the reviewer as before", async () => {
    hide();
    const response = await accountsWithKey();
    expect(response.status).toBe(200);
    const body = await response.json();
    const seed = loadSeed();
    expect(body).toEqual({ member: { firstName: seed.member.firstName }, reviewer: { firstName: seed.reviewer.firstName }, circle: [] });
    expect(JSON.stringify(body)).not.toContain("/circle/");
    // The refusals are unchanged.
    expect((await postAccounts(new Request("http://localhost/api/demo/accounts", { method: "POST", body: JSON.stringify({ key: "wrong" }) }))).status).toBe(403);
  });
});

describe.skipIf(!test)("the circle's routes and the member's invitation", () => {
  it("by default: the invitation, the page and the answers work as before", async () => {
    const demo = await readyDay();
    const [juror, second] = demo.tokens;
    const invited = await postInvite();
    expect(invited.status).toBe(200);
    expect(await invited.json()).toEqual({ state: "circle_invited" });
    const page = await circleRoutes(juror).page();
    expect(page.status).toBe(200);
    expect(CircleView.parse(await page.json()).invitation).toBe("invited");
    expect((await circleRoutes(juror).accept()).status).toBe(200);
    expect((await circleRoutes(second).decline()).status).toBe(200);
    expect(await dayTypes(demo.memberId)).toEqual(expect.arrayContaining(["circle_invited", "circle_joined", "circle_declined"]));
  });

  it("with 'false': the invitation is 404 for the signed-in member and without a cookie, and writes nothing", async () => {
    const demo = await readyDay();
    hide();
    const before = await dayTypes(demo.memberId);
    const refused = await postInvite();
    expect(refused.status).toBe(404);
    expect((await refused.json()).error.code).toBe("not_found");
    cookie = undefined;
    expect((await postInvite()).status).toBe(404);
    expect(await dayTypes(demo.memberId)).toEqual(before);
    expect(before).not.toContain("circle_invited");
  });

  it("with 'false': every /circle/[token] route is 404 for a valid token, in the words of an unknown one, and writes nothing", async () => {
    const demo = await readyDay();
    await inviteCircle(testDeps, demo.memberId);
    const [juror] = demo.tokens;
    const unknown = await (await circleRoutes("not-a-token").page()).json();
    hide();
    const before = await dayTypes(demo.memberId);
    for (const [name, call] of Object.entries(circleRoutes(juror))) {
      const response = await call();
      expect([name, response.status]).toEqual([name, 404]);
      expect(await response.json()).toEqual(unknown);
    }
    expect(await dayTypes(demo.memberId)).toEqual(before);
    // Nothing was removed: with the flag back, the same link works and the invitation is still there.
    vi.stubEnv("CIRCLE_ENABLED", "true");
    const page = await circleRoutes(juror).page();
    expect(page.status).toBe(200);
    expect(CircleView.parse(await page.json()).invitation).toBe("invited");
  });
});

describe.skipIf(!test)("the member's day and the flag", () => {
  it("by default: three people and, in the demo, their three addresses", async () => {
    const demo = await readyDay();
    const today = MemberToday.parse(await memberToday(testDeps, demo.memberId));
    expect(today.circle.map((c) => c.status)).toEqual(["none", "none", "none"]);
    expect(today.demo).toEqual({ circlePageUrls: demo.tokens.map((t) => `/circle/${t}`) });
  });

  it("with 'false': both lists are empty, also for a day on which the circle had already answered", async () => {
    const demo = await readyDay();
    await inviteCircle(testDeps, demo.memberId);
    await answerInvitation(testDeps, demo.tokens[0], "accept");
    hide();
    const today = MemberToday.parse(await memberToday(testDeps, demo.memberId));
    expect(today.circle).toEqual([]);
    expect(today.demo).toEqual({ circlePageUrls: [] });
    expect(JSON.stringify(today)).not.toContain("/circle/");
    // Without the demo, `demo` is null as before.
    vi.stubEnv("DEMO_RESET_ENABLED", "false");
    expect((await memberToday(testDeps, demo.memberId)).demo).toBeNull();
  });

  it("with 'false' the states are unchanged: circle_suggested after the slot is accepted, then a session with no boost", async () => {
    hide();
    const demo = await readyDay();
    const today = await memberToday(testDeps, demo.memberId);
    expect(today.day.state).toBe("circle_suggested");
    expect(today.circle).toEqual([]);
    // Through Tufi's link, so no bonus for opening the app yourself (D-249).
    const { sessionId, exercises } = await startSession(testDeps, demo.memberId, "standin", "tufi");
    for (const exercise of exercises) {
      await recordSet(testDeps, demo.memberId, { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps: realSet(exercise, 6, 0) });
    }
    const card = await finishSession(testDeps, demo.memberId, { sessionId, reason: "completed" });
    expect(card.berries).toMatchObject({ base: 100, boost: 0, total: 100 });
    expect((await memberToday(testDeps, demo.memberId)).day.state).toBe("berries_awarded");
    expect(await dayTypes(demo.memberId)).not.toContain("circle_invited");
  });
});
