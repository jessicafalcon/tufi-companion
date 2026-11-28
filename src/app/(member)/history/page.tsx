"use client";

import { Page, Text } from "@/components";
import { ScreenNotes } from "../../_lib/ScreenNotes";
import { HistoryCard } from "../HistoryCard";
import { useMemberToday } from "../MemberTodayProvider";

// Your history (D-075): the "From your Mo history" card, moved off Today, from the same read of /member/today.
export default function HistoryScreen() {
  const { today, todayDay, reconnecting } = useMemberToday();
  return (
    <Page title="Your history" note={<ScreenNotes reconnecting={reconnecting} />}>
      {today && todayDay ? <HistoryCard history={today.history} todayDay={todayDay} /> : <Text tone="muted">Loading</Text>}
    </Page>
  );
}
