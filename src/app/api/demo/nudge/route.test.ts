// POST /api/demo/nudge, the nudge workflow and MemberToday.nudge (D-054), against a real database.
// Needs TEST_DATABASE_URL for all but the refusals. No request leaves the process: the whatsapp
// driver is given a fake `fetch`, and every Twilio value and phone number here is made up.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemberToday, NudgeResult, dayStreamId, eventPayloads, nudgeText } from "@/contract";
import { fixtureCalendar } from "@/db/calendar";
import { fixedClock } from "@/db/clock";
import { readStream, type Database } from "@/db/event-store";
import { whatsappNudge, pageNudge, type Fetch } from "@/db/nudge";
import { loadSeed } from "@/db/seed";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { seededDemo } from "@/db/testing/scenario";
import { madeUpWearable } from "@/db/testing/wearable";
import { sendNudge } from "@/db/workflow/nudge";
import { finishSession } from "@/db/workflow/berries";
import { startSession } from "@/db/workflow/session";
import { acceptSlot, type EnergyDeps } from "@/db/workflow/slot";
import { memberToday } from "@/db/workflow/today";
import { parisInstant } from "@/domain/time";
import { POST } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const KEY = "the-demo-key-of-the-nudge-test";
const TO = "+33600000002";
const TOKEN = "made-up-auth-token-9f3b";
// A day no other test file uses, for the one member the route knows: the seed's. Saturday 5 Dec 2026, 16:00 in Paris.
const routeDay = "2026-12-05";
const routeClock = fixedClock(parisInstant(routeDay, 16 * 60));
const testDeps = { database: test?.database as Database, clock: routeClock, calendar: fixtureCalendar(routeClock) };

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));

const said: string[] = [];
beforeEach(() => {
  vi.stubEnv("DEMO_RESET_ENABLED", "true");
  vi.stubEnv("DEMO_KEY", KEY);
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void said.push(args.map(String).join(" ")));
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://app:3000/api/demo/nudge", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers }));

describe("POST /api/demo/nudge: the refusals", () => {
  it("404 when NUDGE_DRIVER is unset or 'none', even with the right key", async () => {
    for (const driver of [undefined, "", "none"]) {
      if (driver !== undefined) vi.stubEnv("NUDGE_DRIVER", driver);
      const response = await post({ key: KEY });
      expect(response.status).toBe(404);
      expect((await response.json()).error.code).toBe("not_found");
    }
  });

  it("the reset's refusals: 404 when the demo is off or DEMO_KEY is empty, 403 for a wrong key or none (D-074: the nudge always needs it), 422 for no JSON", async () => {
    vi.stubEnv("NUDGE_DRIVER", "page");
    expect((await post({ key: `${KEY}-wrong` })).status).toBe(403);
    expect((await post({})).status).toBe(403);
    vi.stubEnv("MEMBER_OPEN", "true");
    expect((await post({})).status, "MEMBER_OPEN does not open the nudge").toBe(403);
    vi.stubEnv("MEMBER_OPEN", "false");
    expect((await post("not json")).status).toBe(422);
    vi.stubEnv("DEMO_KEY", "");
    expect((await post({ key: "" })).status).toBe(404);
    vi.stubEnv("DEMO_KEY", KEY);
    vi.stubEnv("DEMO_RESET_ENABLED", "false");
    expect((await post({ key: KEY })).status).toBe(404);
  });

  it("an unknown driver is not served: the route fails as the other drivers' routes do", async () => {
    vi.stubEnv("NUDGE_DRIVER", "sms");
    expect((await post({ key: KEY })).status).toBe(500);
  });
});

describe.skipIf(!test)("POST /api/demo/nudge", () => {
  const seedMember = loadSeed().member.id;
  const dayEvents = () => readStream(testDeps.database, { stream: "day", streamId: dayStreamId(seedMember, routeDay) });

  it("with 'page': makes sure the day has a slot, answers the fixed text with the request's own origin, and writes nudge_sent", async () => {
    vi.stubEnv("NUDGE_DRIVER", "page");
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    // Behind a proxy: the forwarded host and protocol are the address the browser used.
    const response = await post({ key: KEY }, { "x-forwarded-host": "tufi.example", "x-forwarded-proto": "https", host: "app:3000" });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(NudgeResult.parse(body)).toEqual(body);
    // The seed's member on a day with no seeded events: no slot passed, and SLOT_PICK is unset, so no energy is said.
    expect(body).toEqual({ kind: "daily", energy: false, channel: "page", delivered: true, text: "Tufi: you're free right now. Ten minutes? https://tufi.example/?via=tufi" });
    const events = await dayEvents();
    expect(events.some((e) => e.type === "slot_proposed")).toBe(true);
    const last = events.at(-1)!;
    expect(last).toMatchObject({ type: "nudge_sent", actor: "system", actorId: null, payload: { kind: "daily", energy: false, channel: "page", delivered: true } });
    expect(Object.keys(last.payload).sort()).toEqual(["channel", "delivered", "energy", "kind"]);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("the link is NUDGE_LINK_URL when set, and without a proxy the request's own host", async () => {
    vi.stubEnv("NUDGE_DRIVER", "page");
    expect((await (await post({ key: KEY })).json()).text).toBe("Tufi: you're free right now. Ten minutes? http://app:3000/?via=tufi");
    vi.stubEnv("NUDGE_LINK_URL", "https://link.example/start");
    expect((await (await post({ key: KEY }, { "x-forwarded-host": "tufi.example" })).json()).text).toBe("Tufi: you're free right now. Ten minutes? https://link.example/start?via=tufi");
  });

  it("with 'whatsapp' and WHATSAPP_PROVIDER=twilio: one request to Twilio; the answer, the event and the log hold neither the number nor the token", async () => {
    vi.stubEnv("NUDGE_DRIVER", "whatsapp");
    vi.stubEnv("WHATSAPP_PROVIDER", "twilio");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACmadeup0000000000000000000000000");
    vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN);
    vi.stubEnv("TWILIO_WHATSAPP_FROM", "+14150000001");
    vi.stubEnv("NUDGE_TO", TO);
    const fetched = vi.fn<Fetch>(async () => new Response(JSON.stringify({ sid: "SMmadeup", status: "queued" }), { status: 201 }));
    vi.stubGlobal("fetch", fetched);
    said.length = 0;
    const sent = await post({ key: KEY }, { "x-forwarded-host": "tufi.example", "x-forwarded-proto": "https" });
    const body = await sent.json();
    expect(body).toMatchObject({ channel: "whatsapp", delivered: true });
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0];
    expect(String(url)).toBe("https://api.twilio.com/2010-04-01/Accounts/ACmadeup0000000000000000000000000/Messages.json");
    expect(Object.fromEntries(new URLSearchParams(init!.body as string))).toEqual({ To: `whatsapp:${TO}`, From: "whatsapp:+14150000001", Body: body.text });

    // Twilio refuses: the request still answers 200, on the page, and says it was not delivered.
    fetched.mockImplementation(async () => new Response(JSON.stringify({ code: 63016, message: `outside the window for ${TO}` }), { status: 400 }));
    const refused = await post({ key: KEY });
    expect(refused.status).toBe(200);
    const refusedBody = await refused.json();
    expect(refusedBody).toMatchObject({ channel: "page", delivered: false });
    const events = await dayEvents();
    expect(events.at(-1)).toMatchObject({ type: "nudge_sent", payload: { channel: "page", delivered: false } });
    expect(events.at(-2)).toMatchObject({ type: "nudge_sent", payload: { channel: "whatsapp", delivered: true } });
    expect(said).toEqual(["nudge: whatsapp answered 400, Twilio error code 63016. Shown on the page instead."]);
    // Nowhere: not in an answer, not in a log line, not in any event of the day.
    const everything = JSON.stringify([body, refusedBody, said, events]);
    for (const secret of [TO, TO.slice(1), TOKEN]) expect(everything).not.toContain(secret);
  });
  it("with 'whatsapp' and no WHATSAPP_PROVIDER: Meta, the default; one POST to the Graph API; nothing holds the number or the token", async () => {
    const META_TOKEN = "EAAmadeupmetatoken0000";
    vi.stubEnv("NUDGE_DRIVER", "whatsapp");
    vi.stubEnv("NUDGE_TO", TO);
    vi.stubEnv("META_WHATSAPP_TOKEN", META_TOKEN);
    vi.stubEnv("META_PHONE_NUMBER_ID", "109876543210987");
    vi.stubEnv("META_GRAPH_VERSION", "v25.0");
    vi.stubEnv("NUDGE_LINK_URL", "https://tufi.example");
    const fetched = vi.fn<Fetch>(async () => new Response(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: "wamid.madeup" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetched);
    said.length = 0;
    const sent = await post({ key: KEY });
    expect(sent.status).toBe(200);
    const body = await sent.json();
    expect(body).toMatchObject({ channel: "whatsapp", delivered: true });
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0];
    expect(String(url)).toBe("https://graph.facebook.com/v25.0/109876543210987/messages");
    expect(JSON.parse(init!.body as string)).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: TO, type: "text", text: { preview_url: false, body: body.text } });

    // The 24-hour window is closed: Meta refuses with 131047. On the page, not delivered.
    fetched.mockImplementation(async () => new Response(JSON.stringify({ error: { code: 131047, message: `Re-engagement message to ${TO}` } }), { status: 400 }));
    const refused = await post({ key: KEY });
    expect(refused.status).toBe(200);
    const refusedBody = await refused.json();
    expect(refusedBody).toMatchObject({ channel: "page", delivered: false });
    const events = await dayEvents();
    expect(events.at(-1)).toMatchObject({ type: "nudge_sent", payload: { channel: "page", delivered: false } });
    expect(events.at(-2)).toMatchObject({ type: "nudge_sent", payload: { channel: "whatsapp", delivered: true } });
    expect(said).toEqual(["nudge: meta answered 400, error code 131047. Shown on the page instead."]);
    const everything = JSON.stringify([body, refusedBody, said, events]);
    for (const secret of [TO, TO.slice(1), META_TOKEN]) expect(everything).not.toContain(secret);
  });

  it("with 'whatsapp' and WHATSAPP_PROVIDER=callmebot: one GET to CallMeBot, no Twilio value needed; nothing holds the number or the key", async () => {
    const APIKEY = "7654321";
    vi.stubEnv("NUDGE_DRIVER", "whatsapp");
    vi.stubEnv("WHATSAPP_PROVIDER", "callmebot");
    vi.stubEnv("NUDGE_TO", TO);
    vi.stubEnv("CALLMEBOT_APIKEY", APIKEY);
    vi.stubEnv("NUDGE_LINK_URL", "https://tufi.example");
    const fetched = vi.fn<Fetch>(async () => new Response("<p>Message queued. You will receive it in a few seconds.</p>", { status: 200 }));
    vi.stubGlobal("fetch", fetched);
    said.length = 0;
    const sent = await post({ key: KEY });
    expect(sent.status).toBe(200);
    const body = await sent.json();
    expect(body).toMatchObject({ channel: "whatsapp", delivered: true });
    expect(fetched).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetched.mock.calls[0][0]));
    expect(`${url.origin}${url.pathname}`).toBe("https://api.callmebot.com/whatsapp.php");
    expect(Object.fromEntries(url.searchParams)).toEqual({ phone: TO, text: body.text, apikey: APIKEY });
    expect(body.text).toMatch(/ https:\/\/tufi\.example\/\?via=tufi$/);

    // A bad key: CallMeBot answers 200 with a page that does not say "Message queued". On the page, not delivered.
    fetched.mockImplementation(async () => new Response(`<p>APIKey is invalid for ${TO}</p>`, { status: 200 }));
    const refused = await post({ key: KEY });
    expect(refused.status).toBe(200);
    const refusedBody = await refused.json();
    expect(refusedBody).toMatchObject({ channel: "page", delivered: false });
    const events = await dayEvents();
    expect(events.at(-1)).toMatchObject({ type: "nudge_sent", payload: { channel: "page", delivered: false } });
    expect(events.at(-2)).toMatchObject({ type: "nudge_sent", payload: { channel: "whatsapp", delivered: true } });
    expect(said).toEqual(['nudge: callmebot answered 200 without "Message queued". Shown on the page instead.']);
    const everything = JSON.stringify([body, refusedBody, said, events]);
    for (const secret of [TO, TO.slice(1), APIKEY]) expect(everything).not.toContain(secret);
  });
});

describe.skipIf(!test)("POST /api/demo/nudge: not free now (D-055)", () => {
  // Another day for the seed's member, with a calendar that is busy at the clock's time.
  const busyDay = "2026-12-06";
  const seedMember = loadSeed().member.id;

  it("answers 409 with the code not_free_now, sends nothing and writes no nudge_sent", async () => {
    vi.stubEnv("NUDGE_DRIVER", "whatsapp");
    vi.stubEnv("WHATSAPP_PROVIDER", "twilio");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACmadeup0000000000000000000000000");
    vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN);
    vi.stubEnv("TWILIO_WHATSAPP_FROM", "+14150000001");
    vi.stubEnv("NUDGE_TO", TO);
    const fetched = vi.fn<Fetch>(async () => new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetched);
    const original = { clock: testDeps.clock, calendar: testDeps.calendar };
    // 16:00, in a meeting until 17:00: the slot is 17:00.
    testDeps.clock = fixedClock(parisInstant(busyDay, 16 * 60));
    testDeps.calendar = { ...original.calendar, getBusy: async () => [{ start: parisInstant(busyDay, 15 * 60), end: parisInstant(busyDay, 17 * 60) }] };
    try {
      const response = await post({ key: KEY });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: { code: "not_free_now", message: "The member is not free right now, so the nudge was not sent." } });
      expect(fetched).not.toHaveBeenCalled();
      const events = await readStream(testDeps.database, { stream: "day", streamId: dayStreamId(seedMember, busyDay) });
      expect(events.map((e) => e.type)).not.toContain("nudge_sent");
      expect(events.at(-1)).toMatchObject({ type: "slot_proposed", payload: { start: parisInstant(busyDay, 17 * 60) } });
      // The key is still checked first: a wrong key learns nothing about the member's calendar.
      expect((await post({ key: `${KEY}-wrong` })).status).toBe(403);
    } finally {
      Object.assign(testDeps, original);
    }
  });
});

describe.skipIf(!test)("the nudge workflow and MemberToday.nudge", () => {
  const database = test?.database as Database;
  const day = "2026-11-28";
  const at = (time: string, more: Partial<EnergyDeps> = {}) => {
    const clock = fixedClock(parisInstant(day, Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))));
    return { database, clock, calendar: fixtureCalendar(clock), nudge: pageNudge, ...more };
  };
  const energy = () => ({ slotPick: "energy" as const, wearable: madeUpWearable(day) });
  const link = "https://tufi.example";
  const events = async (memberId: string) => (await readStream(database, { stream: "day", streamId: dayStreamId(memberId, day) })).map((e) => e.type);

  it("'daily' also when the morning's slot passed: the seeded missed slot (D-066)", async () => {
    const deps = at("16:05");
    const { memberId } = await seededDemo(database, deps.clock);
    expect(await sendNudge(deps, memberId, link)).toEqual({ kind: "daily", energy: false, channel: "page", delivered: true, text: "Tufi: you're free right now. Ten minutes? https://tufi.example" });
    // The slot was proposed first, as opening the screen would, and then the nudge was written.
    expect(await events(memberId)).toEqual(["slot_proposed", "slot_skipped", "slot_proposed", "nudge_sent"]);
  });

  it("'daily' when no slot passed this morning, for a member with no events yet", async () => {
    const memberId = randomUUID();
    expect(await sendNudge(at("09:50"), memberId, link)).toMatchObject({ kind: "daily", energy: false, text: "Tufi: you're free right now. Ten minutes? https://tufi.example" });
    expect(await events(memberId)).toEqual(["slot_proposed", "nudge_sent"]);
  });

  it("says 'and with energy' only when the proposed slot's reason is 'free_and_energy'", async () => {
    // 16:05, outside every made-up window.
    const clear = await seededDemo(database, at("16:05").clock);
    expect(await sendNudge(at("16:05", energy()), clear.memberId, link)).toMatchObject({ kind: "daily", energy: true, text: "Tufi: you're free and with energy right now. Ten minutes? https://tufi.example" });
    // 13:10, inside the afternoon window: free now, with the reason 'free'.
    expect(await sendNudge(at("13:10", energy()), randomUUID(), link)).toMatchObject({ kind: "daily", energy: false, text: "Tufi: you're free right now. Ten minutes? https://tufi.example" });
    // A member with no events yet, with energy.
    expect(await sendNudge(at("16:05", energy()), randomUUID(), link)).toMatchObject({ kind: "daily", energy: true, text: "Tufi: you're free and with energy right now. Ten minutes? https://tufi.example" });
  });

  // --- D-055: refused when the member is not free now -----------------------------------------

  /** A channel that records whether it was asked. */
  const watched = () => {
    const asked: string[] = [];
    return { asked, nudge: { sendNudge: async (_memberId: string, text: string) => (asked.push(text), { channel: "page" as const, delivered: true }) } };
  };
  const refusedAt = async (deps: ReturnType<typeof at>, memberId: string) => {
    const before = await events(memberId);
    const channel = watched();
    await expect(sendNudge({ ...deps, nudge: channel.nudge }, memberId, link)).rejects.toMatchObject({ name: "NotFreeNowError", code: "not_free_now" });
    // Nothing was sent, and nothing was written after the slot was made sure of.
    expect(channel.asked).toEqual([]);
    const after = await events(memberId);
    const nudges = (types: string[]) => types.filter((type) => type === "nudge_sent").length;
    expect(nudges(after)).toBe(nudges(before));
    return { before, after };
  };

  it("refused when the proposed slot is for a later time: nothing is sent and no nudge_sent is written", async () => {
    // 09:00: the fixture has a meeting until 09:45, so the slot is 09:45, not now.
    const memberId = randomUUID();
    const { after } = await refusedAt(at("09:00"), memberId);
    // The slot was still made sure of, as opening the screen would, and no nudge was written.
    expect(after).toEqual(["slot_proposed"]);
    // In energy mode too: busy now, and the slot is the later one the windows pick.
    await refusedAt(at("07:40", energy()), randomUUID());
  });

  it("refused when there is no free slot today or tomorrow: the day stays at no_slot", async () => {
    const deps = at("16:05");
    const busy = { ...deps.calendar, getBusy: async () => [{ start: parisInstant(day, 0), end: parisInstant("2026-11-30", 0) }] };
    const memberId = randomUUID();
    const { after } = await refusedAt({ ...deps, calendar: busy }, memberId);
    expect(after).toEqual([]);
  });

  it("a 'now' slot is still a 'now' slot hours later (D-123), so the nudge goes", async () => {
    const memberId = randomUUID();
    await memberToday(at("16:05"), memberId).catch(() => {});
    expect(await sendNudge(at("16:05"), memberId, link)).toMatchObject({ kind: "daily", delivered: true });
    expect(await sendNudge(at("18:30"), memberId, link)).toMatchObject({ kind: "daily", delivered: true });
    expect(await events(memberId)).toEqual(["slot_proposed", "nudge_sent", "nudge_sent"]);
  });

  it("refused once the day is past its proposal: the slot accepted, a session running, the day scored", async () => {
    const deps = at("16:05", energy());
    const { memberId } = await seededDemo(database, deps.clock);
    await memberToday(deps, memberId);
    // Before: a "now" slot, so the nudge goes.
    expect((await sendNudge(deps, memberId, link)).kind).toBe("daily");
    expect((await acceptSlot(deps, memberId)).state).toBe("circle_suggested");
    await refusedAt(deps, memberId);
    const { sessionId } = await startSession(deps, memberId, "standin");
    await refusedAt(deps, memberId);
    await finishSession(deps, memberId, { sessionId, reason: "ended_early" });
    const { before, after } = await refusedAt(deps, memberId);
    expect(after).toEqual(before);
    expect((await memberToday(deps, memberId)).day.state).toBe("berries_awarded");
    // A session started without accepting the slot (D-055) is refused the same way.
    const direct = await seededDemo(database, deps.clock);
    await memberToday(deps, direct.memberId);
    await startSession(deps, direct.memberId, "standin");
    await refusedAt(deps, direct.memberId);
  });

  it("a failed whatsapp send is written as on the page and not delivered, and nothing throws", async () => {
    const fetcher = (async () => { throw new Error(`no route to host for ${TO}`); }) as Fetch;
    const lines: string[] = [];
    const nudge = whatsappNudge({ TWILIO_ACCOUNT_SID: "ACmadeup", TWILIO_AUTH_TOKEN: TOKEN, TWILIO_WHATSAPP_FROM: "+14150000001", NUDGE_TO: TO }, fetcher, { warn: (line: string) => void lines.push(line) });
    const memberId = randomUUID();
    const result = await sendNudge({ ...at("16:05"), nudge }, memberId, link);
    expect(result).toMatchObject({ channel: "page", delivered: false });
    const stored = await readStream(database, { stream: "day", streamId: dayStreamId(memberId, day) });
    expect(stored.at(-1)?.payload).toEqual({ kind: "daily", energy: false, channel: "page", delivered: false });
    expect(eventPayloads.nudge_sent.safeParse(stored.at(-1)?.payload).success).toBe(true);
    expect(JSON.stringify([result, stored, lines])).not.toContain(TO);
  });

  it("MemberToday.nudge: absent when NUDGE_DRIVER is 'none', null before a nudge, then the last one with its text rebuilt", async () => {
    const deps = at("16:05", energy());
    const { memberId } = await seededDemo(database, deps.clock);
    // No driver: the key is not there at all.
    expect("nudge" in MemberToday.parse(await memberToday(deps, memberId, link))).toBe(false);

    vi.stubEnv("NUDGE_DRIVER", "page");
    expect(MemberToday.parse(await memberToday(deps, memberId, link)).nudge).toBeNull();
    await sendNudge(deps, memberId, link);
    const later = at("16:20", energy());
    await sendNudge({ ...later, nudge: { sendNudge: async () => ({ channel: "page" as const, delivered: false }) } }, memberId, link);
    const today = MemberToday.parse(await memberToday(later, memberId, link));
    // The last one, with the event's time; the text from the stored kind and energy and the link.
    expect(today.nudge).toEqual({ text: nudgeText("daily", true, `${link}/?via=tufi`), at: later.clock.now(), channel: "page", delivered: false });
    expect(today.nudge!.text).toBe("Tufi: you're free and with energy right now. Ten minutes? https://tufi.example/?via=tufi");
    // NUDGE_LINK_URL wins over the request's origin, and nothing else of the answer changes.
    vi.stubEnv("NUDGE_LINK_URL", "https://link.example");
    const linked = await memberToday(later, memberId, link);
    expect(linked.nudge!.text).toBe(nudgeText("daily", true, "https://link.example/?via=tufi"));
    expect({ ...linked, nudge: null }).toEqual({ ...today, nudge: null });
    // With the driver off again the key is gone, and the events stay.
    vi.stubEnv("NUDGE_DRIVER", "none");
    expect("nudge" in (await memberToday(later, memberId, link))).toBe(false);
    expect((await events(memberId)).filter((type) => type === "nudge_sent")).toHaveLength(2);
  });
});
