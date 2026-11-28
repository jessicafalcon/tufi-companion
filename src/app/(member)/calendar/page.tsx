"use client";

import { Page, Text } from "@/components";
import { ScreenNotes } from "../../_lib/ScreenNotes";
import { useMemberToday } from "../MemberTodayProvider";
import { useCarriedQuery } from "../useCarriedQuery";
import { CALENDAR_FAILED_TEXT, CALENDAR_SUBTITLE, CalendarView } from "./CalendarView";
import { useWeek } from "./useWeek";

// The week (D-051, D-220), on a page of its own since D-059, restyled in D-236. Read once when the page
// opens; never polled. A failed read shows one line in place of the grid.
export default function CalendarScreen() {
  const { today, readAt, reconnecting } = useMemberToday();
  const week = useWeek("open");
  const query = useCarriedQuery();
  const calendar = week === "failed" ? null : week;
  return (
    <Page title="Calendar" width="wide" subtitle={CALENDAR_SUBTITLE} note={<ScreenNotes reconnecting={reconnecting} />}>
      {week === "failed" ? (
        <Text tone="muted" testId="calendar-failed">
          {CALENDAR_FAILED_TEXT}
        </Text>
      ) : today && readAt && calendar ? (
        <CalendarView today={today} calendar={calendar} now={readAt} query={query} />
      ) : (
        <Text tone="muted">Loading</Text>
      )}
    </Page>
  );
}
