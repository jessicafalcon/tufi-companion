// The week grid (D-051, D-220), on /calendar since D-059: what is drawn where, the "now" slot, the
// sample label, and in which states the suggested slot is drawn (D-232).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberCalendar, MemberToday, type DayState } from "@/contract";
import { createStubBackend } from "../../_stub/backend";
import { SlotView, type SlotActions } from "../SlotView";
import { calendarLine, CalendarView } from "./CalendarView";
import { SLOT_FREE_AND_ENERGY_LINES, SLOT_FREE_AND_ENERGY_TEXT } from "../../_lib/texts";
import { weekAxis, weekLayout } from "./weekBlocks";
import { parisClockMinutes } from "../../_lib/format";

const noop = () => {};
const actions: SlotActions = { onAccept: noop, onSkip: noop, onInvite: noop, onWhereSlot: noop, onStart: noop, onOpenSession: noop, onOpenScorecard: noop };

// Saturday 28 November 2026, the demo's day, 16:00 in Paris (15:00 UTC). The stub proposes 16:00 to 16:10: a
// "now" slot. Its hours (D-064, D-244): 07:00 to 22:00 at the weekend, 09:00 to 17:00 Monday to Friday.
const READ_AT = "2026-11-28T15:00:00.000Z";

function stubAt(steps: string[] = []) {
  const backend = createStubBackend({ now: () => READ_AT });
  backend.handle("GET", ["member", "today"], undefined);
  for (const step of steps) backend.handle("POST", step.split("/").filter(Boolean), undefined);
  return {
    today: MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body),
    calendar: MemberCalendar.parse(backend.handle("GET", ["member", "calendar"], undefined).body),
  };
}

/** The /calendar page's content. With no calendar (the read failed) the page draws no grid. */
const render = (today: MemberToday, calendar: MemberCalendar | null, now = READ_AT) => (calendar ? renderToStaticMarkup(<CalendarView today={today} calendar={calendar} now={now} />) : "");
const renderToday = (today: MemberToday, calendar: MemberCalendar | null, now = READ_AT) =>
  renderToStaticMarkup(<SlotView today={today} todayDay="2026-11-28" now={now} busy={false} tapFailed={false} actions={actions} calendar={calendar} />);

/** Every block on screen, by column: its test id and its label. */
function blocks(html: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of html.split('data-testid="calendar-day-').slice(1)) {
    const day = part.slice(0, 10);
    out[day] = [...part.matchAll(/<rect data-testid="(calendar-[a-z]+)" data-kind="[a-z]+" role="img" aria-label="([^"]+)"/g)].map((m) => `${m[1]}: ${m[2]}`);
  }
  return out;
}

const withSlot = (today: MemberToday, start: string, end: string): MemberToday => ({ ...today, day: { ...today.day, proposedSlot: { start, end } } });

describe("the week grid (D-051, D-220)", () => {
  it("draws seven columns, today first, with the hour labels every two hours from the axis start, 07:00", () => {
    const { today, calendar } = stubAt();
    const html = render(today, calendar);
    expect(html).toContain('data-testid="week-calendar"');
    expect(html).toContain("Your week");
    expect(Object.keys(blocks(html))).toEqual(["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    for (const heading of ["Today 28", "Sun 29", "Mon 30", "Tue 1", "Wed 2", "Thu 3", "Fri 4"]) expect(html).toContain(`>${heading}</text>`);
    // Today's heading in green, semi-bold; the others not (D-236).
    expect(html).toMatch(/class="text-sm fill-accent font-semibold">Today 28<\/text>/);
    expect(html).toMatch(/class="text-sm fill-secondary">Sun 29<\/text>/);
    expect(weekLayout({ calendar, day: today.day, now: READ_AT }).hours.map((h) => h.label)).toEqual(["07:00", "09:00", "11:00", "13:00", "15:00", "17:00", "19:00", "21:00"]);
    expect([...html.matchAll(/<\/span>([A-Za-z ]+)<\/li>/g)].map((m) => m[1])).toEqual(["Now", "Busy", "Lower energy", "Planned"]);
  });

  it("draws each kind of block with its times: busy, available and a later suggested slot, in that order; no missed slot (D-066)", () => {
    const { today, calendar } = stubAt();
    // A slot for later today, 16:05 to 16:15 in Paris: drawn at its own times.
    const html = render(withSlot(today, "2026-11-28T15:05:00.000Z", "2026-11-28T15:15:00.000Z"), calendar);
    expect(blocks(html)["2026-11-28"]).toEqual([
      "calendar-busy: Busy 07:30 to 08:15",
      "calendar-busy: Busy 09:00 to 09:45",
      "calendar-free: Available 16:00 to 22:00",
      "calendar-suggested: Suggested slot 16:05 to 16:15",
    ]);
    expect(blocks(html)["2026-11-29"]).toEqual(["calendar-busy: Busy 09:00 to 10:00", "calendar-free: Available 07:00 to 09:00", "calendar-free: Available 10:00 to 22:00"]);
    // The day holds the seeded missed 10:00 slot; it is not drawn (D-066, D-245).
    expect(today.day.skippedSlots).toHaveLength(1);
    expect(html).not.toMatch(/missed/i);
  });

  it("places each block at its share of the week's axis (D-242)", () => {
    const { today, calendar } = stubAt();
    const [first] = weekLayout({ calendar, day: today.day, now: READ_AT }).columns;
    const busy = first.blocks[0];
    // 07:30 to 08:15 on an axis of 07:00 to 22:00: 30 minutes from the top, 45 minutes long, of 900.
    expect(busy.top).toBeCloseTo(30 / 900, 10);
    expect(busy.height).toBeCloseTo(45 / 900, 10);
  });

  it("draws the 'now' slot from the screen's clock for the slot's length, never in the past", () => {
    const { today, calendar } = stubAt();
    expect(today.day.proposedSlot).toEqual({ start: READ_AT, end: "2026-11-28T15:10:00.000Z" });
    const later = "2026-11-28T15:07:00.000Z"; // the screen's clock, seven minutes after the slot's start
    const html = render(today, calendar, later);
    expect(blocks(html)["2026-11-28"].filter((b) => b.startsWith("calendar-suggested"))).toEqual(["calendar-suggested: Suggested slot 16:07 to 16:17"]);
    const slot = weekLayout({ calendar, day: today.day, now: later }).columns[0].blocks.find((b) => b.kind === "suggested");
    expect(slot).toMatchObject({ start: later, end: "2026-11-28T15:17:00.000Z" });
    expect(slot?.top).toBeCloseTo((9 * 60 + 7) / 900, 10); // 16:07 is 9 h 7 min after 07:00
    // At the slot's own start, it is drawn at its own times.
    expect(blocks(render(today, calendar, READ_AT))["2026-11-28"]).toContain("calendar-suggested: Suggested slot 16:00 to 16:10");
  });

  it("draws a slot for tomorrow in tomorrow's column, and none in today's", () => {
    const { today, calendar } = stubAt();
    const html = render(withSlot(today, "2026-11-29T06:00:00.000Z", "2026-11-29T06:10:00.000Z"), calendar);
    expect(blocks(html)["2026-11-28"].some((b) => b.startsWith("calendar-suggested"))).toBe(false);
    expect(blocks(html)["2026-11-29"]).toContain("calendar-suggested: Suggested slot 07:00 to 07:10");
  });

  it("writes one line under the grid when the fixture answered, and none for Google (D-075)", () => {
    const { today, calendar } = stubAt();
    const fixture = render(today, calendar);
    expect(fixture).toMatch(/data-testid="calendar-sample"[^>]*>The calendar and watch data shown are synthetic\.</);
    expect(fixture.indexOf('data-testid="calendar-sample"')).toBeGreaterThan(fixture.indexOf('role="group" aria-label="Your week"'));
    const google = render(today, { ...calendar, answeredBy: "google" });
    expect(google).toContain('data-testid="week-calendar"');
    expect(google).not.toContain('data-testid="calendar-sample"');
  });

  it("draws the suggested slot while the slot is proposed, the circle suggested or invited, and never a missed one (D-066)", () => {
    for (const steps of [[], ["/member/slot/accept"], ["/member/slot/accept", "/member/circle/invite"]]) {
      const { today, calendar } = stubAt(steps);
      const html = render(today, calendar);
      expect(html).toContain('data-testid="week-calendar"');
      expect(html).toContain('data-testid="calendar-suggested"');
      expect(html).not.toContain('data-testid="calendar-missed"');
    }
  });

  it("on /calendar is drawn in every state of the day, without the suggested slot once it is no longer a proposal (D-232)", () => {
    const { today, calendar } = stubAt();
    for (const state of ["session_active", "scored", "berries_awarded", "no_slot", "slot_skipped"] satisfies DayState[]) {
      const html = render({ ...today, day: { ...today.day, state } }, calendar);
      expect(html).toContain('data-testid="week-calendar"');
      expect(html).toContain('data-testid="calendar-busy"');
      expect(html).not.toContain('data-testid="calendar-suggested"');
      expect(html).not.toContain('data-testid="calendar-missed"');
    }
    // A session started on the stub: the busy and free times stay, the slot goes.
    const backend = createStubBackend({ now: () => READ_AT });
    backend.handle("GET", ["member", "today"], undefined);
    backend.handle("POST", ["member", "slot", "accept"], undefined);
    backend.handle("POST", ["member", "circle", "invite"], undefined);
    expect(backend.handle("POST", ["member", "session", "start"], { scorer: "standin" }).status).toBe(200);
    const started = MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
    expect(started.day.state).toBe("session_active");
    expect(render(started, calendar)).toContain('data-testid="calendar-free"');
    expect(render(started, calendar)).not.toContain('data-testid="calendar-suggested"');
  });

  it("is no longer on Today, in any state (D-059)", () => {
    for (const steps of [[], ["/member/slot/accept"], ["/member/slot/accept", "/member/circle/invite"]]) {
      const { today, calendar } = stubAt(steps);
      const html = renderToday(today, calendar);
      expect(html).toContain('data-testid="slot-card"');
      expect(html).not.toContain('data-testid="week-calendar"');
      expect(html).not.toContain('data-testid="calendar-');
    }
  });
});

// The grid's units since D-236: the columns start at y = 52 and run 640 units. On the stub's axis of 07:00 to
// 22:00 (D-242), 52 is 07:00 and an hour is 640 / 15 units.
const Y0 = 52;
const HOUR = 640 / 15;
const rectOf = (html: string, kind: string) => {
  const m = html.match(new RegExp(`<rect data-testid="calendar-${kind}" data-kind="[A-Za-z]+" role="img" aria-label="([^"]+)" x="[^"]+" y="([^"]+)" width="[^"]+" height="([^"]+)"[^>]*class="([^"]+)"`));
  if (!m) throw new Error(`no ${kind} block`);
  return { label: m[1], y: Number(m[2]), height: Number(m[3]), cls: m[4] };
};
/** The words inside each block of a kind, line by line. */
const insideOf = (html: string, kind: string) => [...html.matchAll(new RegExp(`<svg aria-hidden="true" data-inside="${kind}"[^>]*>(.*?)</svg>`, "g"))].map((g) => [...g[1].matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((t) => t[1]));
const legendOf = (html: string) => [...html.matchAll(/<li[^>]*><span aria-hidden="true" class="([^"]+)"><\/span>([^<]+)<\/li>/g)].map((m) => ({ swatch: m[1], text: m[2] }));
const columnOf = (html: string, day: string) => html.split(`data-testid="calendar-day-${day}"`)[1]?.split('data-testid="calendar-day-')[0] ?? "";
/** Every block of one day's column, in the order drawn: its test id, its label and its class. */
const drawnIn = (html: string, day: string) =>
  [...columnOf(html, day).matchAll(/<rect data-testid="(calendar-[a-z-]+)" data-kind="[A-Za-z]+" role="img" aria-label="([^"]+)"[^>]*class="([^"]+)"/g)].map((m) => ({ id: m[1], label: m[2], cls: m[3] }));
const withReason = (today: MemberToday, reason: "free" | "free_and_energy"): MemberToday => ({ ...today, day: { ...today.day, proposedSlot: { ...today.day.proposedSlot!, reason } } });
/** The stub as with SLOT_PICK=energy: each day has three windows of lower energy and a planned slot. */
function energyStub(at = READ_AT) {
  const backend = createStubBackend({ now: () => at });
  backend.handle("POST", ["demo", "reset"], { key: "stub", stub: { slotPick: "energy" } });
  return {
    today: MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body),
    calendar: MemberCalendar.parse(backend.handle("GET", ["member", "calendar"], undefined).body),
  };
}
const withPlanned = (calendar: MemberCalendar, day: number, start: string, end: string): MemberCalendar => ({ ...calendar, days: calendar.days.map((d, i) => (i === day ? { ...d, plannedSlot: { start, end } } : d)) });

describe("the blocks and their words (D-221, D-236)", () => {
  it("draws the suggested block at least 26 units high from its true start; busy keeps its true height", () => {
    const { today, calendar } = stubAt();
    const html = render(today, calendar, "2026-11-28T15:07:00.000Z"); // 16:07 in Paris
    const slot = rectOf(html, "suggested");
    expect(slot.label).toBe("Suggested slot 16:07 to 16:17"); // unchanged: the true times
    expect(slot.y).toBeCloseTo(Y0 + (9 + 7 / 60) * HOUR, 6);
    expect(slot.height).toBe(26);
    expect(rectOf(html, "busy").height).toBeCloseTo(0.75 * HOUR, 6); // 07:30 to 08:15
  });

  it("writes each block's words inside it, hidden from screen readers: 'Busy', and 'Now' for a slot that is now, 'Suggested' with its start for a later one (D-076)", () => {
    const { today, calendar } = stubAt();
    const html = render(today, calendar, "2026-11-28T15:07:00.000Z");
    expect(insideOf(html, "suggested")).toEqual([["Now"]]);
    expect(insideOf(render(withSlot(today, "2026-11-29T06:00:00.000Z", "2026-11-29T06:10:00.000Z"), calendar), "suggested")).toEqual([["Suggested 07:00"]]);
    expect(insideOf(html, "missed")).toEqual([]);
    expect(insideOf(html, "busy").slice(0, 2)).toEqual([["Busy"], ["Busy"]]);
    expect(insideOf(html, "free")).toEqual([]);
    // The suggested slot is drawn last in its column, over everything else.
    const order = [...columnOf(html, "2026-11-28").matchAll(/<rect data-testid="(calendar-[a-z-]+)"/g)].map((m) => m[1]);
    expect(order.at(-1)).toBe("calendar-suggested");
  });

  it("leaves out a line that does not fit its block", () => {
    const { today, calendar } = stubAt();
    // A busy block of five minutes is about 3 units high: no room for its word.
    const short: MemberCalendar = { ...calendar, days: calendar.days.map((d, i) => (i === 1 ? { ...d, busy: [{ start: "2026-11-29T09:00:00.000Z", end: "2026-11-29T09:05:00.000Z" }] } : d)) };
    expect(drawnIn(render(today, short), "2026-11-29").filter((b) => b.id === "calendar-busy")).toHaveLength(1);
    expect(columnOf(render(today, short), "2026-11-29")).not.toContain('data-inside="busy"');
  });
});

describe("'Free and with energy' on the suggested slot (D-053, D-222, D-236)", () => {
  it("writes the words on two lines inside the block, under 'Suggested' and its start, and the block grows to hold them", () => {
    const { today, calendar } = stubAt();
    const html = render(withReason(today, "free_and_energy"), calendar);
    expect(SLOT_FREE_AND_ENERGY_LINES.join(" ")).toBe(SLOT_FREE_AND_ENERGY_TEXT);
    expect(insideOf(html, "suggested")).toEqual([["Now", "Free and", "with energy"]]);
    expect(rectOf(html, "suggested").height).toBe(53);
    // The legend reads "Now" for the suggested slot (D-076).
    expect(legendOf(html).map((e) => e.text)).toEqual(["Now", "Busy", "Lower energy", "Planned"]);
  });

  it("is the grid of before with no reason or with 'free'", () => {
    const { today, calendar } = stubAt();
    const before = render(today, calendar);
    expect(render(withReason(today, "free"), calendar)).toBe(before);
    expect(before).not.toContain("with energy");
  });
});

describe("the hours of lower energy (D-053, D-223, D-236)", () => {
  it("shades each day's intervals over the free time and under the busy time, at their true heights", () => {
    const { today, calendar } = energyStub();
    // Clipped to each day's hours: three at the weekend, only 13:00 to 15:00 on a weekday (09:00 to 17:00).
    expect(calendar.days.map((d) => d.lowEnergy?.length)).toEqual([3, 3, 1, 1, 1, 1, 1]);
    const html = render(today, calendar);
    // Monday 30: busy 12:30 to 13:30 lies partly inside the 13:00 to 15:00 window; the hours outside 09:00 to 17:00 first.
    const monday = drawnIn(html, "2026-11-30");
    expect(monday.map((b) => `${b.id}: ${b.label}`)).toEqual([
      "calendar-off-hours: Outside your hours",
      "calendar-off-hours: Outside your hours",
      "calendar-free: Available 09:00 to 12:30",
      "calendar-free: Available 13:30 to 17:00",
      "calendar-low-energy: Lower energy",
      "calendar-busy: Busy 12:30 to 13:30",
      "calendar-planned: Planned 09:00",
    ]);
    expect(Object.fromEntries(monday.map((b) => [b.id, b.cls]))).toEqual({
      "calendar-off-hours": "fill-calendar-off-hours",
      "calendar-free": "fill-calendar-free",
      "calendar-low-energy": "fill-calendar-low-energy",
      "calendar-busy": "fill-calendar-busy",
      "calendar-planned": "fill-calendar-planned stroke-calendar-planned-line",
    });
    // Saturday: midnight to 08:30 (drawn from 07:00), 13:00 for two hours, 21:00 to midnight (drawn to 22:00).
    const first = [...html.matchAll(/<rect data-testid="calendar-low-energy"[^>]* y="([^"]+)" width="[^"]+" height="([^"]+)"/g)].slice(0, 3).map((m) => [Number(m[1]), Number(m[2])]);
    const expected = [
      [Y0, 1.5 * HOUR],
      [Y0 + 6 * HOUR, 2 * HOUR],
      [Y0 + 14 * HOUR, 1 * HOUR],
    ];
    expect(first).toHaveLength(3);
    first.forEach(([y, h], k) => {
      expect(y).toBeCloseTo(expected[k][0], 6);
      expect(h).toBeCloseTo(expected[k][1], 6);
    });
    expect(html.match(/data-testid="calendar-low-energy"/g)).toHaveLength(11);
  });

  it("labels each block 'Lower energy' only, with no time, and writes it inside where it fits", () => {
    const { today, calendar } = energyStub();
    const html = render(today, calendar);
    expect(new Set([...html.matchAll(/data-testid="calendar-low-energy"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]))).toEqual(new Set(["Lower energy"]));
    expect(new Set(insideOf(html, "lowEnergy").flat())).toEqual(new Set(["Lower energy"]));
  });
});

describe("the planned slot (D-054, D-225, D-236)", () => {
  it("marks each day's planned slot at its true start, 26 units high, with 'Planned' and its start inside", () => {
    const { today, calendar } = energyStub();
    const html = render(today, calendar);
    const col = columnOf(html, "2026-11-28");
    const m = col.match(/<rect data-testid="calendar-planned"[^>]*aria-label="([^"]+)"[^>]* y="([^"]+)" width="[^"]+" height="([^"]+)"[^>]*><title>([^<]+)<\/title><\/rect><svg aria-hidden="true" data-inside="planned"[^>]*><text[^>]*class="([^"]+)">([^<]+)<\/text>/);
    expect(m?.slice(1, 2)).toEqual(["Planned 08:30"]);
    expect(Number(m?.[2])).toBeCloseTo(Y0 + 1.5 * HOUR, 6);
    expect(m?.slice(3)).toEqual(["26", "Planned 08:30", "text-xs fill-calendar-planned-text font-semibold", "Planned 08:30"]);
    expect(html.match(/data-testid="calendar-planned"/g)).toHaveLength(7);
  });

  it("is not drawn where the suggested slot is drawn over it", () => {
    const { today, calendar } = stubAt();
    const slot = (start: string, end: string): MemberToday => ({ ...today, day: { ...today.day, proposedSlot: { start, end } } });
    const NOW = "2026-11-28T06:00:00.000Z"; // 07:00 in Paris: the slots below are still to come
    const at0830 = withPlanned(calendar, 0, "2026-11-28T07:30:00.000Z", "2026-11-28T07:40:00.000Z");
    const same = render(slot("2026-11-28T07:30:00.000Z", "2026-11-28T07:40:00.000Z"), at0830, NOW);
    expect(same).not.toContain('data-testid="calendar-planned"');
    expect(same).toContain('aria-label="Suggested slot 08:30 to 08:40"');
    // The slot at 08:15: drawn 26 units, to about 08:54, over the planned 08:30.
    expect(render(slot("2026-11-28T07:15:00.000Z", "2026-11-28T07:25:00.000Z"), at0830, NOW)).not.toContain('data-testid="calendar-planned"');
    // The slot at 16:00, far away: the planned slot is drawn.
    expect(render(today, at0830)).toContain('aria-label="Planned 08:30"');
    // The legend never names it (D-075).
    expect(legendOf(same).map((e) => e.text)).not.toContain("Planned nudge");
  });

  it("is drawn over the busy and free times and under the suggested slot; at the missed slot's time nothing is drawn over it (D-066)", () => {
    const { today, calendar } = stubAt();
    // Planned at 10:00, the time of the day's missed slot.
    const html = render(today, withPlanned(calendar, 0, "2026-11-28T09:00:00.000Z", "2026-11-28T09:10:00.000Z"));
    const order = [...columnOf(html, "2026-11-28").matchAll(/<rect data-testid="(calendar-[a-z-]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(["calendar-busy", "calendar-busy", "calendar-free", "calendar-planned", "calendar-suggested"]);
    expect(html).toContain('aria-label="Planned 10:00"');
  });

  it("a planned slot outside the day's window is not drawn", () => {
    const plain = stubAt();
    expect(render(plain.today, withPlanned(plain.calendar, 1, "2026-11-29T04:00:00.000Z", "2026-11-29T04:10:00.000Z"))).not.toContain('data-testid="calendar-planned"');
  });
});

describe("the legend (D-236)", () => {
  it("above the grid: Now, busy, lower energy and planned, in the grid's colours (D-075, D-076)", () => {
    const energy = energyStub();
    const all = render(energy.today, energy.calendar);
    expect(legendOf(all).map((e) => e.text)).toEqual(["Now", "Busy", "Lower energy", "Planned"]);
    // Each swatch in its block's colour; free white with a border.
    expect(Object.fromEntries(legendOf(all).map((e) => [e.text, e.swatch.split(" ").filter((c) => c.startsWith("bg-") || c.startsWith("border-c") || c === "border-outline").join(" ")]))).toMatchObject({
      Now: "bg-calendar-suggested border-calendar-suggested",
      Busy: "bg-calendar-busy border-calendar-busy",
      "Lower energy": "bg-calendar-low-energy border-calendar-low-energy",
      Planned: "bg-calendar-planned border-calendar-planned-line",
    });
    // The legend is inside `week-calendar`, before the grid.
    expect(all.indexOf('aria-label="Legend"')).toBeGreaterThan(all.indexOf('data-testid="week-calendar"'));
    expect(all.indexOf('aria-label="Legend"')).toBeLessThan(all.indexOf('role="group" aria-label="Your week"'));
    // With or without skipped slots, the same legend: no "Missed" (D-066).
    const { today, calendar } = stubAt();
    const noMissed: MemberToday = { ...today, day: { ...today.day, skippedSlots: [] } };
    expect(legendOf(render(noMissed, calendar)).map((e) => e.text)).toEqual(["Now", "Busy", "Lower energy", "Planned"]);
    expect(render(noMissed, calendar)).toBe(render(today, calendar));
  });

  it("draws no missed block and no 'Missed' entry with skipped slots in the day, in every state (D-066, D-245)", () => {
    const { today, calendar } = stubAt(["/member/slot/skip"]);
    expect(today.day.skippedSlots).toHaveLength(2);
    for (const state of ["no_slot", "slot_proposed", "slot_skipped", "circle_suggested", "circle_invited", "session_active", "scored", "berries_awarded"] satisfies DayState[]) {
      const html = render({ ...today, day: { ...today.day, state } }, calendar);
      expect(html, state).toContain('data-testid="week-calendar"');
      expect(html, state).not.toContain('data-testid="calendar-missed"');
      expect(html, state).not.toContain('data-kind="missed"');
      expect(legendOf(html).map((e) => e.text), state).not.toContain("Missed");
      expect(html, state).not.toMatch(/missed/i);
    }
    // With the energy pick, its planned slots and lower energy too.
    const energy = energyStub();
    const skipped: MemberToday = { ...energy.today, day: { ...energy.today.day, skippedSlots: [{ start: "2026-11-28T09:00:00.000Z" }, { start: "2026-11-28T13:00:00.000Z" }] } };
    const html = render(skipped, energy.calendar);
    expect(html).not.toMatch(/missed/i);
    expect(legendOf(html).map((e) => e.text)).toEqual(["Now", "Busy", "Lower energy", "Planned"]);
  });
});

describe("the calendar page around the grid (D-236)", () => {
  it("the serif line names only what the week's answer has", () => {
    const { calendar } = stubAt();
    expect(calendarLine(calendar)).toBe("Your week as Tufi sees it: busy times from your calendar.");
    const energy = energyStub().calendar;
    expect(calendarLine(energy)).toBe("Your week as Tufi sees it: busy times from your calendar, lower energy from your watch, and when Tufi plans to nudge you.");
    const lowOnly: MemberCalendar = { ...energy, days: energy.days.map((d) => ({ ...d, plannedSlot: undefined })) };
    expect(calendarLine(lowOnly)).toBe("Your week as Tufi sees it: busy times from your calendar and lower energy from your watch.");
  });

  it("the sources: three buttons above the grid, to Settings (D-075)", () => {
    const { today, calendar } = stubAt();
    const html = render(today, calendar);
    const texts = html.slice(html.indexOf('data-testid="calendar-sources"'), html.indexOf('data-testid="week-calendar"')).replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "").slice(1, -1);
    expect(texts).toEqual(["Google Calendar", "Thryve watch", "Manage sources"]);
    expect(html).toMatch(/<a [^>]*data-testid="calendar-settings"[^>]*href="\/settings"/);
    // Google Calendar in the busy grey, the watch in the lower-energy amber, "Manage sources" neutral (D-076).
    expect(html).toMatch(/<a [^>]*data-testid="calendar-source-google"[^>]*class="[^"]*bg-calendar-busy/);
    expect(html).toMatch(/<a [^>]*data-testid="calendar-source-watch"[^>]*class="[^"]*bg-calendar-low-energy/);
    expect(html).toMatch(/<a [^>]*data-testid="calendar-settings"[^>]*class="[^"]*bg-background/);
  });

  it("a planned block opens a session through Tufi (via=tufi), the Now block a session as Start now does (D-076, D-249)", () => {
    const energy = energyStub();
    const calendar = withPlanned(energy.calendar, 1, "2026-11-29T07:30:00.000Z", "2026-11-29T07:40:00.000Z");
    const html = renderToStaticMarkup(<CalendarView today={energy.today} calendar={calendar} now={READ_AT} query="?scorer=standin" />);
    const hrefs = (kind: string) => [...html.matchAll(/<a [^>]*>/g)].map((m) => m[0]).filter((a) => a.includes(`data-href-kind="${kind}"`)).map((a) => (/href="([^"]+)"/.exec(a)?.[1] ?? "").replace(/&amp;/g, "&"));
    expect(hrefs("planned").length).toBeGreaterThan(0);
    for (const href of hrefs("planned")) expect(href).toBe("/session?scorer=standin&via=tufi");
    expect(hrefs("suggested")).toEqual(["/session?scorer=standin"]);
    expect(html).not.toMatch(/data-href-kind="(busy|free|lowEnergy|offHours)"/);
  });
});

describe("the calendar's link carries the page's query (D-203)", () => {
  it("'Manage sources' keeps ?scorer=standin", () => {
    const { today, calendar } = stubAt();
    expect(renderToStaticMarkup(<CalendarView today={today} calendar={calendar} now={READ_AT} query="?scorer=standin" />)).toMatch(/data-testid="calendar-settings"[^>]*href="\/settings\?scorer=standin"/);
  });
});

describe("one time axis for the seven days (D-064, D-242)", () => {
  /** Paris clock times on a day of November, as instants (UTC + 1). */
  const at = (day: string, hhmm: string) => new Date(Date.parse(`${day}T${hhmm}:00+01:00`)).toISOString();
  /** The stub's week with each day's window set to these hours (by index, today first), its busy and free times left out. */
  const withWindows = (calendar: MemberCalendar, windows: [string, string][]): MemberCalendar => ({
    ...calendar,
    days: calendar.days.map((d, i) => ({ ...d, window: { start: at(d.day, windows[i][0]), end: at(d.day, windows[i][1]) }, busy: [], free: [] })),
  });
  const offHoursIn = (html: string, day: string) =>
    [...columnOf(html, day).matchAll(/<rect data-testid="calendar-off-hours" data-kind="offHours" role="img" aria-label="([^"]+)" x="[^"]+" y="([^"]+)" width="[^"]+" height="([^"]+)"[^>]*><title>([^<]+)<\/title>/g)].map((m) => ({
      label: m[1],
      y: Number(m[2]),
      height: Number(m[3]),
      title: m[4],
    }));

  it("runs from the earliest window start to the latest window end of the week, in Paris clock minutes", () => {
    const { today, calendar } = stubAt();
    expect(weekAxis(calendar)).toEqual({ from: 7 * 60, to: 22 * 60 });
    const odd = withWindows(calendar, [["09:00", "17:00"], ["08:00", "17:00"], ["09:00", "17:00"], ["09:00", "18:30"], ["09:00", "17:00"], ["10:00", "12:00"], ["09:00", "17:00"]]);
    expect(weekAxis(odd)).toEqual({ from: 8 * 60, to: 18 * 60 + 30 });
    const layout = weekLayout({ calendar: odd, day: today.day, now: READ_AT });
    expect(layout.hours.map((h) => h.label)).toEqual(["08:00", "10:00", "12:00", "14:00", "16:00", "18:00"]);
    expect(layout.hours[1].at).toBeCloseTo(120 / 630, 10);
  });

  it("shades a weekday column's hours outside 09:00 to 17:00: 07:00 to 09:00 and 17:00 to 22:00, drawn first", () => {
    const { today, calendar } = stubAt();
    const html = render(today, calendar);
    const monday = offHoursIn(html, "2026-11-30");
    expect(monday.map((b) => [b.label, b.title])).toEqual([
      ["Outside your hours", "Outside your hours"],
      ["Outside your hours", "Outside your hours"],
    ]);
    expect(monday[0].y).toBeCloseTo(Y0, 6);
    expect(monday[0].height).toBeCloseTo(2 * HOUR, 6);
    expect(monday[1].y).toBeCloseTo(Y0 + 10 * HOUR, 6);
    expect(monday[1].height).toBeCloseTo(5 * HOUR, 6);
    expect(drawnIn(html, "2026-11-30")[0].id).toBe("calendar-off-hours");
    expect(drawnIn(html, "2026-11-30")[0].cls).toBe("fill-calendar-off-hours");
    // No words inside, no block on a weekend day, whose hours are the axis.
    expect(html).not.toContain('data-inside="offHours"');
    expect(offHoursIn(html, "2026-11-28")).toEqual([]);
    expect(offHoursIn(html, "2026-11-29")).toEqual([]);
    // Five weekdays, two blocks each.
    expect(html.match(/data-testid="calendar-off-hours"/g)).toHaveLength(10);
  });

  it("draws a block at 10:00 at the same height in a weekday and a weekend column", () => {
    const { today, calendar } = stubAt();
    const tenToHalfPast = (day: string) => [{ start: at(day, "10:00"), end: at(day, "10:30") }];
    const both: MemberCalendar = { ...calendar, days: calendar.days.map((d, i) => (i === 1 || i === 2 ? { ...d, busy: tenToHalfPast(d.day) } : d)) };
    const [, sunday, monday] = weekLayout({ calendar: both, day: today.day, now: READ_AT }).columns;
    const sun = sunday.blocks.find((b) => b.kind === "busy");
    const mon = monday.blocks.find((b) => b.kind === "busy");
    expect(sun?.label).toBe("Busy 10:00 to 10:30");
    expect(mon?.label).toBe("Busy 10:00 to 10:30");
    expect(mon?.top).toBeCloseTo(sun?.top ?? -1, 10);
    expect(mon?.height).toBeCloseTo(sun?.height ?? -1, 10);
    expect(sun?.top).toBeCloseTo(3 / 15, 10);
    // On screen too.
    const html = render(today, both);
    const yOf = (day: string) => Number(columnOf(html, day).match(/aria-label="Busy 10:00 to 10:30" x="[^"]+" y="([^"]+)"/)?.[1]);
    expect(yOf("2026-11-30")).toBeCloseTo(yOf("2026-11-29"), 6);
    expect(yOf("2026-11-29")).toBeCloseTo(Y0 + 3 * HOUR, 6);
  });

  it("draws the hours outside a day's window only when some day's window is shorter than the axis, and never names them in the legend (D-075)", () => {
    const { today, calendar } = stubAt();
    expect(legendOf(render(today, calendar)).map((e) => e.text)).not.toContain("Outside your hours");
    const sameHours = withWindows(calendar, Array.from({ length: 7 }, () => ["07:00", "22:00"] as [string, string]));
    const html = render(today, sameHours);
    expect(weekLayout({ calendar: sameHours, day: today.day, now: READ_AT }).offHours).toBe(false);
    expect(html).not.toContain('data-testid="calendar-off-hours"');
  });

  it("counts clock minutes in Paris, so the day of a clock change draws no gap", () => {
    // Sunday 28 March 2027: the clock goes from 02:00 to 03:00. 10:00 that day is 08:00 UTC.
    expect(parisClockMinutes("2027-03-28T08:00:00.000Z", "2027-03-28")).toBe(600);
    expect(parisClockMinutes("2026-11-28T09:00:00.000Z", "2026-11-28")).toBe(600);
    expect(parisClockMinutes("2026-11-28T23:00:00.000Z", "2026-11-28")).toBe(1440); // midnight, the next day
  });
});
