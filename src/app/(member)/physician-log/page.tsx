"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Trace } from "@/contract";
import { Button, Label, Notice, Page, Row, Text } from "@/components";
import { api } from "../../_lib/api";
import { ScreenNotes } from "../../_lib/ScreenNotes";
import { useRead } from "../../_lib/useRead";
import { useTap } from "../../_lib/useTap";
import { useMemberToday } from "../MemberTodayProvider";
import { routineStatusText } from "../RoutineCard";
import { useScorecard } from "../scorecard/ScorecardProvider";
import { useCarriedQuery } from "../useCarriedQuery";
import { withQuery } from "../../_lib/memberQuery";
import { FlaggedRepsLog, type MemberFlagged, type OpenTrace } from "./FlaggedRepsLog";
import { LogTraceReplay } from "./LogTraceReplay";
import { logSubtitle, PDF_NOT_BUILT_TEXT, PhysicianLogView, type Recipient } from "./PhysicianLogView";

// The physician log (task 2.9, D-059, D-061, D-234). The log is read when opened, when the day's state
// changes, and after a send. The member's own flagged reps are read once when the page opens; a trace when its card opens.
export default function PhysicianLogScreen() {
  const router = useRouter();
  const query = useCarriedQuery();
  const { today, todayDay, version, reconnecting, refresh } = useMemberToday();
  const { data: log, reload: reloadLog } = useRead(api.physicianLog, today?.day.state ?? null, "the log for a physician");
  const { card, reload: reloadCard } = useScorecard();
  const { busy, send, failed } = useTap(refresh, version);
  const exerciseNames = Object.fromEntries((today?.routine.exercises ?? []).map((e) => [e.exerciseId, e.name]));
  const [recipient, setRecipient] = useState<Recipient>("alan");
  const [emailRefused, setEmailRefused] = useState(false);
  const [pdfAsked, setPdfAsked] = useState(false);

  // The flagged reps (D-061): once. A failed read is shown, not retried every second (D-234).
  const [flagged, setFlagged] = useState<MemberFlagged>("loading");
  const [openId, setOpenId] = useState<string | null>(null);
  const [traces, setTraces] = useState<Record<string, OpenTrace>>({});
  const asked = useRef(new Set<string>());

  const readTrace = useCallback((repId: string) => {
    if (asked.current.has(repId)) return;
    asked.current.add(repId);
    setTraces((t) => ({ ...t, [repId]: "loading" }));
    api.memberRepTrace(repId).then(
      (trace: Trace) => setTraces((t) => ({ ...t, [repId]: trace })),
      (e: unknown) => {
        console.error("[tufi] reading a trace failed", e);
        asked.current.delete(repId);
        setTraces((t) => ({ ...t, [repId]: "failed" }));
      },
    );
  }, []);

  useEffect(() => {
    let live = true;
    api.memberFlaggedReps().then(
      (reps) => {
        if (!live) return;
        setFlagged(reps);
        // The first rep is open when the page opens.
        if (reps[0]) {
          setOpenId(reps[0].repId);
          readTrace(reps[0].repId);
        }
      },
      (e: unknown) => {
        console.error("[tufi] reading the flagged reps failed", e);
        if (live) setFlagged("failed");
      },
    );
    return () => {
      live = false;
    };
  }, [readTrace]);

  const onToggle = (repId: string) => {
    if (openId === repId) return setOpenId(null);
    setOpenId(repId);
    readTrace(repId);
  };

  const onSend = async () => {
    // The recipient choice is a stub (D-059 (6), D-234): by email, nothing is sent.
    if (recipient === "email") return setEmailRefused(true);
    await send(api.sendPhysicianLog);
    reloadLog();
    reloadCard();
  };

  const ready = card?.physicianLogReady ?? false;
  const sentAt = card?.physicianLogSentAt ?? null;

  return (
    <Page
      title="Physician log"
      width="log"
      subtitle={log && card ? logSubtitle(log, ready, sentAt) : undefined}
      note={
        <Row>
          {today?.routine.status === "validated" ? (
            <Label tone="mint" size="normal" testId="log-validated">
              {routineStatusText(today.routine)}
            </Label>
          ) : null}
          <Button variant="secondary" onClick={() => setPdfAsked(true)} testId="log-pdf">
            Download as PDF
          </Button>
          <ScreenNotes reconnecting={reconnecting} />
        </Row>
      }
    >
      {pdfAsked ? <Notice testId="pdf-not-built">{PDF_NOT_BUILT_TEXT}</Notice> : null}
      {log && card && todayDay && today ? (
        <PhysicianLogView
          log={log}
          exerciseNames={exerciseNames}
          todayDay={todayDay}
          routineStatus={routineStatusText(today.routine)}
          routineValidated={today.routine.status === "validated"}
          ready={ready}
          sentAt={sentAt}
          busy={busy}
          tapFailed={failed}
          recipient={recipient}
          emailRefused={emailRefused}
          onRecipient={(r) => {
            setRecipient(r);
            setEmailRefused(false);
          }}
          onSend={() => void onSend()}
          onBack={() => router.push(withQuery("/scorecard", query))}
          flagged={
            <FlaggedRepsLog
              reps={flagged}
              traceOptIn={today.routine.traceOptIn}
              names={exerciseNames}
              openId={openId}
              trace={openId ? (traces[openId] ?? null) : null}
              onToggle={onToggle}
              replay={(trace, rep) => <LogTraceReplay key={rep.repId} trace={trace} rep={rep} />}
              query={query}
            />
          }
        />
      ) : (
        <Text tone="muted">Loading</Text>
      )}
    </Page>
  );
}
