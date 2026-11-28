"use client";

import { useState } from "react";
import type { Trace, ValidationRequest } from "@/contract";
import { Label, Screen, Stack, Text } from "@/components";
import { api } from "../_lib/api";
import { ScreenNotes } from "../_lib/ScreenNotes";
import { usePolling } from "../_lib/usePolling";
import { useTap } from "../_lib/useTap";
import { changeFromDraft, emptyDraft, stepReps, toggleRemoved, type Draft } from "./draft";
import { FlaggedRepsView, type ChosenTrace } from "./FlaggedRepsView";
import { ReviewerView } from "./ReviewerView";
import { TraceReplay } from "./trace/TraceReplay";

// The reviewer page (task 2.7). It stands in for Alan's medical team. GET /reviewer/queue is polled once a second.
export default function ReviewerScreen() {
  const { data: queue, version, reconnecting, refresh } = usePolling(api.reviewerQueue, "the reviewer's queue");
  const { busy, tap, failed } = useTap(refresh, version);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  // The flagged reps that have a trace (task 3.8), read once a second beside the queue. A read that
  // fails here leaves the queue as it is: the list stays as it was, or absent.
  const flagged = usePolling(api.flaggedReps, "the flagged reps");
  const [chosen, setChosen] = useState<ChosenTrace>(null);
  const choose = (repId: string) => {
    setChosen({ repId, trace: "loading" });
    const settle = (trace: Trace | "failed") => setChosen((now) => (now?.repId === repId && now.trace === "loading" ? { repId, trace } : now));
    api.repTrace(repId).then(settle, (e: unknown) => {
      console.error("[tufi] reading a rep's trace failed", e);
      settle("failed");
    });
  };
  // An exercise's name, when a request in the queue gives it.
  const names: Record<string, string> = Object.fromEntries((queue ?? []).flatMap((r) => r.exercises.map((e) => [e.exerciseId, e.name])));

  const request = (id: string): ValidationRequest | undefined => queue?.find((r) => r.id === id);
  const edit = (id: string, change: (r: ValidationRequest, d: Draft) => Draft) => {
    const r = request(id);
    if (r) setDrafts((all) => ({ ...all, [id]: change(r, all[id] ?? emptyDraft) }));
  };

  return (
    <Screen
      title="Reviewer"
      note={
        <>
          <Label>stands in for Alan&apos;s medical team</Label>
          <ScreenNotes reconnecting={reconnecting} />
        </>
      }
    >
      <Stack>
        {queue ? (
          <ReviewerView
            queue={queue}
            drafts={drafts}
            busy={busy}
            tapFailed={failed}
            actions={{
              onApprove: (id) => tap(() => api.reviewerApprove(id))(),
              onStep: (id, exerciseId, by) => edit(id, (r, d) => stepReps(r, d, exerciseId, by)),
              onToggleRemoved: (id, exerciseId) => edit(id, (r, d) => toggleRemoved(r, d, exerciseId)),
              onNote: (id, note) => edit(id, (_, d) => ({ ...d, note })),
              onSendChange: (id) => {
                const r = request(id);
                const change = r && changeFromDraft(r, drafts[id] ?? emptyDraft);
                if (change) tap(() => api.reviewerChange(id, change))();
              },
            }}
          />
        ) : (
          <Text tone="muted">Loading</Text>
        )}
        {flagged.data ? <FlaggedRepsView reps={flagged.data} names={names} chosen={chosen} onChoose={choose} replay={(trace, rep) => <TraceReplay key={rep.repId} trace={trace} flagged={rep} />} /> : null}
      </Stack>
    </Screen>
  );
}
