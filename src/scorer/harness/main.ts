// The scorer's standalone page: skeleton overlay, rep counter, one cue, and the measurements of
// each rep. It mounts the camera scorer through the contract's Scorer interface, exactly as the
// session screen will. "Replay synthetic frames" drives the same session with nobody at the camera.
import { Exercise, type RepResult, type ScorerStatus } from '@/contract';
import { createCameraScorer, type CameraScorer } from '../camera/cameraScorer';
import { createOverlay } from '../camera/overlay';
import { unmeasuredCheckpoints } from '../detectors';
import type { StepResult } from '../pipeline';
import { createSession, type ScorerCallbacks } from '../session';
import { SETTINGS } from '../settings';
import { createFpsMeter } from '../timing';
import { waitingView } from '../transition';
import { POSE } from '../types';
import { CALIBRATING_EXERCISES } from '../calibrating';
import { HARNESS_EXERCISES, replayFrames, routineFrames } from './content';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video');
const canvas = $<HTMLCanvasElement>('overlay');
const picker = $<HTMLSelectElement>('exercise');
const startButton = $<HTMLButtonElement>('start');
const replayButton = $<HTMLButtonElement>('replay');
const stopButton = $<HTMLButtonElement>('stop');
const copyButton = $<HTMLButtonElement>('copy');
const clipInput = $<HTMLInputElement>('clip');
const fileBox = $<HTMLTextAreaElement>('file');
const fileState = $('file-state');
const routineBox = $<HTMLInputElement>('routine');

const ACCENT = '#2f7df6';
const params = new URLSearchParams(location.search);

let exercise: Exercise = HARNESS_EXERCISES[0];
let reps: RepResult[] = [];
let discarded: string[] = [];
let scorer: CameraScorer | null = null;
let stopReplay: (() => void) | null = null;
let replayFps: number | null = null;
/** Set by whichever source is running: moves it on to the next exercise. */
let advance: ((next: Exercise) => void) | null = null;
const done: string[] = [];

const STATUS_TEXT: Record<ScorerStatus, (e: Exercise) => string> = {
  loading: () => 'Loading the camera and the model…',
  waiting_for_start_position: (e) => {
    const view = waitingView(e, 0);
    return `${view.title}${view.equipment ? ` (${view.equipment})` : ''}. ${view.instruction}`;
  },
  counting: () => 'Counting',
  not_visible: () => 'We cannot see you. Move back until your head, shoulders and elbows are in the picture.',
  camera_refused: () => 'The camera could not be used. Allow it for this page and start again.',
  failed: () => 'The scorer stopped working. Start again.',
};

function showExercise(next: Exercise) {
  exercise = next;
  fileBox.value = JSON.stringify(next, null, 2);
  const missing = unmeasuredCheckpoints(next);
  $('unmeasured').textContent = missing.length ? `Not measured yet, so never flagged: ${missing.join(', ')}.` : '';
}

function resetResults() {
  reps = [];
  discarded = [];
  $('reps').replaceChildren();
  $('count').textContent = '0';
  $('cue').textContent = '–';
  $('cue').className = 'cue muted';
  $('discarded').textContent = '';
}

/** The sentence of the last error the camera scorer gave, for the status line. */
let failure: string | null = null;

const callbacks: ScorerCallbacks = {
  status(status) {
    // 'failed' comes right after the error's own sentence, which says more: keep it beside the fixed text.
    $('status').textContent = status === 'failed' && failure ? `${STATUS_TEXT.failed(exercise)} ${failure}` : STATUS_TEXT[status](exercise);
    $('status').dataset.status = status;
  },
  rep(rep) {
    reps.push(rep);
    $('count').textContent = String(reps.length);
    const row = document.createElement('tr');
    const cells = [
      String(rep.repIndex + 1),
      String(rep.durationMs),
      rep.metForm ? 'met' : 'fault',
      rep.faults.map((f) => `${f.checkpointId} (${f.value} against ${f.threshold})`).join(', ') || '–',
      Object.entries(rep.measurements)
        .map(([name, value]) => `${name} ${value}`)
        .join(' · '),
    ];
    for (const text of cells) row.appendChild(document.createElement('td')).textContent = text;
    $('reps').appendChild(row);

    // As the session screen does: when the set reaches its target, stop, and start the next exercise.
    if (routineBox.checked && reps.length >= exercise.target.reps && advance) {
      const next = HARNESS_EXERCISES[HARNESS_EXERCISES.indexOf(exercise) + 1];
      done.push(`${exercise.name}: ${reps.length} reps, ${reps.filter((r) => !r.metForm).length} with a fault`);
      $('done').textContent = `Done: ${done.join(' · ')}`;
      if (next) {
        const go = advance;
        resetResults();
        showExercise(next);
        picker.value = String(HARNESS_EXERCISES.indexOf(next));
        go(next);
      }
    }
  },
  cue(cue) {
    // Null is a clear: after a rep without a fault, or when the next rep begins (D-322).
    $('cue').textContent = cue ? cue.text : '–';
    $('cue').className = cue ? 'cue' : 'cue muted';
    $('cue').dataset.checkpoint = cue?.checkpointId ?? '';
  },
};

const POINT_NAMES = Object.fromEntries(Object.entries(POSE).map(([name, index]) => [index, name.replace(/([A-Z])/g, ' $1').toLowerCase()]));
const pointName = (index: number) => POINT_NAMES[index] ?? `point ${index}`;

function onStep(step: StepResult, fps: number | null, delegate: string | null) {
  if (step.discarded) {
    discarded.push(step.discarded);
    $('discarded').textContent = `Discarded, not counted: ${discarded.join(', ')}`;
  }
  const liveValues = Object.entries(step.live)
    .map(([name, value]) => `${name} ${value.toFixed(2)}`)
    .join(' · ');
  $('live').textContent = [
    `${exercise.repSignal.measure} ${step.signal === null ? '–' : step.signal.toFixed(0)}`,
    step.repActive ? 'in a rep' : step.status === 'waiting_for_start_position' ? `held ${Math.round(step.startHeldMs)} ms` : 'between reps',
    // While waiting: what the start measure reads against the file's range, and why it is not accepted.
    step.start
      ? `start: ${exercise.start.measure} ${step.start.value.toFixed(2)} (needs ${exercise.start.min ?? '–'} to ${exercise.start.max ?? '–'} for ${exercise.start.holdMs} ms)${step.start.reason ? ` · NOT ACCEPTED: ${step.start.detail}` : ' · accepted, hold still'}`
      : step.status === 'waiting_for_start_position' || step.status === 'not_visible'
        ? step.headSeen === false
          ? 'start: the face model does not find the face'
          : `start: NOT SEEN: ${step.unseen?.length ? step.unseen.map(pointName).join(', ') : 'a point the exercise needs'}`
        : '',
    // In a rep or between reps: frames without the face are not read, and too many discard the rep.
    step.headSeen === false && step.status === 'counting' ? 'FACE NOT FOUND on this frame' : '',
    step.status === 'counting' && step.unseen?.length ? `NOT SEEN on this frame: ${step.unseen.map(pointName).join(', ')}` : '',
    liveValues,
    fps === null ? '' : `${fps.toFixed(0)} frames/s`,
    delegate ?? '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function stopAll() {
  advance = null;
  scorer?.release();
  scorer = null;
  stopReplay?.();
  stopReplay = null;
  stopButton.disabled = true;
  startButton.disabled = false;
  replayButton.disabled = false;
}

async function startCamera(clip?: Blob) {
  stopAll();
  resetResults();
  canvas.classList.remove('unmirrored');
  startButton.disabled = true;
  replayButton.disabled = true;
  stopButton.disabled = false;
  const mine = createCameraScorer({
    video,
    canvas,
    clip,
    accent: ACCENT,
    // ?base=/somewhere-else makes the model files fail to load, to see what the page then says.
    base: params.get('base') ?? undefined,
    onError: (error) => {
      failure = error.message;
      $('status').textContent = error.message;
      stopAll();
    },
    onStep: (step) => onStep(step, mine.frameRate(), mine.delegate()),
  });
  scorer = mine;
  const begin = async (which: Exercise) => {
    try {
      await mine.start(which, callbacks);
    } catch (error) {
      $('status').textContent = error instanceof Error ? error.message : String(error);
      $('status').dataset.status = 'failed';
      stopAll();
    }
  };
  // The camera stays on between the two: stop() keeps it for a few seconds, and start() takes it over.
  advance = (next) => {
    mine.stop();
    void begin(next);
  };
  done.length = 0;
  $('done').textContent = '';
  await begin(exercise);
}

/** Plays made-up frames through the same session and overlay, in real time (or faster with ?speed=). */
function startReplay() {
  stopAll();
  resetResults();
  startButton.disabled = true;
  replayButton.disabled = true;
  stopButton.disabled = false;
  canvas.classList.add('unmirrored');

  const frames = routineBox.checked ? routineFrames() : replayFrames(exercise);
  done.length = 0;
  $('done').textContent = '';
  const speed = Number(params.get('speed') ?? 1) || 1;
  const overlay = createOverlay(canvas);
  overlay.resize(1280, 720);
  const begin = (which: Exercise) => {
    try {
      return createSession(which, callbacks, { newId: () => crypto.randomUUID() });
    } catch (error) {
      $('status').textContent = error instanceof Error ? error.message : String(error);
      $('status').dataset.status = 'finished';
      stopAll();
      return null;
    }
  };
  let session = begin(exercise);
  if (!session) return;
  advance = (next) => {
    session = begin(next);
  };
  const fps = createFpsMeter();
  const started = performance.now();
  let next = 0;
  let running = true;
  stopReplay = () => {
    running = false;
    overlay.clear();
  };

  const tick = () => {
    if (!running) return;
    const now = (performance.now() - started) * speed;
    while (running && session && next < frames.length && frames[next].t <= now) {
      const frame = frames[next++];
      fps.tick(frame.t);
      // A rep may move the replay on to the next exercise, which replaces `session`.
      const current = session;
      const step = current.frame(frame);
      overlay.draw(frame.landmarks, { accent: ACCENT, highlight: current.required, minVisibility: SETTINGS.minVisibility });
      replayFps = fps.overall();
      onStep(step, replayFps, 'synthetic');
    }
    if (!running || !session) return;
    if (next < frames.length) requestAnimationFrame(tick);
    else {
      $('status').textContent = 'Replay finished.';
      $('status').dataset.status = 'finished';
      stopAll();
    }
  };
  requestAnimationFrame(tick);
}

for (const [index, item] of HARNESS_EXERCISES.entries()) {
  const option = document.createElement('option');
  option.value = String(index);
  option.textContent = CALIBRATING_EXERCISES.includes(item) ? `${item.name} (calibrating, not in the app)` : item.name;
  picker.appendChild(option);
}
picker.addEventListener('change', () => {
  stopAll();
  showExercise(HARNESS_EXERCISES[Number(picker.value)]);
  fileState.textContent = '';
});
$('apply').addEventListener('click', () => {
  try {
    const parsed = Exercise.safeParse(JSON.parse(fileBox.value));
    if (!parsed.success) {
      fileState.textContent = `Not a valid exercise file: ${parsed.error.issues[0].path.join('.')} ${parsed.error.issues[0].message}`;
      return;
    }
    stopAll();
    showExercise(parsed.data);
    fileState.textContent = 'In use. Start again to try it.';
  } catch (error) {
    fileState.textContent = `Not valid JSON: ${error instanceof Error ? error.message : String(error)}`;
  }
});
startButton.addEventListener('click', () => void startCamera());
replayButton.addEventListener('click', startReplay);
stopButton.addEventListener('click', () => {
  stopAll();
  $('status').textContent = 'Stopped.';
});
clipInput.addEventListener('change', () => {
  const file = clipInput.files?.[0];
  if (file) void startCamera(file);
});
copyButton.addEventListener('click', async () => {
  const text = JSON.stringify({ exerciseId: exercise.id, exerciseVersion: exercise.version, frameRate: scorer?.frameRate() ?? replayFps, discarded, reps }, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    copyButton.textContent = 'Copied';
  } catch {
    fileState.textContent = 'The clipboard is not available here.';
  }
});

showExercise(exercise);
