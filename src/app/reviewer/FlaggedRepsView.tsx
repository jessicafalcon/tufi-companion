import type { FlaggedRep, Trace } from "@/contract";
import type { ReactNode } from "react";
import {
  Button,
  Card,
  List,
  Row,
  SampleDataLabel,
  Stack,
  Text,
} from "@/components";
import { isStandinTrace } from "../(member)/session/standinTrace";

// The flagged reps that have a skeleton trace, and the replay of the chosen one (task 3.8).
// It shows what GET /reviewer/flagged-reps returned and nothing else. The checkpoint is shown by
// its id; the exercise by its name when the queue above names it, otherwise by its id.

/** The trace of the chosen rep: not asked for, on its way, not to be had, or here. */
export type ChosenTrace = {
  repId: string;
  trace: Trace | "loading" | "failed";
} | null;

export const NO_FLAGGED_REPS_TEXT = "No flagged rep has a trace.";
export const TRACE_FAILED_TEXT = "This trace could not be loaded.";

export function FlaggedRepsView({
  reps,
  names,
  chosen,
  onChoose,
  replay,
}: {
  reps: FlaggedRep[];
  names: Record<string, string>;
  chosen: ChosenTrace;
  onChoose: (repId: string) => void;
  /** Draws a trace for its rep. The page passes the player; a test can pass a still frame. */
  replay: (trace: Trace, rep: FlaggedRep) => ReactNode;
}) {
  // A rep that left the list (the member switched the setting off) is not shown any more.
  const shownRep = chosen ? reps.find((r) => r.repId === chosen.repId) : undefined;
  const shown = chosen && shownRep ? chosen : null;
  return (
    <Card title="Flagged reps" testId="flagged-reps">
      {reps.length === 0 ? (
        <Text tone="muted" testId="flagged-empty">
          {NO_FLAGGED_REPS_TEXT}
        </Text>
      ) : (
        <List
          testId="flagged-list"
          items={reps.map((rep) => ({
            key: rep.repId,
            text: (
              <Text strong={shown?.repId === rep.repId} testId="flagged-rep">
                {names[rep.exerciseId] ?? rep.exerciseId}, {rep.checkpointId},{" "}
                {rep.offBy.toFixed(2)} past the threshold
              </Text>
            ),
            label: (
              <Button
                variant="secondary"
                onClick={() => onChoose(rep.repId)}
                testId={`show-trace-${rep.repId}`}
              >
                Show
              </Button>
            ),
          }))}
        />
      )}
      {shown ? (
        <Stack>
          {shown.trace === "loading" ? <Text tone="muted">Loading</Text> : null}
          {shown.trace === "failed" ? (
            <Text testId="trace-failed">{TRACE_FAILED_TEXT}</Text>
          ) : null}
          {typeof shown.trace === "object" ? (
            <>
              {isStandinTrace(shown.trace) ? (
                <Row>
                  <SampleDataLabel />
                  <Text tone="muted" size="small" testId="trace-standin">
                    Drawn by the stand-in buttons, not recorded from a camera.
                  </Text>
                </Row>
              ) : null}
              {shownRep ? replay(shown.trace, shownRep) : null}
              <Text tone="muted" size="small">
                Joint positions only, never an image.
              </Text>
            </>
          ) : null}
        </Stack>
      ) : null}
    </Card>
  );
}
