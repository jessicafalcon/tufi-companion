"use client";

import { useState } from "react";
import { Page, Text } from "@/components";
import { api } from "../../_lib/api";
import { ScreenNotes } from "../../_lib/ScreenNotes";
import { useTap } from "../../_lib/useTap";
import { useWeek } from "../calendar/useWeek";
import { useMemberToday } from "../MemberTodayProvider";
import { useCarriedQuery } from "../useCarriedQuery";
import { SettingsView, type Stub } from "./SettingsView";

// Settings (D-059, D-238). The week is read once when the page opens, never polled (D-220).
export default function SettingsScreen() {
  const { today, version, reconnecting, refresh } = useMemberToday();
  const { busy, tap, failed } = useTap(refresh, version);
  const query = useCarriedQuery();
  const calendar = useWeek("open");
  const [notice, setNotice] = useState<Stub | null>(null);
  return (
    <Page title="Settings" subtitle="Your data, your control" note={<ScreenNotes reconnecting={reconnecting} />}>
      {today ? (
        <SettingsView today={today} calendar={calendar} notice={notice} busy={busy} tapFailed={failed} query={query} onStub={setNotice} onTraceOptIn={(enabled) => tap(() => api.setTraceOptIn(enabled))()} />
      ) : (
        <Text tone="muted">Loading</Text>
      )}
    </Page>
  );
}
