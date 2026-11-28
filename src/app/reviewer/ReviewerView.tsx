import type { ValidationRequest } from "@/contract";
import { Button, Card, Label, List, Notice, Row, Stack, Text, TextField } from "@/components";
import { timeLabel } from "../_lib/format";
import { TAP_FAILED_TEXT } from "../_lib/texts";
import { changeFromDraft, draftReps, emptyDraft, type Draft } from "./draft";

// The reviewer page as a function of the queue and the reviewer's unsent drafts (task 2.7).

const statusText = { pending: "Waiting for review", approved: "Approved", changed: "Changed" } as const;

export type ReviewerActions = {
  onApprove: (id: string) => void;
  onStep: (id: string, exerciseId: string, by: -1 | 1) => void;
  onToggleRemoved: (id: string, exerciseId: string) => void;
  onNote: (id: string, note: string) => void;
  onSendChange: (id: string) => void;
};

export function ReviewerView({
  queue,
  drafts,
  busy,
  tapFailed,
  actions,
}: {
  queue: ValidationRequest[];
  drafts: Record<string, Draft>;
  busy: boolean;
  tapFailed: boolean;
  actions: ReviewerActions;
}) {
  return (
    <Stack>
      {tapFailed ? <Notice testId="tap-failed">{TAP_FAILED_TEXT}</Notice> : null}
      {queue.length === 0 ? (
        <Text tone="muted" testId="queue-empty">
          Nothing to review. A routine appears here when a member sends it.
        </Text>
      ) : null}
      {queue.map((request) => {
        const draft = drafts[request.id] ?? emptyDraft;
        const pending = request.status === "pending";
        return (
          <Card
            key={request.id}
            title={`Routine sent at ${timeLabel(request.requestedAt)}`}
            label={
              <Label tone={request.status === "approved" ? "good" : request.status === "changed" ? "warn" : "neutral"} testId="request-status">
                {statusText[request.status]}
                {request.decidedAt ? `, ${timeLabel(request.decidedAt)}` : ""}
              </Label>
            }
            testId="request-card"
          >
            <List
              testId="request-exercises"
              items={request.exercises.map((e) => {
                const reps = draftReps(request, draft, e.exerciseId);
                return {
                  key: e.exerciseId,
                  text: e.name,
                  label: pending ? (
                    <Row>
                      <Text tone={reps === "removed" ? "warn" : "normal"} testId={`reps-${e.exerciseId}`}>
                        {reps === "removed" ? "removed" : `${e.sets} × ${reps} reps`}
                      </Text>
                      <Button variant="secondary" onClick={() => actions.onStep(request.id, e.exerciseId, -1)} disabled={busy || reps === "removed" || reps <= 1} testId={`fewer-${e.exerciseId}`}>
                        −
                      </Button>
                      <Button variant="secondary" onClick={() => actions.onStep(request.id, e.exerciseId, 1)} disabled={busy || reps === "removed" || reps >= e.reps} testId={`more-${e.exerciseId}`}>
                        +
                      </Button>
                      <Button variant="secondary" onClick={() => actions.onToggleRemoved(request.id, e.exerciseId)} disabled={busy} testId={`remove-${e.exerciseId}`}>
                        {reps === "removed" ? "Keep" : "Remove"}
                      </Button>
                    </Row>
                  ) : (
                    <Text tone="muted" size="small">
                      {e.sets} × {e.reps} reps
                    </Text>
                  ),
                };
              })}
            />
            {request.note ? <Text testId="request-note">Note: {request.note}</Text> : null}
            {pending ? (
              <>
                <TextField label="Note to the member, needed for a change" value={draft.note} onChange={(note) => actions.onNote(request.id, note)} testId="change-note" />
                <Row>
                  <Button onClick={() => actions.onApprove(request.id)} disabled={busy} testId="approve">
                    Approve
                  </Button>
                  <Button variant="secondary" onClick={() => actions.onSendChange(request.id)} disabled={busy || changeFromDraft(request, draft) === null} testId="send-change">
                    Send change
                  </Button>
                </Row>
                <Text tone="muted" size="small">
                  A change may only remove an exercise or lower its reps.
                </Text>
              </>
            ) : null}
          </Card>
        );
      })}
    </Stack>
  );
}
