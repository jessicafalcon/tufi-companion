import type { MemberCalendar, MemberToday } from "@/contract";
import { LinkButton, Row, Text } from "@/components";
import { withQuery } from "../../_lib/memberQuery";
import { WeekCalendarCard } from "./WeekCalendarCard";
import { hasLowEnergy, hasPlanned, weekShownIn } from "./weekBlocks";

/** The page's subtitle (D-075). */
export const CALENDAR_SUBTITLE = "Your week's sessions, suggested by Tufi.";
/** Under the grid when the week is the fixture (D-075; draft wording for Jessica). */
export const CALENDAR_SYNTHETIC_TEXT = "The calendar and watch data shown are synthetic.";

/** In place of the grid when the week could not be read (D-236). */
export const CALENDAR_FAILED_TEXT = "Your calendar could not be loaded.";

/** The serif line (D-236): what the page shows, from the parts the week's answer has. */
export function calendarLine(calendar: MemberCalendar): string {
  const parts = ["busy times from your calendar", ...(hasLowEnergy(calendar) ? ["lower energy from your watch"] : []), ...(hasPlanned(calendar) ? ["when Tufi plans to nudge you"] : [])];
  const joined = parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
  return `Your week as Tufi sees it: ${joined}.`;
}

/**
 * The /calendar page's content (D-059, D-232, D-236): the serif line, the week grid of D-220 in every
 * state of the day, and where the week came from. Outside the states in which the slot is still a
 * proposal, the suggested slot is not drawn. The missed slots never are (D-066).
 */
export function CalendarView({ today, calendar, now, query = "" }: { today: MemberToday; calendar: MemberCalendar; now: string; query?: string }) {
  const day = weekShownIn(today.day.state) ? today.day : { ...today.day, proposedSlot: null };
  const settings = withQuery("/settings", query);
  return (
    <>
      {/* The sources as three buttons above the grid (D-075), each to Settings; each source in the colour of what it gives the week (D-076). */}
      <Row testId="calendar-sources">
        <LinkButton href={settings} variant="calendarBusy" testId="calendar-source-google">
          Google Calendar
        </LinkButton>
        <LinkButton href={settings} variant="calendarEnergy" testId="calendar-source-watch">
          Thryve watch
        </LinkButton>
        <LinkButton href={settings} testId="calendar-settings">
          Manage sources
        </LinkButton>
      </Row>
      <WeekCalendarCard calendar={calendar} day={day} now={now} query={query} />
      {/* One line for the sample data (D-075), only when the week came from the fixture. */}
      {calendar.answeredBy === "fixture" ? (
        <Text size="caption" tone="muted" testId="calendar-sample">
          {CALENDAR_SYNTHETIC_TEXT}
        </Text>
      ) : null}
    </>
  );
}
