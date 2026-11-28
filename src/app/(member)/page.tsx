"use client";

import { useRouter } from "next/navigation";
import { LinkButton, Page, Text } from "@/components";
import { api } from "../_lib/api";
import { capitalised, todayDateLabel } from "../_lib/format";
import { withQuery } from "../_lib/memberQuery";
import { ScreenNotes } from "../_lib/ScreenNotes";
import { useTap } from "../_lib/useTap";
import { useWeek } from "./calendar/useWeek";
import { todayBadgeText } from "./MemberSidebar";
import { useMemberToday } from "./MemberTodayProvider";
import { ProvenanceView } from "./provenance/ProvenanceView";
import { useProvenance } from "./provenance/useProvenance";
import { SlotView } from "./SlotView";
import { useCarriedQuery } from "./useCarriedQuery";

// Today, the member's main screen (task 2.2, D-059): the slot, what Tufi looked at, the history and the routine.
export default function TodayScreen() {
  const { today, todayDay, readAt, version, reconnecting, refresh } = useMemberToday();
  const router = useRouter();
  const { busy, tap, failed } = useTap(refresh, version);
  const where = useProvenance();
  const query = useCarriedQuery();
  // The week (D-051, D-220, D-232): read once in every state, and again after each skipped slot or on a
  // new day. Never polled: the route asks Google. A failed read is not retried: the calendar's tiles are left out.
  const week = useWeek(today && todayDay ? `${todayDay}:${today.day.skippedSlots.length}` : null);
  const calendar = week === "failed" ? null : week;
  // The header (D-075): "Hi" and the first name, the date, and Tufi's suggested slot time as a button (the sidebar's badge).
  const slotTime = todayBadgeText(today?.day.proposedSlot ?? null, readAt);
  const action = slotTime ? (
    <LinkButton href={withQuery("/calendar", query)} variant="secondary" testId="header-slot">
      {capitalised(slotTime)}
    </LinkButton>
  ) : null;

  return (
    <Page
      title={today ? `Hi ${today.member.firstName}` : "Today"}
      subtitle={todayDay ? todayDateLabel(todayDay) : undefined}
      note={<ScreenNotes reconnecting={reconnecting} />}
      action={action}
    >
      {today && todayDay && readAt ? (
        <SlotView
          today={today}
          todayDay={todayDay}
          now={readAt}
          busy={busy}
          tapFailed={failed}
          calendar={calendar}
          query={query}
          where={where.open ? <ProvenanceView {...where.open} onClose={where.close} /> : null}
          actions={{
            onAccept: tap(api.acceptSlot),
            onSkip: tap(api.skipSlot),
            onInvite: tap(api.inviteCircle),
            onWhereSlot: () => (where.open ? where.close() : where.show("slot")),
            // The query goes along, so ?scorer=standin reaches the session screen (D-203).
            onStart: () => router.push(withQuery("/session", query)),
            onOpenSession: () => router.push(withQuery("/session", query)),
            onOpenScorecard: () => router.push(withQuery("/scorecard", query)),
          }}
        />
      ) : (
        <Text tone="muted">Loading</Text>
      )}
    </Page>
  );
}
