import type { ReactNode } from "react";
import type { ScorerStatus } from "@/contract";
import { Button, CameraStage, CounterCard, CueBand, Headline, Notice, ProgressPills, RepList, Row, Span, SplitColumns, Stack, StagePill, Text, Toggle, type RepRow } from "@/components";
import { SESSION_ALREADY_RUNNING_TEXT, SESSION_RETRY_TEXT, SESSION_STALLED_TEXT } from "../../_lib/texts";
import type { SessionState } from "./sessionRunner";
import { ReferenceAnimation } from "./ReferenceAnimation";
import { referenceMotion, type ReferenceMotion } from "./referenceSource";

// The session screen as a function of the runner's state (task 2.4, restyled in D-059, D-233): the
// exercise and the camera area with one cue on the left; on the right, the exercise done cleanly,
// looping (D-071, D-072), then the exercise tracker, the set's buttons and the set's reps (D-076);
// a cheer when one arrives. It decides nothing.

const statusText: Record<ScorerStatus, string> = {
  loading: "Loading",
  waiting_for_start_position: "Waiting for the starting position",
  counting: "Counting",
  not_visible: "Not visible",
  camera_refused: "Camera refused",
  failed: "Camera scoring stopped",
};

/** The statuses in which the camera sees the member: "In frame" (D-233). */
const IN_FRAME: ScorerStatus[] = ["counting", "waiting_for_start_position"];

/** "Exercise 1 of 3": once on the page, in the header's subtitle (the demo test finds it by text). */
export function SessionSubtitle({ state, slotStart }: { state: SessionState; slotStart: string | null }) {
  const position = state.exercises.length > 0 && state.exerciseIndex < state.exercises.length ? `Exercise ${state.exerciseIndex + 1} of ${state.exercises.length}` : null;
  if (!position) return slotStart ? <>{`${slotStart} slot`}</> : null;
  return (
    <>
      {slotStart ? `${slotStart} slot · ` : null}
      <Span testId="exercise-position">{position}</Span>
    </>
  );
}

/** The session's exercises as pills, the current one green. */
export function SessionProgress({ state }: { state: SessionState }) {
  if (state.exercises.length === 0) return null;
  return <ProgressPills label="Exercises" testId="exercise-progress" items={state.exercises.map((e, i) => ({ key: e.id, text: e.name, current: i === state.exerciseIndex }))} />;
}

/** The reps of the set, then the good reps still to do (D-218, D-233). */
function repRows(state: SessionState, target: number): RepRow[] {
  const done: RepRow[] = state.repsOfSet.map((rep, i) =>
    rep.metForm
      ? { key: `rep-${i}`, text: `Rep ${i + 1}`, kind: "met", note: "met the form" }
      : { key: `rep-${i}`, text: `Rep ${i + 1}`, kind: "flagged", note: rep.fault ? `${rep.fault.checkpointId} · ${rep.fault.offBy.toFixed(2)} over` : "did not meet the form" },
  );
  const todo = Math.max(0, target - state.metFormInSet);
  return [...done, ...Array.from({ length: todo }, (_, k): RepRow => ({ key: `todo-${k}`, text: `Rep ${done.length + k + 1}`, kind: "todo" }))];
}

/** The cue's second line, only from a rep of the set whose fault is at the cue's checkpoint (D-233). */
function cueDetail(state: SessionState): string | null {
  const checkpointId = state.cue?.checkpointId;
  if (!checkpointId) return null;
  for (let i = state.repsOfSet.length - 1; i >= 0; i--) {
    const fault = state.repsOfSet[i].fault;
    if (!state.repsOfSet[i].metForm && fault?.checkpointId === checkpointId) return `Rep ${i + 1}: ${fault.checkpointId}, ${fault.offBy.toFixed(2)} past the threshold`;
  }
  return null;
}

export function SessionView({
  state,
  cheer,
  scorerNote,
  panel,
  onFinishSet,
  onEndSession,
  onRetry,
  onBack,
  traceOptIn = null,
  onTraceOptIn,
  motionFor = referenceMotion,
}: {
  state: SessionState;
  cheer: string | null;
  scorerNote: string | null;
  panel: ReactNode;
  onFinishSet: () => void;
  onEndSession: () => void;
  onRetry: () => void;
  onBack: () => void;
  /** The member's trace setting, offered while the browser asks for the camera (D-075); none: not offered. */
  traceOptIn?: boolean | null;
  onTraceOptIn?: (enabled: boolean) => void;
  /** Each exercise's reference motion: the scorer's (D-071); a test gives its own. */
  motionFor?: (exerciseId: string) => ReferenceMotion | null;
}) {
  if (state.phase === "refused") {
    return (
      <Stack>
        <Notice testId="session-refused">{SESSION_ALREADY_RUNNING_TEXT}</Notice>
        <Row>
          <Button variant="secondary" onClick={onBack} testId="session-back">
            Back
          </Button>
        </Row>
      </Stack>
    );
  }

  const stalled =
    state.phase === "stalled" ? (
      <Notice testId="session-stalled">
        <Row>
          {SESSION_STALLED_TEXT}
          <Button onClick={onRetry} testId="session-retry">
            {SESSION_RETRY_TEXT}
          </Button>
        </Row>
      </Notice>
    ) : null;

  const exercise = state.exercises[state.exerciseIndex];
  if (!exercise) return stalled ?? <Text tone="muted">{state.phase === "finished" ? "Session finished" : "Starting the session"}</Text>;

  const next = state.exercises[state.exerciseIndex + 1];
  const active = state.phase === "active";
  const target = exercise.target.reps;
  const status = state.status;
  const statusPill =
    status === null ? null : IN_FRAME.includes(status) ? (
      <StagePill dot testId="in-frame">
        In frame
      </StagePill>
    ) : (
      <StagePill testId="scorer-status">{statusText[status]}</StagePill>
    );

  return (
    <>
      {stalled}
      <SplitColumns
        mainTestId="exercise-card"
        main={
          <>
            <Headline size="medium">{exercise.name}</Headline>
            {status === "loading" ? (
              // While the browser asks for the camera (D-075): what is asked, and the trace setting.
              <Notice testId="camera-asking">
                <Stack>
                  <Text strong>Tufi is asking for your camera.</Text>
                  <Text>Your data never leaves your device.</Text>
                  {traceOptIn !== null && onTraceOptIn ? (
                    <Toggle label="Keep the skeleton trace of flagged reps" checked={traceOptIn} onChange={onTraceOptIn} testId="session-trace-opt-in" />
                  ) : null}
                </Stack>
              </Notice>
            ) : null}
            <CameraStage
              testId="camera-stage"
              topLeft={statusPill}
              topRight={<StagePill tone="dark">Joint positions only · no video stored</StagePill>}
              bottom={state.cue ? <CueBand text={state.cue.text} detail={cueDetail(state)} testId="cue" detailTestId="cue-detail" bandTestId="cue-band" /> : null}
            >
              {panel}
            </CameraStage>
            {scorerNote ? <Notice testId="scorer-note">{scorerNote}</Notice> : null}
            <Text size="caption" tone="soft" testId="start-description">
              {exercise.start.description}
            </Text>
          </>
        }
        aside={
          <>
            <ReferenceAnimation key={exercise.id} exerciseId={exercise.id} checkpointIds={exercise.checkpoints.map((c) => c.id)} motionFor={motionFor} />
            {/* The exercise tracker under "How to do it", the camera alone on the left (D-076). */}
            <CounterCard
              testId="rep-card"
              label="Exercise tracker"
              value={state.metFormInSet}
              valueTestId="rep-counter"
              of={`of ${target}`}
              line={`${state.repsInSet} detected · ${state.repsInSet - state.metFormInSet} flagged`}
            />
            {/* The set's buttons under the tracker, above the fold at 1280×800 (D-072, D-075, D-076). */}
            <Row>
              <Button onClick={onFinishSet} disabled={!active} testId="finish-set">
                Finish set
              </Button>
              <Button variant="secondary" onClick={onEndSession} disabled={!active} testId="end-session">
                End the session
              </Button>
            </Row>
            <RepList label="Reps" items={repRows(state, target)} testId="rep-list" />
            {cheer ? (
              <Notice tone="good" testId="cheer">
                {cheer}
              </Notice>
            ) : null}
            {next ? (
              <Text tone="muted" size="small" testId="next-exercise">
                {`Next: ${next.name}, ${next.target.sets} × ${next.target.reps} reps`}
              </Text>
            ) : null}
          </>
        }
      />
    </>
  );
}
