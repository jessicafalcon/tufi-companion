import type { ReactNode } from "react";
import type { FlaggedRep, Trace } from "@/contract";
import { Button, DisclosureCard, HeadedPart, Text, TextLink } from "@/components";
import { withQuery } from "../../_lib/memberQuery";
import { NO_FLAGGED_REPS_TEXT, TRACE_FAILED_TEXT } from "../../reviewer/FlaggedRepsView";

// The member's own flagged reps on the physician log (D-061, D-234): what GET /member/flagged-reps
// returned, one card each, the open one with its replay. It decides nothing.

export const FLAGGED_FAILED_TEXT = "The flagged reps could not be loaded.";
export const TRACES_OFF_TEXT = "Skeleton traces are off. Turn them on in";

/** The member's list: being read, not to be had, or here. */
export type MemberFlagged = FlaggedRep[] | "loading" | "failed";
/** The open rep's trace. */
export type OpenTrace = Trace | "loading" | "failed";

export function FlaggedRepsLog({
  reps,
  traceOptIn,
  names,
  openId,
  trace,
  onToggle,
  replay,
  query = "",
}: {
  reps: MemberFlagged;
  traceOptIn: boolean;
  names: Record<string, string>;
  /** The open rep, or null. */
  openId: string | null;
  trace: OpenTrace | null;
  onToggle: (repId: string) => void;
  /** Draws a trace for its rep. The page passes the player; a test can pass anything. */
  replay: (trace: Trace, rep: FlaggedRep) => ReactNode;
  /** The page's query, carried on to the routine page (D-203). */
  query?: string;
}) {
  let body: ReactNode;
  if (!traceOptIn) {
    body = (
      <Text tone="muted" testId="flagged-off">
        {TRACES_OFF_TEXT} <TextLink href={withQuery("/routine", query)}>your routine</TextLink>.
      </Text>
    );
  } else if (reps === "loading") {
    body = <Text tone="muted">Loading</Text>;
  } else if (reps === "failed") {
    body = (
      <Text tone="muted" testId="flagged-failed">
        {FLAGGED_FAILED_TEXT}
      </Text>
    );
  } else if (reps.length === 0) {
    body = (
      <Text tone="muted" testId="flagged-empty">
        {NO_FLAGGED_REPS_TEXT}
      </Text>
    );
  } else {
    body = reps.map((rep) => {
      const open = rep.repId === openId;
      return (
        <DisclosureCard
          key={rep.repId}
          testId={`flagged-rep-${rep.repId}`}
          title={names[rep.exerciseId] ?? rep.exerciseId}
          detail={`${rep.checkpointId} · ${rep.offBy.toFixed(2)} past the threshold`}
          open={open}
          action={
            <Button variant="secondary" expanded={open} onClick={() => onToggle(rep.repId)} testId={`flagged-toggle-${rep.repId}`}>
              {open ? "Hide" : "Show"}
            </Button>
          }
        >
          {trace === "loading" || trace === null ? <Text tone="muted">Loading</Text> : null}
          {trace === "failed" ? <Text testId="trace-failed">{TRACE_FAILED_TEXT}</Text> : null}
          {typeof trace === "object" && trace !== null ? replay(trace, rep) : null}
        </DisclosureCard>
      );
    });
  }
  return (
    <HeadedPart heading="Flagged reps" aside="Joint positions only, never an image." testId="log-flagged">
      {body}
    </HeadedPart>
  );
}
