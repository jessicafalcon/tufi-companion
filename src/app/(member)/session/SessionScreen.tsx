"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Page, Row } from "@/components";
import { timeLabel } from "../../_lib/format";
import { api } from "../../_lib/api";
import { ScreenNotes } from "../../_lib/ScreenNotes";
import { cheerLine } from "../circleShown";
import { useMemberToday } from "../MemberTodayProvider";
import { useCarriedQuery } from "../useCarriedQuery";
import { withQuery } from "../../_lib/memberQuery";
import { availableScorers, createSessionScorer, traceOptInFrom, type ScorerKind } from "./scorers";
import { runningOrNewSession, SessionRunner } from "./sessionRunner";
import { SessionProgress, SessionSubtitle, SessionView } from "./SessionView";

const CHEER_SHOWN_MS = 5000;

export function SessionScreen({ requested, voice, via }: { requested: ScorerKind; voice?: string | string[]; via?: "tufi" }) {
  const router = useRouter();
  const query = useCarriedQuery();
  const { today, readAt, reconnecting, refresh } = useMemberToday();
  // One runner for the life of the screen. It carries on a session that is already running, with
  // the scorer that session was started with, and otherwise starts one with the scorer asked for (D-048).
  const [{ scorers, runner }] = useState(() => {
    // The member's trace setting is read from their day when an exercise starts (task 3.8).
    const s = createSessionScorer(requested, undefined, { query: voice }, traceOptInFrom(api));
    return { scorers: s, runner: new SessionRunner(runningOrNewSession(api, requested, s.use, via), api, s.scorer, undefined, s.frameRate) };
  });
  const scorerModule = useSyncExternalStore(scorers.subscribe, scorers.module, scorers.module);
  const state = useSyncExternalStore(runner.subscribe, runner.getState, runner.getState);

  useEffect(() => {
    void runner.mount();
    return () => runner.unmount();
  }, [runner]);

  // When the session is finished, the scorecard follows.
  const finished = state.phase === "finished";
  useEffect(() => {
    if (finished) router.replace(withQuery("/scorecard", query));
  }, [finished, router, query]);

  // A cheer shows when it arrives and leaves after a few seconds.
  const cheerAt = today?.session?.lastCheer?.at ?? null;
  const [hiddenCheerAt, setHiddenCheerAt] = useState<string | null>(null);
  useEffect(() => {
    if (!cheerAt) return;
    const timer = setTimeout(() => setHiddenCheerAt(cheerAt), CHEER_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [cheerAt]);
  // None when the circle is hidden (D-224).
  const cheer = cheerLine(today, hiddenCheerAt);

  // The slot's time in the subtitle only while its start is later than the screen's clock (D-217, D-233).
  const slot = today?.day.proposedSlot ?? null;
  const slotStart = slot && readAt && Date.parse(slot.start) > Date.parse(readAt) ? timeLabel(slot.start) : null;

  const scorerNote = availableScorers[requested] ? null : "The camera scorer is not built yet (phase 3). This session uses the button stand-in.";
  const Panel = scorerModule.Panel;

  return (
    <Page
      title="Session"
      width="wide"
      subtitle={<SessionSubtitle state={state} slotStart={slotStart} />}
      note={
        <Row>
          <SessionProgress state={state} />
          <ScreenNotes reconnecting={reconnecting} />
        </Row>
      }
    >
      <SessionView
        state={state}
        cheer={cheer}
        scorerNote={scorerNote}
        panel={<Panel />}
        onFinishSet={() => void runner.finishSet()}
        onEndSession={() => void runner.endEarly()}
        onRetry={() => void runner.retry()}
        onBack={() => router.push(withQuery("/", query))}
        traceOptIn={today ? today.routine.traceOptIn : null}
        onTraceOptIn={(enabled) => void api.setTraceOptIn(enabled).then(refresh, (e: unknown) => console.error("[tufi] the trace setting was not saved", e))}
      />
    </Page>
  );
}
