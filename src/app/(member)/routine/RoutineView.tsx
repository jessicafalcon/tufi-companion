import type { MemberToday } from "@/contract";
import {
  BorderedPanel,
  Button,
  DashedButton,
  DragHandle,
  ExerciseCard,
  ExerciseCards,
  FilePick,
  Headline,
  Label,
  NumberField,
  Notice,
  RowList,
  Row,
  SelectField,
  Text,
  UploadPanel,
} from "@/components";
import { TAP_FAILED_TEXT } from "../../_lib/texts";
import { ROUTINE_REVIEW_TEXT, routineStatusText } from "../RoutineCard";
import {
  checkWords,
  equipmentWords,
  exerciseLine,
  routineLine,
  type Change,
  type ExerciseFiles,
  type LocalExercise,
} from "./routineEdits";

// The routine (task 2.7, task 3.8, restyled in D-059, D-237). What is real: the routine from
// /member/today, the send while it is drafted, the trace setting. What is local: every edit, kept by the
// page, never sent (D-059 (6)). It decides nothing about the routine itself.

export const NOT_SENT_TEXT = "Not sent. Nothing is shared until you tap send.";
export const ADD_NOT_BUILT_TEXT = "Adding an exercise is not built yet.";
export const UPLOAD_NOT_BUILT_TEXT =
  "Reading a physio sheet is not built yet. The file was not uploaded.";
export const SEND_CHANGES_NOT_BUILT_TEXT =
  "Sending changes is not built yet. Nothing was sent.";

type Routine = MemberToday["routine"];
export type Draft = { sets: number; reps: number; formCheck: string | null };
export type Notices = { add: boolean; upload: boolean; sendChanges: boolean };

/** "Validated by Alan's medical team, 00:04 · 1 change not sent", in the header (D-237). */
export function RoutineStatusPill({
  routine,
  changes,
}: {
  routine: Routine;
  changes: number;
}) {
  const tone =
    changes > 0 || routine.status === "changed"
      ? "amber"
      : routine.status === "validated"
        ? "mint"
        : "neutral";
  const suffix =
    changes > 0
      ? ` · ${changes} ${changes === 1 ? "change" : "changes"} not sent`
      : "";
  return (
    <Label tone={tone} size="normal" testId="routine-status">
      {`${routineStatusText(routine)}${suffix}`}
    </Label>
  );
}

export function RoutineView({
  routine,
  history,
  files,
  local,
  changes,
  editing,
  notices,
  busy,
  tapFailed,
  on,
}: {
  routine: Routine;
  history: MemberToday["history"];
  files: ExerciseFiles;
  local: LocalExercise[];
  changes: Change[];
  /** The card open for editing, by its place in `local`, with the fields as typed. */
  editing: { index: number; draft: Draft } | null;
  notices: Notices;
  busy: boolean;
  tapFailed: boolean;
  on: {
    edit: (index: number) => void;
    draft: (patch: Partial<Draft>) => void;
    save: () => void;
    cancel: () => void;
    remove: () => void;
    move: (from: number, to: number) => void;
    dragStart: (index: number) => void;
    dragEnd: () => void;
    dropOn: (index: number) => void;
    add: () => void;
    pick: () => void;
    send: () => void;
    sendChanges: () => void;
    traceOptIn: (enabled: boolean) => void;
  };
}) {
  const edited = changes.length > 0;
  const statusLine =
    routine.status === "drafted" ? (
      <Text testId="routine-review-text">{ROUTINE_REVIEW_TEXT}</Text>
    ) : (
      <>
        <Text>{routineStatusText(routine)}</Text>
        {routine.status === "changed" && routine.note ? (
          <Text testId="routine-note">
            Note from Alan&apos;s medical team: {routine.note}
          </Text>
        ) : null}
      </>
    );

  return (
    <>
      <Headline size="medium" testId="routine-line">
        {routineLine(history)}
      </Headline>
      {tapFailed ? (
        <Notice testId="tap-failed">{TAP_FAILED_TEXT}</Notice>
      ) : null}

      <ExerciseCards testId="routine-exercises">
        {local.map((e, i) => {
          const open = editing?.index === i ? editing.draft : null;
          const checks = files[e.exerciseId]?.checkpoints ?? [];
          return (
            <ExerciseCard
              key={e.exerciseId}
              testId={`routine-exercise-${e.exerciseId}`}
              handle={
                <DragHandle
                  label={`Reorder ${e.name}`}
                  onMove={(by) => on.move(i, i + by)}
                  testId={`routine-reorder-${e.exerciseId}`}
                />
              }
              title={e.name}
              line={
                open
                  ? `${equipmentWords(files, e.exerciseId) ?? e.name} · editing`
                  : exerciseLine(files, e.exerciseId, e.formCheck)
              }
              amount={open ? undefined : `${e.sets} × ${e.reps} reps`}
              action={
                open ? undefined : (
                  <Button
                    variant="secondary"
                    onClick={() => on.edit(i)}
                    testId={`routine-edit-${e.exerciseId}`}
                  >
                    Edit
                  </Button>
                )
              }
              editing={open !== null}
              onDragStart={() => on.dragStart(i)}
              onDragEnd={on.dragEnd}
              onDropHere={() => on.dropOn(i)}
            >
              {open ? (
                <>
                  <Row>
                    <NumberField
                      label="Sets"
                      value={open.sets}
                      onChange={(sets) => on.draft({ sets })}
                      testId="routine-edit-sets"
                    />
                    <NumberField
                      label="Reps per set"
                      value={open.reps}
                      onChange={(reps) => on.draft({ reps })}
                      testId="routine-edit-reps"
                    />
                    {checks.length > 0 ? (
                      <SelectField
                        label="Form check"
                        value={open.formCheck ?? checks[0]}
                        options={checks.map((c) => ({
                          key: c,
                          text: checkWords(c),
                        }))}
                        onChange={(formCheck) => on.draft({ formCheck })}
                        testId="routine-edit-check"
                      />
                    ) : null}
                  </Row>
                  <Row
                    end={
                      <Button
                        variant="danger"
                        onClick={on.remove}
                        testId="routine-edit-remove"
                      >
                        Remove
                      </Button>
                    }
                  >
                    <Button onClick={on.save} testId="routine-edit-save">
                      Save
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={on.cancel}
                      testId="routine-edit-cancel"
                    >
                      Cancel
                    </Button>
                  </Row>
                </>
              ) : null}
            </ExerciseCard>
          );
        })}
      </ExerciseCards>
      <DashedButton onClick={on.add} testId="routine-add">
        + Add an exercise
      </DashedButton>
      {notices.add ? (
        <Notice testId="routine-add-not-built">{ADD_NOT_BUILT_TEXT}</Notice>
      ) : null}

      <UploadPanel
        testId="routine-upload"
        title="Upload a physio sheet"
        line="A PDF or a photo of the paper sheet. Tufi lists the exercises it reads so you can check them before your routine changes."
        action={
          <FilePick
            accept="application/pdf,image/*"
            onPick={on.pick}
            testId="routine-upload-file"
          >
            Choose a file
          </FilePick>
        }
      >
        {notices.upload ? (
          <Notice testId="routine-upload-not-built">
            {UPLOAD_NOT_BUILT_TEXT}
          </Notice>
        ) : null}
      </UploadPanel>

      {/* D-075: the status sits at the top right; this box only while something can be sent, or the reviewer left a note. */}
      {edited ||
      routine.status === "drafted" ||
      (routine.status === "changed" && routine.note) ? (
        <BorderedPanel label="Validation" testId="routine-card">
          {edited ? (
            <RowList
              testId="routine-changes"
              items={changes.map((c) => ({
                key: c.key,
                text: c.name,
                end: c.text || undefined,
              }))}
            />
          ) : (
            statusLine
          )}
          {notices.sendChanges && edited ? (
            <Notice testId="routine-send-not-built">
              {SEND_CHANGES_NOT_BUILT_TEXT}
            </Notice>
          ) : null}
          {/* A send and its line only while something can be sent: drafted, or local changes (D-237). */}
          {edited || routine.status === "drafted" ? (
            <Row>
              {edited ? (
                <Button onClick={on.sendChanges} testId="routine-send-changes">
                  Send to Alan&apos;s medical team
                </Button>
              ) : (
                <Button onClick={on.send} disabled={busy} testId="routine-send">
                  Send to Alan&apos;s medical team
                </Button>
              )}
              <Text tone="muted" size="small" testId="routine-not-sent">
                {NOT_SENT_TEXT}
              </Text>
            </Row>
          ) : null}
        </BorderedPanel>
      ) : null}
    </>
  );
}
