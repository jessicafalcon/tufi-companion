// Task 2.2: the slot screen (Today since D-059) shows what the server returned, state by state.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberCalendar, MemberToday } from "@/contract";
import { createStubBackend } from "../_stub/backend";
import { busyAtRead } from "./calendar/weekBlocks";
import { HistoryCard } from "./HistoryCard";
import { SlotView, type SlotActions } from "./SlotView";

const noop = () => {};
const actions: SlotActions = { onAccept: noop, onSkip: noop, onInvite: noop, onWhereSlot: noop, onStart: noop, onOpenSession: noop, onOpenScorecard: noop };

const READ_AT = "2026-11-27T15:00:00.000Z";

function todayAt(steps: string[]) {
  const backend = createStubBackend({ now: () => READ_AT });
  backend.handle("GET", ["member", "today"], undefined);
  for (const step of steps) backend.handle("POST", step.split("/").filter(Boolean), undefined);
  return MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
}

const render = (today: MemberToday, now: string) =>
  renderToStaticMarkup(<SlotView today={today} todayDay="2026-11-27" now={now} busy={false} tapFailed={false} actions={actions} />);

const at = (steps: string[]) => render(todayAt(steps), READ_AT);
/** The text of the page, piece by piece, without the markup. */
const textsOf = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");
/** The markup of one section, found by its test id. */
const sectionOf = (html: string, testId: string) => {
  const from = html.indexOf(`<section data-testid="${testId}"`);
  return from < 0 ? "" : html.slice(from, html.indexOf("</section>", from));
};

describe("slot screen", () => {
  it("shows the history as sample data, Tufi's sentence, the proposal and the validated routine, and no missed slot (D-066)", () => {
    const html = at([]);
    // The history moved to "Your history" (D-075).
    expect(html).not.toContain('data-testid="history-card"');
    const history = renderToStaticMarkup(<HistoryCard history={todayAt([]).history} todayDay="2026-11-27" />);
    // Rows of the history (D-059): the ache, then the day, its first letter in capitals (D-232).
    expect(textsOf(sectionOf(history, "history-card"))).toEqual(["From your Mo history", "sample data", "Tight neck", "Wednesday", "Tight shoulders", "Today"]);
    // The day holds the seeded missed 10:00 slot; the member is not shown it (D-066, D-245).
    expect(todayAt([]).day.skippedSlots).toHaveLength(1);
    expect(html).not.toContain('data-testid="skipped-slots"');
    expect(html).not.toContain("10:00 slot");
    expect(html).not.toMatch(/missed/i);
    expect(html).toMatch(/<h2 data-testid="slot-sentence"[^>]*>Your neck and shoulders are tight again, Jessica\. Now it is a good moment! Let&#x27;s start\. You are available!<\/h2>/);
    expect(html).toContain(">Validated by Alan<");
    expect(html).toContain('data-testid="accept-slot"');
    expect(html).not.toContain('data-testid="circle-card"');
  });

  it("lists no missed slot in any state of the day, with two skipped slots in it (D-066, D-245)", () => {
    const base = todayAt(["/member/slot/skip"]);
    expect(base.day.skippedSlots).toHaveLength(2);
    for (const state of ["no_slot", "slot_proposed", "slot_skipped", "circle_suggested", "circle_invited", "session_active", "scored", "berries_awarded"] as const) {
      const html = render({ ...base, day: { ...base.day, state } }, READ_AT);
      expect(html, state).not.toContain('data-testid="skipped-slots"');
      expect(html, state).not.toMatch(/missed/i);
      expect(html, state).not.toContain("10:00 slot");
    }
  });

  it("suggests the circle only after the slot is accepted", () => {
    const html = at(["/member/slot/accept"]);
    expect(html).toContain("Shall I ask your circle to join you for ten minutes?");
    expect(html).toContain('data-testid="invite-yes"');
    expect(html).toContain("not asked");
    expect(html).not.toContain('data-testid="accept-slot"');
  });

  it("lists each of the three with their status once asked", () => {
    const html = at(["/member/slot/accept", "/member/circle/invite", "/circle/stub-circle-1/accept", "/circle/stub-circle-2/decline"]);
    expect(html).toContain("Camille is with you.");
    expect(html).toMatch(/circle-status-Camille[^>]*>joined</);
    expect(html).toMatch(/circle-status-Sofia[^>]*>declined</);
    expect(html).toMatch(/circle-status-Fabricio[^>]*>asked, waiting</);
    expect(html).toContain('data-testid="start-session"');
    expect(html).not.toContain('data-testid="invite-yes"');
  });

  describe("the clock times of a proposed slot (D-123)", () => {
    // The stub proposes 16:00 to 16:10 in Paris, which is 15:00 to 15:10 UTC.
    const today = todayAt([]);
    const line = "16:00 – 16:10";

    it("are written while the slot's start is still to come", () => {
      expect(today.day.proposedSlot?.start).toBe("2026-11-27T15:00:00.000Z");
      const html = render(today, "2026-11-27T14:59:59.000Z");
      expect(html).toMatch(/data-testid="proposed-slot"[^>]*>16:00 – 16:10</);
      expect(html).not.toContain('data-testid="slot-now"');
      expect(html).toContain('data-testid="accept-slot"');
    });

    it("are left out for a slot that is now or already past, and the sentence and both buttons stay", () => {
      for (const now of ["2026-11-27T15:00:00.000Z", "2026-11-27T15:04:00.000Z", "2026-11-27T15:25:00.000Z"]) {
        const html = render(today, now);
        expect(html).not.toContain(line);
        expect(html).not.toContain('data-testid="proposed-slot"');
        expect(html).toMatch(/data-testid="slot-now"[^>]*>Now</);
        expect(html).toContain("Now it is a good moment!");
        expect(html).toContain('data-testid="accept-slot"');
        expect(html).toContain('data-testid="skip-slot"');
      }
    });

    it("disappear when the clock passes the slot's start while the screen is open", () => {
      const seen = ["2026-11-27T14:59:58.000Z", "2026-11-27T14:59:59.000Z", "2026-11-27T15:00:00.000Z", "2026-11-27T15:00:01.000Z"].map((now) => render(today, now).includes(line));
      expect(seen).toEqual([true, true, false, false]);
    });
  });

  describe("the accepted slot's line (D-217)", () => {
    // The same stub slot, 16:00 to 16:10 in Paris (15:00 to 15:10 UTC), once accepted.
    const accepted = todayAt(["/member/slot/accept"]);
    const acceptedLine = (html: string) => html.match(/data-testid="accepted-slot"[^>]*>([^<]*)</)?.[1];

    it("keeps the clock times for a slot whose start is still to come", () => {
      expect(accepted.day.state).toBe("circle_suggested");
      expect(accepted.day.proposedSlot?.start).toBe("2026-11-27T15:00:00.000Z");
      expect(acceptedLine(render(accepted, "2026-11-27T14:59:59.000Z"))).toBe("Slot accepted: 16:00 to 16:10");
    });

    it("reads \"Slot accepted.\" with no times for a slot that is now, also after its ten minutes", () => {
      for (const now of ["2026-11-27T15:00:00.000Z", "2026-11-27T15:04:00.000Z", "2026-11-27T15:25:00.000Z"]) {
        const html = render(accepted, now);
        expect(acceptedLine(html)).toBe("Slot accepted.");
        expect(html).not.toContain("16:00");
        expect(html).not.toContain("16:10");
      }
    });
  });

});

describe("the slot screen without the circle (D-053, D-224)", () => {
  /** The stub as with CIRCLE_ENABLED=false. */
  function hiddenAt(steps: string[]) {
    const backend = createStubBackend({ now: () => READ_AT });
    backend.handle("POST", ["demo", "reset"], { key: "stub", stub: { circle: false } });
    backend.handle("GET", ["member", "today"], undefined);
    for (const step of steps) backend.handle("POST", step.split("/").filter(Boolean), undefined);
    return MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
  }
  const words = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");

  it("after the slot is accepted offers to start the session and says nothing about the circle", () => {
    const today = hiddenAt(["/member/slot/accept"]);
    expect(today.day.state).toBe("circle_suggested");
    expect(today.circle).toEqual([]);
    const html = render(today, READ_AT);
    expect(html).toMatch(/<button[^>]*data-testid="start-session"[^>]*>Start the session<\/button>/);
    expect(html).toContain('data-testid="start-card"');
    expect(html).toContain("Slot accepted.");
    expect(html.toLowerCase()).not.toContain("circle");
    for (const gone of ["Shall I ask", "invite-yes", "start-without", "Start without them", "not asked", "is with you"]) expect(html).not.toContain(gone);
    // Tufi's sentence says "Let's start" (D-066); besides it, only the button.
    expect(words(html.replace(/<h2 data-testid="slot-sentence".*?<\/h2>/, "")).filter((w) => /start/i.test(w))).toEqual(["Start the session"]);
  });

  it("says nothing about the circle in any state of the day, and offers the start only before the session", () => {
    const base = hiddenAt(["/member/slot/accept"]);
    for (const state of ["no_slot", "slot_proposed", "slot_skipped", "circle_suggested", "circle_invited", "session_active", "scored", "berries_awarded"] as const) {
      const html = render({ ...base, day: { ...base.day, state } }, READ_AT);
      expect(html.toLowerCase()).not.toContain("circle");
      expect(html.includes('data-testid="start-session"')).toBe(state === "circle_suggested" || state === "circle_invited");
    }
  });

  it("while the slot is only proposed, differs from the screen with the circle only by the card's buttons (D-056)", () => {
    const hidden = render(hiddenAt([]), READ_AT);
    const shown = at([]);
    expect(hidden).not.toBe(shown);
    const buttons = /<button type="button" data-testid="(accept-slot|skip-slot|start-now)"[^>]*>[^<]*<\/button>/g;
    const pick = /<a [^>]*data-testid="pick-another-time"[^>]*>Pick another time<\/a>/;
    expect(hidden).toMatch(pick);
    expect(shown).not.toContain("pick-another-time");
    expect(hidden.replace(buttons, "").replace(pick, "")).toBe(shown.replace(buttons, ""));
    expect(hidden.match(buttons)).toHaveLength(1);
    expect(shown.match(buttons)).toHaveLength(2);
  });

  it("with people in the list keeps the circle's card, its suggestion and its buttons, and has no start card", () => {
    const suggested = at(["/member/slot/accept"]);
    expect(suggested).toContain('data-testid="circle-card"');
    expect(suggested).toContain("Shall I ask your circle to join you for ten minutes?");
    expect(suggested).toContain('data-testid="invite-yes"');
    expect(suggested).toContain('data-testid="start-without"');
    expect(suggested).not.toContain('data-testid="start-card"');
    expect(suggested).not.toContain('data-testid="start-session"');
    const invited = at(["/member/slot/accept", "/member/circle/invite"]);
    expect(invited).toContain('data-testid="circle-list"');
    expect(invited).not.toContain('data-testid="start-card"');
    expect(invited.match(/data-testid="start-session"/g)).toHaveLength(1);
  });
});

describe("the nudge on the slot screen (D-054, D-227)", () => {
  /** The stub with its nudge switched on, the steps taken, and then the nudge sent or not. */
  function dayWith(driver: "page" | "whatsapp" | "whatsapp_failed", steps: string[] = [], send = true) {
    const backend = createStubBackend({ now: () => READ_AT });
    backend.handle("POST", ["demo", "reset"], { key: "stub", stub: { nudge: driver } });
    backend.handle("GET", ["member", "today"], undefined);
    for (const step of steps) backend.handle("POST", step.split("/").filter(Boolean), step.endsWith("session/start") ? { scorer: "standin" } : undefined);
    if (send) backend.handle("POST", ["demo", "nudge"], { key: "stub" });
    return MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
  }
  // D-066: always the everyday text, even with the morning's slot missed.
  const TEXT = "Tufi: you&#x27;re free right now. Ten minutes? https://tufi.example";
  const words = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");

  it("shows the message first on the screen, as given, with its time, small and narrow", () => {
    const today = dayWith("page");
    expect(today.nudge).toEqual({ text: "Tufi: you're free right now. Ten minutes? https://tufi.example", at: READ_AT, channel: "page", delivered: true });
    const html = render(today, READ_AT);
    expect(html).toMatch(new RegExp(`<div role="status" data-testid="nudge" class="[^"]*max-w-md[^"]*text-sm[^"]*"><p[^>]*>${TEXT.replace(/[.?]/g, "\\$&")}</p><span data-testid="nudge-time"[^>]*>16:00</span></div>`));
    expect(html.indexOf('data-testid="nudge"')).toBeLessThan(html.indexOf('data-testid="looked-at"'));
    expect(words(html).slice(0, 2)).toEqual([TEXT, "16:00"]);
    // The link is plain text, and the screen adds no word of its own: not the channel, not whether it was delivered.
    expect(html.match(/<div role="status" data-testid="nudge".*?<\/div>/)?.[0]).not.toContain("<a ");
    expect(html).not.toMatch(/WhatsApp|Shown in the app|delivered/);
  });

  it("is the same on the screen whichever way it went", () => {
    const page = render(dayWith("page"), READ_AT);
    expect(render(dayWith("whatsapp"), READ_AT)).toBe(page);
    expect(render(dayWith("whatsapp_failed"), READ_AT)).toBe(page);
  });

  it("stays at the top in every state the server sends it in", () => {
    for (const steps of [["/member/slot/accept"], ["/member/slot/accept", "/member/circle/invite"], ["/member/slot/accept", "/member/session/start"]]) {
      const html = render(dayWith("page", steps), READ_AT);
      expect(words(html)[0]).toBe(TEXT);
    }
  });

  it("draws nothing when the nudge is null or absent: the screen is exactly as before", () => {
    const none = dayWith("page", [], false);
    expect(none.nudge).toBeNull();
    const plain = todayAt([]);
    expect("nudge" in plain).toBe(false);
    expect(render(none, READ_AT)).toBe(render(plain, READ_AT));
    expect(render(none, READ_AT)).not.toContain('data-testid="nudge"');
    // With the nudge, the screen differs from it only by the message.
    const withNudge = render(dayWith("page"), READ_AT);
    expect(withNudge.replace(/<div role="status" data-testid="nudge".*?<\/span><\/div>/, "")).toBe(render(plain, READ_AT));
  });
});

describe("starting without accepting the slot (D-055, D-228)", () => {
  const LINE = "Looks like you have something on right now. If you are free after all, you can still do your exercises.";
  /** The stub with a busy time around 16:00, so its slot is 16:45 to 16:55, not "now". */
  function busyStub(more: Record<string, unknown> = {}) {
    const backend = createStubBackend({ now: () => READ_AT });
    backend.handle("POST", ["demo", "reset"], { key: "stub", stub: { busyNow: true, ...more } });
    return {
      backend,
      today: MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body),
      calendar: MemberCalendar.parse(backend.handle("GET", ["member", "calendar"], undefined).body),
    };
  }
  const view = (today: MemberToday, now: string, calendar: MemberCalendar | null, busy = false) =>
    renderToStaticMarkup(<SlotView today={today} todayDay="2026-11-27" now={now} busy={busy} tapFailed={false} actions={actions} calendar={calendar} />);
  const slotCard = (html: string) => html.slice(html.indexOf('<section data-testid="slot-card"'), html.indexOf("</section>", html.indexOf('<section data-testid="slot-card"')));
  const words = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");

  it("busy now: the line, then 'Start now', under the accept and skip buttons of the slot card", () => {
    const { today, calendar } = busyStub();
    expect(today.day.state).toBe("slot_proposed");
    expect(today.day.proposedSlot).toEqual({ start: "2026-11-27T15:45:00.000Z", end: "2026-11-27T15:55:00.000Z" });
    expect(busyAtRead(calendar)).toBe(true);
    const card = slotCard(view(today, READ_AT, calendar));
    // The time on the left, then the card's column of buttons: accept and skip, the line, "Start now" (D-228).
    const texts = words(card).filter((w) => w !== "Where this came from");
    expect(texts.slice(-4)).toEqual(["Accept this slot", "Skip this slot", LINE, "Start now"]);
    expect(texts.indexOf("16:45 – 16:55")).toBeGreaterThan(-1);
    expect(texts.indexOf("16:45 – 16:55")).toBeLessThan(texts.indexOf("Accept this slot"));
    expect(card).toMatch(/<p data-testid="busy-now"[^>]*>Looks like you have something on right now\. If you are free after all, you can still do your exercises\.<\/p>/);
    expect(card).toMatch(/<button type="button" data-testid="start-now"[^>]*>Start now<\/button>/);
    expect(card.indexOf('data-testid="skip-slot"')).toBeLessThan(card.indexOf('data-testid="busy-now"'));
    expect(card.indexOf('data-testid="busy-now"')).toBeLessThan(card.indexOf('data-testid="start-now"'));
    // Disabled while a tap is being sent, like its neighbours.
    expect(view(today, READ_AT, calendar, true)).toMatch(/<button[^>]*data-testid="start-now"[^>]*disabled=""/);
  });

  it("a later slot outside a busy time: the button stands alone", () => {
    const { today, calendar } = busyStub();
    // The same day, the calendar read after the busy time has ended (16:50).
    const after: MemberCalendar = { ...calendar, now: "2026-11-27T15:50:00.000Z" };
    expect(busyAtRead(after)).toBe(false);
    const later: MemberToday = { ...today, day: { ...today.day, proposedSlot: { start: "2026-11-27T16:00:00.000Z", end: "2026-11-27T16:10:00.000Z" } } };
    const card = slotCard(view(later, "2026-11-27T15:50:00.000Z", after));
    expect(card).toContain('data-testid="start-now"');
    expect(card).not.toContain("busy-now");
    expect(card).not.toContain("something on");
  });

  it("the calendar not read, or its read failed: not taken as busy, the button alone", () => {
    const { today } = busyStub();
    expect(busyAtRead(null)).toBe(false);
    const card = slotCard(view(today, READ_AT, null));
    expect(card).toContain('data-testid="start-now"');
    expect(card).not.toContain("busy-now");
  });

  it("busy is read from the calendar's own now, at the start of an interval and not at its end", () => {
    const { calendar } = busyStub(); // busy 15:45 to 16:45 in Paris
    const at = (now: string) => busyAtRead({ ...calendar, now });
    expect([at("2026-11-27T14:44:59.000Z"), at("2026-11-27T14:45:00.000Z"), at("2026-11-27T15:44:59.000Z"), at("2026-11-27T15:45:00.000Z")]).toEqual([false, true, true, false]);
    // Only today's busy times count: tomorrow's 09:00 to 10:00 read "now" tomorrow at 09:30 is another day's column.
    expect(busyAtRead({ ...calendar, now: "2026-11-28T08:30:00.000Z" })).toBe(false);
  });

  it("a 'now' slot: the screen is as before, no button and no line, even if the calendar says busy", () => {
    const plain = todayAt([]);
    const { calendar } = busyStub();
    const html = view(plain, READ_AT, calendar);
    expect(html).not.toContain("start-now");
    expect(html).not.toContain("busy-now");
    expect(slotCard(html)).toBe(slotCard(render(plain, READ_AT)));
  });

  it("only while the slot is proposed, with the circle shown or hidden", () => {
    const { today, calendar } = busyStub();
    const hidden = busyStub({ circle: false });
    expect(hidden.today.circle).toEqual([]);
    for (const state of ["no_slot", "slot_skipped", "circle_suggested", "circle_invited", "session_active", "scored", "berries_awarded"] as const) {
      expect(view({ ...today, day: { ...today.day, state } }, READ_AT, calendar)).not.toContain("start-now");
      expect(view({ ...hidden.today, day: { ...hidden.today.day, state } }, READ_AT, hidden.calendar)).not.toContain("start-now");
    }
    // With the circle hidden the card is laid out differently since D-056: see the tests of D-230.
    expect(slotCard(view(hidden.today, READ_AT, hidden.calendar))).toContain('data-testid="start-now"');
  });

  it("the stub starts the session from slot_proposed and writes no slot_accepted", () => {
    const { backend } = busyStub();
    expect(backend.handle("POST", ["member", "session", "start"], { scorer: "standin" }).status).toBe(200);
    const started = MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
    expect(started.day.state).toBe("session_active");
    expect(started.day.proposedSlot).toEqual({ start: "2026-11-27T15:45:00.000Z", end: "2026-11-27T15:55:00.000Z" });
    expect(backend.events().some((e) => e.type === "slot_accepted")).toBe(false);
    expect(backend.events().at(-1)?.type).toBe("session_started");
  });

  it("without the stub's option its calendar and its slot are as before", () => {
    const backend = createStubBackend({ now: () => READ_AT });
    const today = MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
    const calendar = MemberCalendar.parse(backend.handle("GET", ["member", "calendar"], undefined).body);
    expect(today.day.proposedSlot?.start).toBe(READ_AT);
    expect(calendar.days[0].busy).toHaveLength(1); // a Friday, 09:00 to 17:00: the fixture's 07:30 to 08:15 is outside (D-244)
    expect(busyAtRead(calendar)).toBe(false);
  });
});

describe("the slot card with the circle hidden: one button, 'Start now' (D-056, D-057, D-230, D-231)", () => {
  const LINE = "Looks like you have something on right now. If you are free after all, you can still do your exercises.";
  function stub(options: Record<string, unknown>, at = READ_AT) {
    const backend = createStubBackend({ now: () => at });
    backend.handle("POST", ["demo", "reset"], { key: "stub", stub: options });
    return {
      backend,
      today: MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body),
      calendar: MemberCalendar.parse(backend.handle("GET", ["member", "calendar"], undefined).body),
    };
  }
  const view = (today: MemberToday, now: string, calendar: MemberCalendar | null, busy = false) =>
    renderToStaticMarkup(<SlotView today={today} todayDay="2026-11-27" now={now} busy={busy} tapFailed={false} actions={actions} calendar={calendar} />);
  const slotCard = (html: string) => html.slice(html.indexOf('<section data-testid="slot-card"'), html.indexOf("</section>", html.indexOf('<section data-testid="slot-card"')));
  const words = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");
  const buttonClass = (html: string, testId: string) => html.match(new RegExp(`<button type="button" data-testid="${testId}" class="([^"]+)"`))?.[1] ?? "";
  const PRIMARY = "bg-accent text-background";
  const SECONDARY = "border-outline bg-background text-text";
  /** The one row of the card with the circle hidden: "Pick another time", a link to the calendar, then "Start now", primary. */
  const ROW = /<div class="[^"]*"><a [^>]*data-testid="pick-another-time"[^>]*href="\/calendar"[^>]*>Pick another time<\/a><button type="button" data-testid="start-now" class="[^"]*bg-accent text-background[^"]*">Start now<\/button><\/div>/;

  it("a 'now' slot: 'Start now' as the card's one button, primary, with no accept and no skip button", () => {
    const { today, calendar } = stub({ circle: false });
    expect(today.day.proposedSlot?.start).toBe(READ_AT);
    const html = view(today, READ_AT, calendar);
    const card = slotCard(html);
    expect(card).not.toContain("accept-slot");
    expect(card).not.toContain("Accept this slot");
    expect(card).not.toContain("skip-slot");
    expect(card).not.toContain("Skip this slot");
    // The rest of the card stays: its label, "Now", the link to where it came from. No missed slot (D-066).
    expect(words(card).slice(0, 2)).toEqual(["Recommended slot · 10 minutes", "Now"]);
    expect(card).not.toContain("skipped-slots");
    expect(card).not.toMatch(/missed/i);
    expect(card).toMatch(ROW);
    expect(words(card).slice(-3)).toEqual(["Pick another time", "Start now", "Where this came from"]);
    expect(card.match(/<button /g)).toHaveLength(1); // the one button; "Where this came from" is a summary
    expect(card).not.toContain("busy-now");
    // Tufi's sentence stays, as the page's serif line.
    expect(html).toMatch(/<h2 data-testid="slot-sentence"[^>]*>[^<]*Now it is a good moment! Let&#x27;s start\. You are available!</);
    // Disabled while a tap is being sent.
    expect(view(today, READ_AT, calendar, true)).toMatch(/<button[^>]*data-testid="start-now"[^>]*disabled=""/);
  });

  it("a 'now' slot never gets the busy line, even if the calendar says busy", () => {
    const { today } = stub({ circle: false });
    const { calendar } = stub({ circle: false, busyNow: true });
    expect(busyAtRead(calendar)).toBe(true);
    expect(view(today, READ_AT, calendar)).not.toContain("busy-now");
  });

  it("a later slot, the calendar busy: the times, then the line, then the one row", () => {
    const { today, calendar } = stub({ circle: false, busyNow: true });
    expect(today.day.proposedSlot?.start).toBe("2026-11-27T15:45:00.000Z");
    const card = slotCard(view(today, READ_AT, calendar));
    expect(card).not.toContain("accept-slot");
    expect(card).not.toContain("skip-slot");
    expect(words(card)[1]).toBe("16:45 – 16:55");
    expect(words(card).slice(-4)).toEqual([LINE, "Pick another time", "Start now", "Where this came from"]);
    expect(card).toMatch(new RegExp(`<p data-testid="busy-now"[^>]*>${LINE.replace(/\./g, "\\.")}</p>${ROW.source}`));
    expect(card.match(/data-testid="start-now"/g)).toHaveLength(1);
  });

  it("a later slot outside a busy time, or with the calendar not read: the row alone", () => {
    const { today, calendar } = stub({ circle: false, busyNow: true });
    const after: MemberCalendar = { ...calendar, now: "2026-11-27T15:50:00.000Z" };
    for (const read of [after, null]) {
      const card = slotCard(view(today, READ_AT, read));
      expect(words(card)[1]).toBe("16:45 – 16:55");
      expect(words(card).slice(-3)).toEqual(["Pick another time", "Start now", "Where this came from"]);
      expect(card).not.toContain("busy-now");
    }
  });


  it("with the circle shown the card keeps accept and skip, and 'Start now', secondary, under them only for a later slot", () => {
    // A "now" slot.
    const now = stub({});
    expect(now.today.circle).toHaveLength(3);
    const nowCard = slotCard(view(now.today, READ_AT, now.calendar));
    expect(words(nowCard).slice(-3)).toEqual(["Accept this slot", "Skip this slot", "Where this came from"]);
    expect(buttonClass(nowCard, "accept-slot")).toContain(PRIMARY);
    expect(buttonClass(nowCard, "skip-slot")).toContain(SECONDARY);
    expect(nowCard).not.toContain("start-now");
    expect(nowCard).not.toContain("pick-another-time");
    // A later slot, busy.
    const later = stub({ busyNow: true });
    const busyCard = slotCard(view(later.today, READ_AT, later.calendar));
    expect(words(busyCard).slice(-5)).toEqual(["Accept this slot", "Skip this slot", LINE, "Start now", "Where this came from"]);
    expect(buttonClass(busyCard, "start-now")).toContain(SECONDARY);
    // A later slot, not busy.
    expect(words(slotCard(view(later.today, READ_AT, null))).slice(-4)).toEqual(["Accept this slot", "Skip this slot", "Start now", "Where this came from"]);
  });

  it("the start card of the accepted state is kept for the hidden circle, and the stub starts from the proposed slot", () => {
    const { backend, today } = stub({ circle: false });
    expect(view({ ...today, day: { ...today.day, state: "circle_suggested" } }, READ_AT, null)).toMatch(/data-testid="start-card".*data-testid="start-session"[^>]*>Start the session</);
    expect(backend.handle("POST", ["member", "session", "start"], { scorer: "standin" }).status).toBe(200);
    expect(backend.events().some((e) => e.type === "slot_accepted")).toBe(false);
    expect(MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body).day.state).toBe("session_active");
  });
});

describe("Today in the journal design (D-059, D-232)", () => {
  function withCalendar(options: Record<string, unknown> = {}, readAt = READ_AT) {
    const backend = createStubBackend({ now: () => readAt });
    backend.handle("POST", ["demo", "reset"], { key: "stub", stub: options });
    return {
      today: MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body),
      calendar: MemberCalendar.parse(backend.handle("GET", ["member", "calendar"], undefined).body),
    };
  }
  const view = (today: MemberToday, now: string, calendar: MemberCalendar | null, extra: { where?: string } = {}) =>
    renderToStaticMarkup(
      <SlotView today={today} todayDay="2026-11-27" now={now} busy={false} tapFailed={false} actions={actions} calendar={calendar} where={extra.where ? <span data-testid="where-inside">{extra.where}</span> : null} />,
    );
  const order = (html: string, ids: string[]) => ids.map((id) => html.indexOf(`data-testid="${id}"`));

  it("puts the parts in the design's order: Tufi's line, the slot, what Tufi looked at, the history, the routine", () => {
    const { today, calendar } = withCalendar();
    const html = view(today, READ_AT, calendar);
    const at = order(html, ["slot-sentence", "slot-card", "looked-at", "routine-next"]);
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // Moved off Today: the week grid to /calendar, the routine card to /routine.
    for (const gone of ["week-calendar", "routine-card", "routine-send", "trace-opt-in"]) expect(html).not.toContain(`data-testid="${gone}"`);
  });

  it("writes Tufi's sentence as the serif line, as given, and nothing under it", () => {
    const { today } = withCalendar();
    const html = view(today, READ_AT, null);
    const line = html.match(/<h2 data-testid="slot-sentence"[^>]*>([^<]*)<\/h2>/)?.[1];
    expect(line).toBe(today.day.slotSentence?.text.replace(/'/g, "&#x27;"));
    expect(html.indexOf("</h2>", html.indexOf('data-testid="slot-sentence"')) + 5).toBe(html.indexOf('<section data-testid="slot-card"'));
  });

  it("puts the slot on one row, the three tiles under it, then 'Go to session' (D-075)", () => {
    const { today } = withCalendar();
    const html = view(today, READ_AT, null);
    expect(html).toMatch(/<h2[^>]*>Recommended slot · 10 minutes<\/h2>/);
    expect(html).not.toContain("slot-contents");
    expect(html).not.toContain("slot-reason");
    const tiles = textsOf(html.slice(html.indexOf('data-testid="today-tiles"'), html.indexOf('data-testid="go-to-session"')));
    expect(tiles.slice(1, 7)).toEqual(["Mo&#x27;s knowledge", "Tight neck, tight shoulders", "Today&#x27;s time slot", "To do", "Your energy", "Low"]);
    expect(html).toMatch(/<a data-testid="go-to-session"[^>]*href="\/session"[^>]*>Go to session<\/a>/);
    const energy: MemberToday = { ...today, day: { ...today.day, proposedSlot: { ...today.day.proposedSlot!, reason: "free_and_energy" } } };
    expect(view(energy, READ_AT, null)).toMatch(/data-testid="tile-energy".*?>High</);
    // A running session: its state and "Continue session" on the slot's right.
    const active = view({ ...today, day: { ...today.day, state: "session_active" } }, READ_AT, null);
    expect(active).toMatch(/data-testid="session-in-progress"[^>]*>Session in progress</);
    expect(active).toMatch(/data-testid="open-session"[^>]*>Continue session</);
    expect(view({ ...today, day: { ...today.day, state: "berries_awarded" } }, READ_AT, null)).toMatch(/data-testid="tile-slot".*?>Passed</);
  });

  it("'Where this came from' is a summary that opens on the slot's provenance and closes it", () => {
    const { today } = withCalendar();
    const closed = view(today, READ_AT, null);
    expect(closed).toMatch(/<details class="[^"]*"><summary data-testid="where-slot"[^>]*>Where this came from<\/summary><\/details>/);
    const open = view(today, READ_AT, null, { where: "the provenance" });
    expect(open).toMatch(/<details open="" class="[^"]*"><summary data-testid="where-slot"[^>]*>Where this came from<\/summary><div[^>]*><span data-testid="where-inside">the provenance<\/span><\/div><\/details>/);
  });

  it("has no Morning/Evening control (D-060)", () => {
    const { today, calendar } = withCalendar();
    const html = view(today, READ_AT, calendar);
    for (const gone of ["time-of-day", "Time of day", "Morning", "Evening", 'role="group"']) expect(html).not.toContain(gone);
  });

  describe("What Tufi looked at", () => {
    const tile = (html: string, testId: string) => {
      const from = html.indexOf(`data-testid="${testId}"`);
      return from < 0 ? null : textsOf(html.slice(from, html.indexOf("</div>", from)).replace(/^[^>]*>/, ""));
    };

    it("counts this week's aches, Monday to Sunday in Paris, and labels them sample data", () => {
      const { today } = withCalendar();
      // The stub's history: neck on Wednesday 25, shoulders on Friday 27. Both in the week of Monday 23.
      expect(today.history.map((h) => h.reportedOn)).toEqual(["2026-11-25", "2026-11-27"]);
      expect(tile(view(today, READ_AT, null), "looked-aches")).toEqual(["2", "aches this week", "Mo history · sample data"]);
      const older: MemberToday = { ...today, history: [{ ache: "neck", reportedOn: "2026-11-22" }, ...today.history.slice(1)] };
      expect(tile(view(older, READ_AT, null), "looked-aches")?.[0]).toBe("1");
    });

    it("gives the first free time of today and the next dip of energy after the screen's clock, from the week's read", () => {
      const { today, calendar } = withCalendar({ slotPick: "energy" });
      expect(calendar.days[0].free[0].start).toBe(READ_AT);
      const html = view(today, READ_AT, calendar);
      expect(tile(html, "looked-free")).toEqual(["16:00", "first free slot", "Calendar · sample data"]);
      // The stub's windows inside a Friday's 09:00 to 17:00 (D-244): 13:00 to 15:00 only. At 10:00 the next is
      // 13:00; at 16:00 none begins later today, so the tile is left out (D-232 (6)).
      expect(tile(view(today, "2026-11-27T09:00:00.000Z", calendar), "looked-energy")).toEqual(["13:00", "energy dips", "Thryve watch · sample data"]);
      expect(tile(html, "looked-energy")).toBeNull();
      // Google answered: its name, and no sample label on that tile.
      expect(tile(view(today, READ_AT, { ...calendar, answeredBy: "google" }), "looked-free")?.[2]).toBe("Google Calendar");
    });

    it("leaves the energy tile out with no hours of lower energy, or none still to begin today", () => {
      const { today, calendar } = withCalendar();
      expect(calendar.days[0].lowEnergy).toBeUndefined();
      expect(view(today, READ_AT, calendar)).not.toContain("looked-energy");
      const energy = withCalendar({ slotPick: "energy" });
      expect(view(energy.today, "2026-11-27T20:30:00.000Z", energy.calendar)).not.toContain("looked-energy");
    });

    it("writes 'none today' with no free time left today, and leaves both calendar tiles out when the read failed", () => {
      const { today, calendar } = withCalendar({ slotPick: "energy" });
      const full: MemberCalendar = { ...calendar, days: calendar.days.map((d, i) => (i === 0 ? { ...d, free: [] } : d)) };
      expect(tile(view(today, READ_AT, full), "looked-free")?.[0]).toBe("none today");
      const failed = view(today, READ_AT, null);
      expect(failed).toContain("looked-aches");
      expect(failed).not.toContain("looked-free");
      expect(failed).not.toContain("looked-energy");
    });
  });

  it("'Up next in your routine': the status, the numbered exercises, and a link to edit them", () => {
    const { today } = withCalendar();
    const section = sectionOf(view(today, READ_AT, null), "routine-next");
    expect(section).toMatch(/<a [^>]*data-testid="edit-routine"[^>]*href="\/routine"[^>]*>Edit routine<\/a>/);
    expect(section).toMatch(/data-testid="routine-status"[^>]*>Validated by Alan</);
    const texts = textsOf(section);
    expect(texts.slice(0, 4)).toEqual(["Up next in your routine", "Edit routine", "Validated by Alan", "See routine"]);
    expect(texts.slice(4)).toEqual(today.routine.exercises.flatMap((e, i) => [String(i + 1), e.name, `${e.sets} × ${e.reps} reps`]));
  });
});

describe("Today's links carry the page's query (D-203, the code review of D-059)", () => {
  it("'Pick another time' and 'Edit routine' keep ?scorer=standin", () => {
    const backend = createStubBackend({ now: () => READ_AT });
    backend.handle("POST", ["demo", "reset"], { key: "stub", stub: { circle: false } });
    const today = MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
    const html = renderToStaticMarkup(<SlotView today={today} todayDay="2026-11-27" now={READ_AT} busy={false} tapFailed={false} actions={actions} query="?scorer=standin" />);
    expect(html).toMatch(/data-testid="pick-another-time"[^>]*href="\/calendar\?scorer=standin"/);
    expect(html).toMatch(/data-testid="edit-routine"[^>]*href="\/routine\?scorer=standin"/);
  });
});
