// Settings (D-059, D-238): what is real, what is a stub, and the Google sign-in link moved from /demo.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberCalendar, MemberToday } from "@/contract";
import { createStubBackend } from "../../_stub/backend";
import { GOOGLE_CALENDAR_START, hoursLine, SettingsView, workingOn, type Stub } from "./SettingsView";

function stub(options: Record<string, unknown> = {}) {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  backend.handle("POST", ["demo", "reset"], { key: "stub", stub: options });
  return {
    today: MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body),
    calendar: MemberCalendar.parse(backend.handle("GET", ["member", "calendar"], undefined).body),
  };
}
const view = (today: MemberToday, calendar: MemberCalendar | "failed" | null, notice: Stub | null = null) =>
  renderToStaticMarkup(<SettingsView today={today} calendar={calendar} notice={notice} busy={false} onStub={() => {}} onTraceOptIn={() => {}} />);
const texts = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");
const row = (html: string, testId: string) => {
  const from = html.lastIndexOf("<", html.indexOf(`data-testid="${testId}"`));
  // The next row or group: a <div> or a <section> with a settings test id (a button inside a row has one too).
  const next = html.slice(from + 1).search(/<(div|section) data-testid="settings-/);
  return html.slice(from, next >= 0 ? from + 1 + next : undefined);
};

describe("settings (D-238)", () => {
  it("profile: the name, the aches with the sample tag, the session's length; no days off", () => {
    const { today, calendar } = stub();
    const html = view(today, calendar);
    expect(texts(row(html, "settings-name"))).toEqual(["Name", "Jessica", "Edit"]);
    expect(texts(row(html, "settings-aches"))).toEqual(["What you&#x27;re working on", "Neck and shoulders", "sample data", "Edit"]);
    expect(texts(row(html, "settings-length"))).toEqual(["Session length", "About 10 minutes · Tufi only suggests slots this long or longer", "Edit"]);
    expect(html).not.toContain("Days off");
    expect(workingOn([{ ache: "shoulder", reportedOn: "2026-11-27" }])).toBe("Shoulders");
    // No proposed slot: no length row.
    expect(view({ ...today, day: { ...today.day, proposedSlot: null } }, calendar)).not.toContain("settings-length");
  });

  it("the calendar from the fixture: not connected, with the sign-in as a plain anchor to the start route", () => {
    const { today, calendar } = stub();
    const html = view(today, calendar);
    expect(texts(row(html, "settings-google"))).toEqual(["Google Calendar", "Not connected · Tufi uses a sample calendar", "Connect"]);
    expect(html).toMatch(new RegExp(`<a href="${GOOGLE_CALENDAR_START}" data-testid="connect-google-calendar"[^>]*>Connect</a>`));
    expect(GOOGLE_CALENDAR_START).toBe("/api/calendar/google/start");
    expect(html.match(/calendar\/google/g)).toHaveLength(1);
  });

  it("the calendar from Google: connected, its switch on; before the read answers, no action", () => {
    const { today, calendar } = stub();
    const google = view(today, { ...calendar, answeredBy: "google" });
    expect(texts(row(google, "settings-google"))).toEqual(["Google Calendar", "Read-only · Connected · busy blocks only, no event titles"]);
    expect(google).toMatch(/<button type="button" role="switch" aria-checked="true" aria-label="Google Calendar" data-testid="settings-google-switch" class="[^"]*bg-logo/);
    expect(google).not.toContain("connect-google-calendar");
    for (const read of [null, "failed" as const]) {
      const html = view(today, read);
      expect(texts(row(html, "settings-google"))).toEqual(["Google Calendar", "Read-only · busy blocks only, no event titles"]);
      expect(html).not.toContain("connect-google-calendar");
    }
  });

  it("Mo history connected; the wearable connected only when the week has lower energy", () => {
    const plain = stub();
    expect(texts(row(view(plain.today, plain.calendar), "settings-mo"))).toEqual(["Alan · Mo history", "Read-only · Connected · aches and conditions you&#x27;ve told Mo · sample data"]);
    expect(texts(row(view(plain.today, plain.calendar), "settings-wearable"))).toEqual(["Thryve · your wearable", "Not connected · an energy estimate from your watch, so slots avoid your low hours", "Connect"]);
    const energy = stub({ slotPick: "energy" });
    const html = view(energy.today, energy.calendar);
    expect(texts(row(html, "settings-wearable"))).toEqual(["Thryve · your wearable", "Connected · an energy estimate from your watch, so slots avoid your low hours · sample data"]);
    expect(html).toContain('data-testid="settings-wearable-switch"');
  });

  it("privacy: the real trace switch shows the setting, with its own test id; the log's link", () => {
    const { today, calendar } = stub();
    const on = view(today, calendar);
    expect(on).toMatch(/role="switch" aria-checked="true" aria-label="Keep the skeleton trace of flagged reps" data-testid="settings-trace-opt-in"/);
    expect(on).not.toContain('data-testid="trace-opt-in"');
    expect(texts(row(on, "settings-trace"))).toEqual(["Skeleton trace of flagged reps", "Joint positions only, never an image. Without this, no joint positions are sent."]);
    const off = view({ ...today, routine: { ...today.routine, traceOptIn: false } }, calendar);
    expect(off).toMatch(/role="switch" aria-checked="false"[^>]*data-testid="settings-trace-opt-in" class="[^"]*bg-outline/);
    expect(on).toMatch(/<a [^>]*data-testid="settings-open-log"[^>]*href="\/physician-log"[^>]*>Open the log<\/a>/);
  });

  it("the stubs say they are not built", () => {
    const { today, calendar } = stub();
    expect(view(today, calendar, "profile")).toContain("Editing your profile is not built yet.");
    expect(view(today, calendar, "disconnect")).toContain("Disconnecting is not built yet.");
    expect(view(today, calendar, "wearable")).toContain("Connecting a wearable is not built yet.");
    expect(view(today, calendar, "hours")).toContain("Editing your hours is not built yet.");
    expect(view(today, calendar)).not.toContain("not built");
  });
});

describe("settings after the code review (D-238)", () => {
  it("a failed tap of the trace switch shows the screens' usual line", () => {
    const { today, calendar } = stub();
    const html = renderToStaticMarkup(<SettingsView today={today} calendar={calendar} notice={null} busy={false} tapFailed onStub={() => {}} onTraceOptIn={() => {}} />);
    expect(html).toMatch(/data-testid="tap-failed"[^>]*>That did not go through\. Please try again\.</);
    expect(view(today, calendar)).not.toContain("tap-failed");
  });

  it("the log's link carries the page's query; the Google sign-in link stays as it is", () => {
    const { today, calendar } = stub();
    const html = renderToStaticMarkup(<SettingsView today={today} calendar={calendar} notice={null} busy={false} query="?scorer=standin" onStub={() => {}} onTraceOptIn={() => {}} />);
    expect(html).toMatch(/data-testid="settings-open-log"[^>]*href="\/physician-log\?scorer=standin"/);
    expect(html).toContain(`href="${GOOGLE_CALENDAR_START}" data-testid="connect-google-calendar"`);
  });
});

describe("settings, the hours for exercise (D-064, D-243)", () => {
  /** The week with the window of day `i` (today first) set to these Paris clock times, in November (UTC + 1). */
  const withWindow = (calendar: MemberCalendar, i: number, from: string, to: string): MemberCalendar => ({
    ...calendar,
    days: calendar.days.map((d, k) => (k === i ? { ...d, window: { start: new Date(`${d.day}T${from}:00+01:00`).toISOString(), end: new Date(`${d.day}T${to}:00+01:00`).toISOString() } } : d)),
  });

  it("one row in the profile, read from the seven windows: weekdays and weekends when each group shares its hours", () => {
    const { today, calendar } = stub();
    const html = view(today, calendar);
    expect(texts(row(html, "settings-hours"))).toEqual(["Your hours for exercise", "Weekdays 09:00–17:00 · Weekends 07:00–22:00", "Edit"]);
    expect(html).toMatch(/<button type="button" data-testid="settings-hours-edit"[^>]*>Edit<\/button>/);
    // After the session's length, inside the profile.
    expect(html.indexOf('data-testid="settings-hours"')).toBeGreaterThan(html.indexOf('data-testid="settings-length"'));
    expect(html.indexOf('data-testid="settings-hours"')).toBeLessThan(html.indexOf('data-testid="settings-sources"'));
  });

  it("each day from Monday when the days differ; every day when all seven share their hours", () => {
    const { calendar } = stub();
    // The week runs Friday 27 to Thursday 3: index 5 is Wednesday 2.
    expect(hoursLine(withWindow(calendar, 5, "10:00", "16:00"))).toBe(
      "Mon 09:00–17:00, Tue 09:00–17:00, Wed 10:00–16:00, Thu 09:00–17:00, Fri 09:00–17:00, Sat 07:00–22:00, Sun 07:00–22:00",
    );
    expect(hoursLine(withWindow(calendar, 2, "08:00", "22:00"))).toBe(
      "Mon 09:00–17:00, Tue 09:00–17:00, Wed 09:00–17:00, Thu 09:00–17:00, Fri 09:00–17:00, Sat 07:00–22:00, Sun 08:00–22:00",
    );
    let same = calendar;
    for (let i = 0; i < 7; i++) same = withWindow(same, i, "07:00", "23:00");
    expect(hoursLine(same)).toBe("Every day 07:00–23:00");
  });

  it("is not shown before the week's read answers, nor when it fails", () => {
    const { today } = stub();
    for (const read of [null, "failed" as const]) expect(view(today, read)).not.toContain("settings-hours");
  });
});
