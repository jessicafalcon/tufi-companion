"use client";

import { useRouter } from "next/navigation";
import { Page, Text } from "@/components";
import { api } from "../../_lib/api";
import { timeLabel } from "../../_lib/format";
import { ScreenNotes } from "../../_lib/ScreenNotes";
import { useTap } from "../../_lib/useTap";
import { circleShown } from "../circleShown";
import { useMemberToday } from "../MemberTodayProvider";
import { ProvenanceView } from "../provenance/ProvenanceView";
import { useProvenance } from "../provenance/useProvenance";
import { ScorecardView } from "./ScorecardView";
import { useScorecard } from "./ScorecardProvider";
import { useCarriedQuery } from "../useCarriedQuery";
import { withQuery } from "../../_lib/memberQuery";

// The scorecard (tasks 2.5, 2.8, 2.9). A session that finishes appears here without a reload.
export default function ScorecardScreen() {
  const router = useRouter();
  const query = useCarriedQuery();
  const { today, todayDay, readAt, version, reconnecting, refresh } = useMemberToday();
  const { card, reload } = useScorecard();
  const where = useProvenance();
  const { busy, send, failed } = useTap(refresh, version);
  const exerciseNames = Object.fromEntries((today?.routine.exercises ?? []).map((e) => [e.exerciseId, e.name]));

  // The slot's time only while its start is later than the screen's clock (D-217, D-235).
  const slot = today?.day.proposedSlot ?? null;
  const slotStart = slot && readAt && Date.parse(slot.start) > Date.parse(readAt) ? timeLabel(slot.start) : null;

  const onSendLog = async () => {
    await send(api.sendPhysicianLog);
    reload();
  };

  return (
    <Page title="Scorecard" subtitle={card ? `Berry balance ${card.berryBalance}` : undefined} note={<ScreenNotes reconnecting={reconnecting} />}>
      {card && todayDay ? (
        <ScorecardView
          card={card}
          exerciseNames={exerciseNames}
          todayDay={todayDay}
          slotStart={slotStart}
          busy={busy}
          tapFailed={failed}
          circleShown={circleShown(today)}
          onBack={() => router.push(withQuery("/", query))}
          onOpenLog={() => router.push(withQuery("/physician-log", query))}
          onSendLog={() => void onSendLog()}
          onWhere={where.show}
          where={where.open ? { subject: where.open.subject, card: <ProvenanceView {...where.open} onClose={where.close} /> } : null}
        />
      ) : (
        <Text tone="muted">Loading</Text>
      )}
    </Page>
  );
}
