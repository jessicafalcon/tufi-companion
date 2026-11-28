import type { MemberCalendar, MemberToday } from "@/contract";
import { Button, IntroLine, LinkButton, Notice, SampleDataLabel, SettingRow, SettingsGroup, Switch } from "@/components";
import { timeLabel } from "../../_lib/format";
import { withQuery } from "../../_lib/memberQuery";
import { TAP_FAILED_TEXT } from "../../_lib/texts";
import { hasLowEnergy } from "../calendar/weekBlocks";

// Settings (D-059, D-238). What is real: the name, the aches and the slot's length from /member/today,
// the sources as the week's answer shows them, the Google sign-in link, and the trace setting. The rest
// is drawn and says it is not built.

/** The backend's Google sign-in for the member's calendar (D-124). A page to go to, never a request to fetch. */
export const GOOGLE_CALENDAR_START = "/api/calendar/google/start";

export const SETTINGS_INTRO = "Your preferences and data sources. Everything here is yours to control.";
export const STUB_TEXTS = {
  profile: "Editing your profile is not built yet.",
  disconnect: "Disconnecting is not built yet.",
  wearable: "Connecting a wearable is not built yet.",
  hours: "Editing your hours is not built yet.",
} as const;
export type Stub = keyof typeof STUB_TEXTS;

const WEARABLE_WORDS = "an energy estimate from your watch, so slots avoid your low hours";

/** "Neck and shoulders", "Neck", "Shoulders", or nothing, from the aches of the history. */
export function workingOn(history: MemberToday["history"]): string | null {
  const neck = history.some((h) => h.ache === "neck");
  const shoulder = history.some((h) => h.ache === "shoulder");
  return neck && shoulder ? "Neck and shoulders" : neck ? "Neck" : shoulder ? "Shoulders" : null;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/**
 * The member's hours for exercise, read from the seven windows of the week's answer on the Paris clock
 * (D-064, D-243): "Weekdays 09:00–17:00 · Weekends 07:00–22:00" when Monday to Friday share their hours and
 * Saturday and Sunday theirs, "Every day 07:00–23:00" when all seven do, otherwise each day from Monday.
 */
export function hoursLine(calendar: MemberCalendar): string {
  const byWeekday = new Map<string, string>();
  for (const d of calendar.days) {
    // getUTCDay: 0 is Sunday; the list starts on Monday.
    const weekday = WEEKDAYS[(new Date(`${d.day}T12:00:00Z`).getUTCDay() + 6) % 7];
    byWeekday.set(weekday, `${timeLabel(d.window.start)}–${timeLabel(d.window.end)}`);
  }
  const all = WEEKDAYS.map((w) => byWeekday.get(w));
  const same = (list: (string | undefined)[]) => list[0] !== undefined && list.every((h) => h === list[0]);
  if (same(all)) return `Every day ${all[0]}`;
  if (same(all.slice(0, 5)) && same(all.slice(5))) return `Weekdays ${all[0]} · Weekends ${all[5]}`;
  return WEEKDAYS.filter((w) => byWeekday.has(w))
    .map((w) => `${w} ${byWeekday.get(w)}`)
    .join(", ");
}

export function SettingsView({
  today,
  calendar,
  notice,
  busy,
  tapFailed = false,
  query = "",
  onStub,
  onTraceOptIn,
}: {
  today: MemberToday;
  /** The week's answer, "failed", or null while it is being read. */
  calendar: MemberCalendar | "failed" | null;
  notice: Stub | null;
  busy: boolean;
  /** A tap did not reach the server: the trace switch (D-205). */
  tapFailed?: boolean;
  /** The page's query, carried on to the member pages it links to (D-203). */
  query?: string;
  onStub: (stub: Stub) => void;
  onTraceOptIn: (enabled: boolean) => void;
}) {
  const aches = workingOn(today.history);
  const slot = today.day.proposedSlot;
  const minutes = slot ? Math.round((Date.parse(slot.end) - Date.parse(slot.start)) / 60_000) : null;
  const week = calendar === "failed" ? null : calendar;
  const edit = (
    <Button variant="link" size="inline" onClick={() => onStub("profile")}>
      Edit
    </Button>
  );
  const on = (label: string, testId: string) => <Switch checked label={label} onChange={() => onStub("disconnect")} testId={testId} />;

  return (
    <>
      <IntroLine testId="settings-intro">{SETTINGS_INTRO}</IntroLine>
      {tapFailed ? <Notice testId="tap-failed">{TAP_FAILED_TEXT}</Notice> : null}
      {notice ? <Notice testId="settings-not-built">{STUB_TEXTS[notice]}</Notice> : null}

      <SettingsGroup label="Profile" testId="settings-profile">
        <SettingRow title="Name" line={today.member.firstName} action={edit} testId="settings-name" />
        {aches ? <SettingRow title="What you're working on" line={aches} tag={<SampleDataLabel />} action={edit} testId="settings-aches" /> : null}
        {minutes ? <SettingRow title="Session length" line={`About ${minutes} minutes · Tufi only suggests slots this long or longer`} action={edit} testId="settings-length" /> : null}
        {week ? (
          <SettingRow
            title="Your hours for exercise"
            line={hoursLine(week)}
            action={
              <Button variant="link" size="inline" onClick={() => onStub("hours")} testId="settings-hours-edit">
                Edit
              </Button>
            }
            testId="settings-hours"
          />
        ) : null}
      </SettingsGroup>

      <SettingsGroup label="Data sources" testId="settings-sources">
        {week?.answeredBy === "google" ? (
          <SettingRow title="Google Calendar" line="Read-only · Connected · busy blocks only, no event titles" action={on("Google Calendar", "settings-google-switch")} testId="settings-google" />
        ) : week ? (
          <SettingRow
            title="Google Calendar"
            line="Not connected · Tufi uses a sample calendar"
            action={
              <LinkButton href={GOOGLE_CALENDAR_START} plain testId="connect-google-calendar">
                Connect
              </LinkButton>
            }
            testId="settings-google"
          />
        ) : (
          <SettingRow title="Google Calendar" line="Read-only · busy blocks only, no event titles" testId="settings-google" />
        )}
        <SettingRow title="Alan · Mo history" line="Read-only · Connected · aches and conditions you've told Mo · sample data" action={on("Alan Mo history", "settings-mo-switch")} testId="settings-mo" />
        {week && hasLowEnergy(week) ? (
          <SettingRow title="Thryve · your wearable" line={`Connected · ${WEARABLE_WORDS} · sample data`} action={on("Thryve wearable", "settings-wearable-switch")} testId="settings-wearable" />
        ) : (
          <SettingRow
            title="Thryve · your wearable"
            line={`Not connected · ${WEARABLE_WORDS}`}
            action={
              <Button variant="secondary" onClick={() => onStub("wearable")} testId="settings-wearable-connect">
                Connect
              </Button>
            }
            testId="settings-wearable"
          />
        )}
      </SettingsGroup>

      <SettingsGroup label="Privacy" testId="settings-privacy">
        <SettingRow
          title="Skeleton trace of flagged reps"
          line="Joint positions only, never an image. Without this, no joint positions are sent."
          action={<Switch checked={today.routine.traceOptIn} label="Keep the skeleton trace of flagged reps" onChange={onTraceOptIn} disabled={busy} testId="settings-trace-opt-in" />}
          testId="settings-trace"
        />
        <SettingRow
          title="Sharing with a physician"
          line="Only when you tap send in the physician log"
          action={
            <LinkButton href={withQuery("/physician-log", query)} variant="link" testId="settings-open-log">
              Open the log
            </LinkButton>
          }
          testId="settings-sharing"
        />
      </SettingsGroup>
    </>
  );
}
