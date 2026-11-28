import type { ReactNode } from "react";
import type { PhysicianLog } from "@/contract";
import { Button, DataTable, DayEntry, Headline, Label, LabelledBox, Notice, PlainRows, RadioChoice, Row, SampleDataLabel, Text, TintedPanel } from "@/components";
import { capitalised, dayLabel, timeLabel } from "../../_lib/format";
import { TAP_FAILED_TEXT } from "../../_lib/texts";

// The physician log (task 2.9, restyled in D-059, D-234): one page, built from GET /member/physician-log.
// It states what was measured. It has no sentence about a cause, and no model writes any of it (D-208).

/** The page's serif line (D-059); it took the place of the earlier intro (D-234). */
export const PHYSICIAN_LOG_INTRO = "What was measured, day by day. It says nothing about a cause.";
export const NOT_SENT_TEXT = "Not sent. Nothing is shared until you tap send.";
export const sentText = (at: string) => `Sent at ${timeLabel(at)} to a simulated recipient. Nothing left the app.`;
/** The two stubs of D-059 (6) on this page (D-234). */
export const PDF_NOT_BUILT_TEXT = "Download as PDF is not built yet.";
export const EMAIL_NOT_BUILT_TEXT = "Sending by email is not built yet. Nothing was sent.";

export type Recipient = "alan" | "email";
const RECIPIENTS = [
  { key: "alan", text: "Alan's medical team" },
  { key: "email", text: "My own physician or physio, by email" },
] satisfies { key: Recipient; text: string }[];

/** The send control of the scorecard's card (task 2.9). This page has its own send box since D-234. */
export function PhysicianLogSend({ ready, sentAt, busy, onSend }: { ready: boolean; sentAt: string | null; busy: boolean; onSend: () => void }) {
  if (sentAt) return <Text testId="physician-log-sent">{sentText(sentAt)}</Text>;
  return (
    <>
      {ready ? (
        <Row>
          <Button variant="secondary" onClick={onSend} disabled={busy} testId="physician-log-send">
            Send to a physician
          </Button>
        </Row>
      ) : null}
      <Text tone="muted" size="small" testId="physician-log-not-sent">
        {NOT_SENT_TEXT}
      </Text>
    </>
  );
}

const dayMonth = (day: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(`${day}T12:00:00Z`));

/** "24 to 27 November · ready, not sent", from the log's days and the scorecard's send time (D-234). */
export function logSubtitle(log: PhysicianLog, ready: boolean, sentAt: string | null): string {
  const first = log.days[0]?.day;
  const last = log.days.at(-1)?.day;
  const state = sentAt ? `sent ${timeLabel(sentAt)}` : ready ? "ready, not sent" : "not sent";
  if (!first || !last) return state;
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const span = first === last ? dayMonth(first) : `${sameMonth ? String(Number(first.slice(8))) : dayMonth(first)} to ${dayMonth(last)}`;
  return `${span} · ${state}`;
}

/** What was outside the form, in the log's words (task 2.9), or a dash. */
const outsideTheForm = (faults: PhysicianLog["days"][number]["exercises"][number]["faults"]) =>
  faults.length === 0 ? "—" : faults.map((f) => `${f.checkpointId}: ${f.count} ${f.count === 1 ? "rep" : "reps"}, ${f.meanOffBy.toFixed(2)} past the threshold on average`).join("; ");

export function PhysicianLogView({
  log,
  exerciseNames,
  todayDay,
  routineStatus,
  routineValidated,
  ready,
  sentAt,
  busy,
  tapFailed,
  recipient,
  emailRefused,
  flagged,
  onRecipient,
  onSend,
  onBack,
}: {
  log: PhysicianLog;
  exerciseNames: Record<string, string>;
  todayDay: string;
  /** The routine's status in the words of the member's day (`routineStatusText`). */
  routineStatus: string;
  routineValidated: boolean;
  ready: boolean;
  sentAt: string | null;
  busy: boolean;
  tapFailed: boolean;
  recipient: Recipient;
  /** Send was tapped with "by email" chosen: the stub's notice. */
  emailRefused: boolean;
  /** The flagged reps' part. */
  flagged: ReactNode;
  onRecipient: (recipient: Recipient) => void;
  onSend: () => void;
  onBack: () => void;
}) {
  const name = (id: string) => exerciseNames[id] ?? id;
  return (
    <>
      <Headline size="medium" testId="physician-log-intro">
        {PHYSICIAN_LOG_INTRO}
      </Headline>
      {tapFailed ? <Notice testId="tap-failed">{TAP_FAILED_TEXT}</Notice> : null}

      <LabelledBox
        label="Routine"
        testId="log-routine"
        aside={
          <Label tone={routineValidated ? "mint" : "neutral"} testId="log-routine-status">
            {routineStatus}
          </Label>
        }
      >
        <PlainRows items={log.routine.exercises.map((e) => ({ key: e.exerciseId, text: name(e.exerciseId), end: `${e.sets} × ${e.reps} reps` }))} />
      </LabelledBox>

      {[...log.days].reverse().map((day) => (
        <DayEntry
          key={day.day}
          heading={capitalised(dayLabel(day.day, todayDay))}
          tag={day.isSample ? <SampleDataLabel /> : <Label>{day.done ? "measured" : "no session"}</Label>}
          testId={`log-day-${day.day}`}
        >
          {day.done ? (
            <DataTable
              scroll
              testId={`log-day-${day.day}-table`}
              columns={["Exercise", "Detected", "Met the form", "Target", "Outside the form"]}
              rows={day.exercises.map((e) => ({
                key: e.exerciseId,
                cells: [
                  name(e.exerciseId),
                  e.detected,
                  e.metForm,
                  e.target,
                  <Text key="outside" tone="warn">
                    {outsideTheForm(e.faults)}
                  </Text>,
                ],
              }))}
            />
          ) : (
            <Text tone="muted">No session.</Text>
          )}
        </DayEntry>
      ))}

      {flagged}

      <TintedPanel title="Send to a physician" testId="log-sending">
        {sentAt ? (
          <Text testId="physician-log-sent">{sentText(sentAt)}</Text>
        ) : (
          <>
            <RadioChoice legend="Who should receive it" name="recipient" options={RECIPIENTS} selected={recipient} onSelect={onRecipient} testId="log-recipient" />
            <Text size="caption" tone="soft">
              Includes the routine, the counts above and the skeleton traces of flagged reps (joint positions only, never an image).
            </Text>
            {emailRefused ? <Notice testId="email-not-built">{EMAIL_NOT_BUILT_TEXT}</Notice> : null}
            <Row>
              {ready ? (
                <Button onClick={onSend} disabled={busy} testId="physician-log-send">
                  Send the log
                </Button>
              ) : null}
              <Text tone="muted" size="small" testId="physician-log-not-sent">
                {NOT_SENT_TEXT}
              </Text>
            </Row>
          </>
        )}
      </TintedPanel>

      <Row>
        <Button variant="secondary" onClick={onBack} testId="log-back">
          Back to the scorecard
        </Button>
      </Row>
    </>
  );
}
