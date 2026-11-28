// A session started from `slot_proposed`, without accepting the slot (D-055), through the route
// functions for the start and the running session, and the workflow for the rest of the day.
// Against a real database, with the seeded demo and the real exercise files. Needs TEST_DATABASE_URL.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemberSession, MemberToday, PhysicianLog, Provenance, Scorecard, SessionStartResponse, dayStreamId } from "@/contract";
import { fixtureCalendar } from "@/db/calendar";
import { fixedClock } from "@/db/clock";
import { InvalidTransitionError, readStream, type Database } from "@/db/event-store";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { realSet, seededDemo } from "@/db/testing/scenario";
import { madeUpWearable } from "@/db/testing/wearable";
import { finishSession, scorecard } from "@/db/workflow/berries";
import { inviteCircle } from "@/db/workflow/circle";
import { recordSet } from "@/db/workflow/session";
import { acceptSlot, ensureSlot, skipSlot } from "@/db/workflow/slot";
import { memberToday, physicianLogFor, provenance } from "@/db/workflow/today";
import { foldDay } from "@/domain/fold";
import { parisInstant } from "@/domain/time";
import { signedAccount } from "../../../_lib/sign-in";
import { GET as getSession } from "../route";
import { POST as postStart } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

// Saturday 28 Nov 2026. At 09:00 the fixture has a meeting until 09:45, so the slot is 09:45 to 09:55: not "now".
const day = "2026-11-28";
const at = (time: string) => {
  const clock = fixedClock(parisInstant(day, Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))));
  return { database: test?.database as Database, clock, calendar: fixtureCalendar(clock) };
};
let testDeps: ReturnType<typeof at> & Record<string, unknown> = at("09:00");
let cookie: string | undefined;
const KEY = "the-demo-key-of-the-start-test";

vi.mock("../../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === "tufi_account" && cookie ? { value: cookie } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => testDeps.database }));

beforeEach(() => {
  vi.stubEnv("DEMO_KEY", KEY);
  cookie = undefined;
  testDeps = at("09:00");
});
afterEach(() => vi.unstubAllEnvs());

const start = () => postStart(new Request("http://localhost/api/member/session/start", { method: "POST", body: JSON.stringify({ scorer: "standin" }) }));
const stream = (memberId: string) => readStream(testDeps.database, { stream: "day", streamId: dayStreamId(memberId, day) });
const types = async (memberId: string) => (await stream(memberId)).map((e) => e.type);

/** The seeded demo read once at 09:00: the day is at `slot_proposed`, with the slot at 09:45. */
async function proposedLater() {
  const demo = await seededDemo(testDeps.database, testDeps.clock);
  const today = await memberToday(testDeps, demo.memberId);
  expect(today.day).toMatchObject({ state: "slot_proposed", skippedSlots: [], proposedSlot: { start: parisInstant(day, 9 * 60 + 45), end: parisInstant(day, 9 * 60 + 55) } });
  cookie = signedAccount(demo.memberId, KEY);
  return demo;
}

/** Records every exercise's set in full with reps that meet the form. */
async function allSets(memberId: string, session: SessionStartResponse) {
  for (const exercise of session.exercises) {
    await recordSet(testDeps, memberId, { sessionId: session.sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps: realSet(exercise, exercise.target.reps, 0) });
  }
}

describe.skipIf(!test)("a session started without accepting the slot (D-055)", () => {
  it("POST /member/session/start from slot_proposed writes session_started and no slot_accepted, and the slot stays as proposed", async () => {
    const { memberId } = await proposedLater();
    testDeps = at("09:05");
    const response = await start();
    expect(response.status).toBe(200);
    const session = SessionStartResponse.parse(await response.json());
    expect(session.exercises).toHaveLength(3);

    expect(await types(memberId)).toEqual(["slot_proposed", "session_started"]);
    const folded = foldDay(await stream(memberId));
    expect(folded.state).toBe("session_active");
    expect(folded.acceptedSlot).toBeNull();
    expect(folded.proposedSlot).toMatchObject({ start: parisInstant(day, 9 * 60 + 45), isNow: false });
    expect(folded.sessions).toHaveLength(1);
    expect(folded.sessions[0]).toMatchObject({ sessionId: session.sessionId });

    // The member's screen and the running session, as after an acceptance.
    const today = MemberToday.parse(await memberToday(testDeps, memberId));
    expect(today.day).toMatchObject({ state: "session_active", skippedSlots: [], proposedSlot: { start: parisInstant(day, 9 * 60 + 45), end: parisInstant(day, 9 * 60 + 55) } });
    expect(today.session).toEqual({ id: session.sessionId, lastCheer: null });
    expect(today.circle.map((c) => c.status)).toEqual(["none", "none", "none"]);
    const running = MemberSession.parse(await (await getSession()).json());
    expect(running).toMatchObject({ sessionId: session.sessionId, scorer: "standin", recordedSets: [] });
    expect(running!.exercises).toEqual(session.exercises);
  });

  it("it is refused where the table refuses it, and what the slot allowed before is refused once the session runs", async () => {
    const { memberId } = await proposedLater();
    expect((await start()).status).toBe(200);
    // A second start while one runs: 409.
    const again = await start();
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe("invalid_transition");
    // The slot can no longer be accepted or declined, and the circle can no longer be asked.
    await expect(acceptSlot(testDeps, memberId)).rejects.toThrow(InvalidTransitionError);
    await expect(skipSlot(testDeps, memberId)).rejects.toThrow(InvalidTransitionError);
    await expect(inviteCircle(testDeps, memberId)).rejects.toThrow(InvalidTransitionError);
    expect(await types(memberId)).toEqual(["slot_proposed", "session_started"]);
  });

  it("a slot proposed for a later time does not pass once the session has started or the day is scored, whenever the screen is read", async () => {
    const { memberId } = await proposedLater();
    testDeps = at("09:05");
    const session = SessionStartResponse.parse(await (await start()).json());
    // 10:30: the 09:45 slot ended at 09:55, and the session is still running.
    testDeps = at("10:30");
    expect((await ensureSlot(testDeps, memberId)).state).toBe("session_active");
    expect((await memberToday(testDeps, memberId)).day).toMatchObject({ state: "session_active", skippedSlots: [] });
    await allSets(memberId, session);
    expect(MemberSession.parse(await (await getSession()).json())!.recordedSets).toHaveLength(3);
    await finishSession(testDeps, memberId, { sessionId: session.sessionId, reason: "completed" });
    // Read again at once, an hour later and late in the evening: nothing is skipped and nothing is proposed.
    for (const time of ["10:31", "11:30", "22:45"]) {
      testDeps = at(time);
      const today = MemberToday.parse(await memberToday(testDeps, memberId));
      expect(today.day).toMatchObject({ state: "berries_awarded", skippedSlots: [], proposedSlot: { start: parisInstant(day, 9 * 60 + 45) } });
    }
    const all = await types(memberId);
    expect(all.filter((type) => type === "slot_proposed")).toHaveLength(1);
    expect(all).not.toContain("slot_skipped");
    expect(all).not.toContain("slot_accepted");
    expect(all).toEqual(["slot_proposed", "session_started", "set_recorded", "set_recorded", "set_recorded", "session_scored", "showed_up", "berries_awarded"]);
  });

  it("before the start, the same slot does pass, as it always did (D-123)", async () => {
    const { memberId } = await proposedLater();
    testDeps = at("10:30");
    const today = await memberToday(testDeps, memberId);
    expect(today.day.skippedSlots).toEqual([{ start: parisInstant(day, 9 * 60 + 45) }]);
    expect(await types(memberId)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed"]);
  });

  it("recording, finishing, the scorecard and the berries are those of a session started after an acceptance", async () => {
    // One member starts from slot_proposed; another accepts the same slot first.
    const direct = await proposedLater();
    const directSession = SessionStartResponse.parse(await (await start()).json());
    const accepted = await proposedLater();
    await acceptSlot(testDeps, accepted.memberId);
    const acceptedSession = SessionStartResponse.parse(await (await start()).json());
    expect(await types(accepted.memberId)).toEqual(["slot_proposed", "slot_accepted", "session_started"]);

    const cards: Scorecard[] = [];
    for (const [memberId, session] of [[direct.memberId, directSession], [accepted.memberId, acceptedSession]] as const) {
      await allSets(memberId, session);
      const card = await finishSession(testDeps, memberId, { sessionId: session.sessionId, reason: "completed" });
      // Started directly, not through Tufi's link: doubled (D-249).
      expect(card.berries).toEqual({ showedUp: 10, form: 70, finished: 20, base: 100, boost: 100, openedByMemberBonus: 100, total: 200, rewarded: true });
      cards.push(Scorecard.parse(await scorecard(testDeps, memberId)));
    }
    const [directCard, acceptedCard] = cards;
    expect(directCard.today?.berries).toEqual(acceptedCard.today?.berries);
    expect(directCard.today?.totals).toEqual(acceptedCard.today?.totals);
    expect(directCard.today?.circleJoined).toBe(false);
    expect(directCard.berryBalance).toBe(acceptedCard.berryBalance);
    expect(directCard.earlierDays).toEqual(acceptedCard.earlierDays);
    expect(directCard.comparison?.text).toBe(acceptedCard.comparison?.text);
    expect(directCard.physicianLogReady).toBe(acceptedCard.physicianLogReady);
    // The only difference between the two days is the acceptance itself.
    expect((await types(accepted.memberId)).filter((type) => type !== "slot_accepted")).toEqual(await types(direct.memberId));
  });

  it("the physician log and the four provenance views answer on a day with no slot_accepted", async () => {
    const { memberId } = await proposedLater();
    const session = SessionStartResponse.parse(await (await start()).json());
    // While the session runs.
    for (const subject of ["berries", "totals", "slot", "comparison"] as const) Provenance.parse(await provenance(testDeps, memberId, subject));
    PhysicianLog.parse(await physicianLogFor(testDeps, memberId));
    await allSets(memberId, session);
    await finishSession(testDeps, memberId, { sessionId: session.sessionId, reason: "completed" });

    const log = PhysicianLog.parse(await physicianLogFor(testDeps, memberId));
    const today = log.days.find((d) => d.day === day)!;
    expect(today).toMatchObject({ done: true, isSample: false });
    expect(today.exercises.map((e) => [e.detected, e.metForm, e.target])).toEqual([[6, 6, 6], [6, 6, 6], [6, 6, 6]]);

    const slot = Provenance.parse(await provenance(testDeps, memberId, "slot"));
    expect(slot.events.filter((e) => e.type.startsWith("slot_")).map((e) => e.type)).toEqual(["slot_proposed"]);
    expect(slot.rule).toMatchObject({ name: "data/slot-rules.json", versionId: expect.stringMatching(/^slot-2@/) });
    const berries = Provenance.parse(await provenance(testDeps, memberId, "berries"));
    expect(berries.events.map((e) => e.type)).toEqual(["session_started", "session_scored", "showed_up", "berries_awarded"]);
    const totals = Provenance.parse(await provenance(testDeps, memberId, "totals"));
    expect(totals.events.map((e) => e.type)).toEqual(["session_started", "set_recorded", "set_recorded", "set_recorded", "session_scored"]);
    Provenance.parse(await provenance(testDeps, memberId, "comparison"));
  });

  it("with SLOT_PICK=energy, a later slot picked by the windows can be started the same way, and keeps its reason", async () => {
    // 07:40, in the fixture's meeting until 08:15: the windows pick 08:20.
    const energy = { slotPick: "energy" as const, wearable: madeUpWearable(day) };
    testDeps = { ...at("07:40"), ...energy };
    const demo = await seededDemo(testDeps.database, testDeps.clock);
    const before = await memberToday(testDeps, demo.memberId);
    expect(before.day.proposedSlot).toEqual({ start: parisInstant(day, 8 * 60 + 20), end: parisInstant(day, 8 * 60 + 30), reason: "free_and_energy" });
    cookie = signedAccount(demo.memberId, KEY);
    expect((await start()).status).toBe(200);
    testDeps = { ...at("09:50"), ...energy };
    const after = await memberToday(testDeps, demo.memberId);
    expect(after.day).toMatchObject({ state: "session_active", skippedSlots: [], proposedSlot: before.day.proposedSlot });
    expect(await types(demo.memberId)).toEqual(["slot_proposed", "session_started"]);
  });
});
