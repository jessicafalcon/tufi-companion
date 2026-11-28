// Everything after the model: frames of points in, statuses, reps and cues out.
// No DOM and no model here, so tests feed it synthetic frames and recorded clips.
//
//   waiting ──(starting position held)──► idle ──(signal crosses enter)──► active ──(back past exit)──► idle
//      ▲                                                                      └─ one rep, judged, with its cue
//                                                 during the rep: a cue as soon as a `max` checkpoint is seen broken (D-317)
//                                                 a cue on screen is cleared when the next rep begins, after a minimum time (D-322)
//      └──────────────(the person was not seen for a while)───────────────────┘
//
// The gap between `enter` and `exit` is the hysteresis: wobble inside it changes nothing.
import type { Exercise, Fault, RepResult } from '@/contract';
import { chooseCue, type Cue } from './cue';
import { DETECTORS } from './detectors';
import type { DetectorInstance, FrameSample } from './detectors/types';
import { judgeRep } from '@/domain/judge';
import { allVisible, frameMeasure, shoulderWidth } from './measures';
import type { ScorerSettings } from './settings';
import { createSmoother } from './smooth';
import { createTraceRecorder, type TraceRecorder } from './trace';
import { POSE, type Frame } from './types';

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const SHOULDERS = [POSE.leftShoulder, POSE.rightShoulder] as const;

export type PipelineStatus = 'waiting_for_start_position' | 'counting' | 'not_visible';

export type StepResult = {
  t: number;
  status: PipelineStatus;
  /** True when every point the exercise needs was seen on this frame. */
  usable: boolean;
  /** For an exercise read from the head's angles: whether the face model found the face on this frame. Null for other exercises. */
  headSeen: boolean | null;
  /** The smoothed rep signal, or null on an unusable frame. */
  signal: number | null;
  /** How long the starting position has been held so far, while waiting for it. */
  startHeldMs: number;
  /**
   * While waiting for the starting position on a usable frame: what the start measure reads, and
   * why it is not accepted (too low, too high, or the measure's own reason). Null otherwise.
   */
  start: StartReading | null;
  repActive: boolean;
  /** Reps counted so far. */
  counted: number;
  /** The rep that finished on this frame, if one did and it was kept. */
  rep: RepResult | null;
  /** Set when a rep finished on this frame and was thrown away, with why. */
  discarded: 'low_visibility' | 'too_short' | 'person_changed' | null;
  /** True when the frame was ignored because its time was not after the previous frame's. */
  dropped: boolean;
  /**
   * The finished rep's own cue: the cue of its most important fault, or null for a rep without a
   * fault. Undefined when no rep finished on this frame. This is the verdict, not the screen:
   * what the screen is told is `show` (D-322).
   */
  cue?: Cue | null;
  /**
   * Set on the frame where a cue first shows during a rep: a `max` checkpoint has read past its
   * line for `liveCueAfterMs`, and the rep can no longer end without that fault (D-317).
   */
  liveCue?: Cue;
  /**
   * What the scorer's `cue` callback is given on this frame, in order; left out on a frame that
   * changes nothing. A cue replaces whatever is shown; null clears it (D-322):
   *   - a cue shows at once, during a rep (`liveCue`) or at its end (`cue`);
   *   - it is cleared when the next rep begins, but not before it has been up for `cueMinShowMs`;
   *     if the next rep began earlier it is cleared when that time is reached, unless a newer cue
   *     has replaced it by then;
   *   - it is cleared at once when counting goes back to waiting for the starting position;
   *   - with no next rep it stays.
   * A rep that ends without a fault while nothing is shown gives one null, as it always did.
   */
  show?: readonly (Cue | null)[];
  /** Detector values to show while moving, for tuning at the camera. */
  live: Record<string, number>;
  /**
   * On a frame that is not usable while a person was found: the points the exercise needs that
   * were not seen well enough (pose indices), so the harness can say which (D-325). Left out otherwise.
   */
  unseen?: readonly number[];
};

export type StartReading = {
  /** What the exercise file's start measure reads on this frame (smoothed). */
  value: number;
  /**
   * Why the starting position is not accepted, or null when it is and only has to be held:
   * 'above_max' and 'below_min' against the file's range, 'not_met' when the measure's own
   * condition fails (for example a wrist that is not seen).
   */
  reason: 'above_max' | 'below_min' | 'not_met' | null;
  /** The same in words, for the harness. Not member-facing wording. */
  detail: string | null;
};

export type PipelineOptions = {
  /** Generates a rep id. The browser passes crypto.randomUUID; tests pass their own. */
  newId: () => string;
  setIndex?: number;
  /**
   * Whether the member has opted in to keeping the joint positions of a flagged rep (task 3.8).
   * Asked when a rep begins and again when it ends. Left out, or anything but `true`: no frame is
   * kept and no rep carries a trace.
   */
  traceOptIn?: () => boolean;
};

type ActiveRep = {
  startT: number;
  frames: number;
  unusable: number;
  samples: { t: number; signal: number }[];
  peak: number;
  /** Per `max` checkpoint: since when every frame has read past its line. */
  pastSince: Map<string, number>;
  /** The checkpoints seen broken during the rep so far. */
  seenBroken: Map<string, Fault>;
  /** The cue shown during the rep so far. */
  liveCue: Cue | null;
  /** The joint positions of the rep so far, kept only with the opt-in (D-323). Gone with the rep. */
  trace: TraceRecorder | null;
};

export function createPipeline(exercise: Exercise, settings: ScorerSettings, options: PipelineOptions) {
  const startMeasure = frameMeasure(exercise.start.measure, 'starting position');
  const signalMeasure = frameMeasure(exercise.repSignal.measure, 'rep signal');
  const { enter, exit } = exercise.repSignal;
  const rising = enter >= exit;

  const detectors: DetectorInstance[] = DETECTORS.filter(
    (detector) => exercise.checkpoints.some((checkpoint) => detector.provides(checkpoint.measure, exercise)) || detector.reportsFor?.(exercise) === true,
  ).map((detector) => detector.create(exercise, settings));

  const required = [
    ...new Set([...startMeasure.needs, ...signalMeasure.needs, ...detectors.flatMap((d) => [...d.required])]),
  ];

  /** True when the exercise is read from the head's angles: a frame without them is not usable. */
  const needsHead = startMeasure.needsHead === true || signalMeasure.needsHead === true || detectors.some((d) => d.needsHead === true);

  // The checkpoints that can be known broken before the rep ends: an upper limit on a peak.
  const upperLimits = { checkpoints: exercise.checkpoints.filter((checkpoint) => checkpoint.limit === 'max') };
  const priorityOf = (cue: Cue) => exercise.checkpoints.find((checkpoint) => checkpoint.id === cue.checkpointId)?.priority ?? Infinity;

  const signalSmoother = createSmoother(settings.smoothingMs);
  const startSmoother = createSmoother(settings.smoothingMs);

  let phase: 'waiting' | 'idle' | 'active' = 'waiting';
  let holdStart: number | null = null;
  let unseenSince: number | null = null;
  let rep: ActiveRep | null = null;
  let counted = 0;
  let lastT = -Infinity;
  let lastSeen: { t: number; x: number; y: number } | null = null;

  // The cue on screen (D-322): since when, and whether a rep has begun after it showed.
  let shown: { cue: Cue; since: number; nextRepBegan: boolean } | null = null;
  /** A rep ended and no cue call followed it, because an earlier cue was still inside its minimum time. */
  let unclosed = false;
  /** The cue calls of the frame being stepped. */
  let calls: (Cue | null)[] = [];
  const tell = (cue: Cue | null) => {
    calls.push(cue);
    unclosed = false;
  };
  const clearShown = () => {
    if (!shown) return;
    shown = null;
    tell(null);
  };

  /** The opt-in, off unless it says `true`. Asking never stops a frame. */
  const optedIn = () => {
    try {
      return options.traceOptIn?.() === true;
    } catch {
      return false;
    }
  };

  const inStartRange = (value: number) =>
    (exercise.start.min === undefined || value >= exercise.start.min) &&
    (exercise.start.max === undefined || value <= exercise.start.max);

  const backToWaiting = () => {
    // The person left, or another person is in the picture: the cue was not theirs to read.
    clearShown();
    phase = 'waiting';
    holdStart = null;
    rep = null;
    for (const d of detectors) d.startReset?.();
  };

  const live = () => Object.assign({}, ...detectors.map((d) => d.live?.() ?? {})) as Record<string, number>;

  function result(t: number, extra: Partial<StepResult>): StepResult {
    // A rep has begun since the cue showed, and the cue has had its minimum time: it goes.
    if (shown && shown.nextRepBegan && t - shown.since >= settings.cueMinShowMs) clearShown();
    const unseenFor = unseenSince === null ? 0 : t - unseenSince;
    const status: PipelineStatus =
      unseenSince !== null && unseenFor >= settings.notVisibleAfterMs
        ? 'not_visible'
        : phase === 'waiting'
          ? 'waiting_for_start_position'
          : 'counting';
    return {
      t,
      status,
      usable: false,
      headSeen: null,
      signal: null,
      startHeldMs: holdStart === null ? 0 : t - holdStart,
      start: null,
      repActive: phase === 'active',
      counted,
      rep: null,
      discarded: null,
      dropped: false,
      live: live(),
      ...(calls.length > 0 ? { show: calls } : {}),
      ...extra,
    };
  }

  /**
   * During a rep: is a `max` checkpoint already broken? Each detector says what this frame reads
   * for its peak measurements; they are rounded and judged exactly as the finished rep will be
   * (`judgeRep`). The rep's value is the highest of these readings, so a fault found here is a
   * fault of the finished rep too. It must hold on every frame for `liveCueAfterMs` before a cue
   * shows. Returns the cue on the frame it first shows, or when one more important replaces it.
   */
  function seenDuringRep(t: number, active: ActiveRep): Cue | undefined {
    const reading: Record<string, number> = {};
    for (const d of detectors) Object.assign(reading, d.peakingNow?.() ?? {});
    for (const key of Object.keys(reading)) reading[key] = round3(reading[key]);

    const { faults } = judgeRep(reading, upperLimits);
    for (const id of [...active.pastSince.keys()]) if (!faults.some((fault) => fault.checkpointId === id)) active.pastSince.delete(id);
    for (const fault of faults) {
      const since = active.pastSince.get(fault.checkpointId) ?? t;
      active.pastSince.set(fault.checkpointId, since);
      if (t - since >= settings.liveCueAfterMs && !active.seenBroken.has(fault.checkpointId)) active.seenBroken.set(fault.checkpointId, fault);
    }

    const chosen = chooseCue([...active.seenBroken.values()], exercise);
    if (!chosen) return undefined;
    // Two rows of the same priority (and, on the side tilt, the same words): the first one shown stays.
    if (active.liveCue && priorityOf(chosen) >= priorityOf(active.liveCue)) return undefined;
    active.liveCue = chosen;
    // An earlier rep ended with no cue call after it. A listener that takes the first call after
    // a rep as that rep's own (the voice, which says a cue once per rep) gets a clear first, so
    // this cue is heard as belonging to the rep in progress.
    if (unclosed) tell(null);
    shown = { cue: chosen, since: t, nextRepBegan: false };
    tell(chosen);
    return chosen;
  }

  function finishRep(t: number): Partial<StepResult> {
    const done = rep as ActiveRep;
    rep = null;
    phase = 'idle';
    const durationMs = Math.round(t - done.startT);

    // Discarded reps are not counted and not sent: the measurement was poor, not the rep.
    if (done.unusable / done.frames > settings.maxUnusableFraction) return { discarded: 'low_visibility' };
    if (durationMs < settings.minRepMs) return { discarded: 'too_short' };

    const summary = { startT: done.startT, endT: t, samples: done.samples, rising, exit };
    const measurements: Record<string, number> = {
      [`${exercise.repSignal.measure}Peak`]: done.peak,
      // The frame rate during the rep, so a poor measurement can be told from a poor rep.
      fps: durationMs > 0 ? ((done.frames - 1) * 1000) / durationMs : 0,
    };
    for (const d of detectors) Object.assign(measurements, d.repEnd(summary));
    for (const key of Object.keys(measurements)) measurements[key] = round3(measurements[key]);

    const { faults, metForm } = judgeRep(measurements, exercise);
    const repResult: RepResult = {
      repId: options.newId(),
      exerciseId: exercise.id,
      setIndex: options.setIndex ?? 0,
      repIndex: counted,
      durationMs,
      measurements,
      faults,
      metForm,
      exerciseVersion: exercise.version,
    };
    // Joint positions, only for a rep with a fault and only while the member is opted in. For any
    // other rep there is no `trace` key, and the frames are dropped with `done`.
    const trace = faults.length > 0 && optedIn() ? (done.trace?.finish() ?? null) : null;
    if (trace) repResult.trace = trace;
    counted += 1;
    const cue = chooseCue(faults, exercise);
    if (cue) {
      // The cue this rep already showed keeps its time on screen; any other is a new cue, from now.
      const sameAsLive = shown !== null && shown.cue === done.liveCue && cue.checkpointId === shown.cue.checkpointId && cue.text === shown.cue.text;
      if (!sameAsLive) shown = { cue, since: t, nextRepBegan: false };
      tell(cue);
    } else if (shown) {
      // A clean rep, with an earlier rep's cue still inside its minimum time: it stays until then.
      unclosed = true;
    } else {
      tell(null);
    }
    return { rep: repResult, cue };
  }

  return {
    /** The points that must be seen. The overlay highlights them. */
    required,
    /** True when the frames must carry the head's angles (the face model). */
    needsHead,
    /** How many frames of joint positions are held in memory now: none between reps, none without the opt-in. */
    traceFramesHeld: () => rep?.trace?.count() ?? 0,

    step(frame: Frame): StepResult {
      const { t, landmarks } = frame;
      const aspect = frame.aspect ?? 1;

      // A time that repeats or goes back (a clip seeking, a clock hiccup) would give a rep a
      // negative hold or a doubled frame rate. Such a frame is ignored.
      if (!(t > lastT)) return { ...result(lastT, { dropped: true }), show: undefined };
      lastT = t;
      calls = [];

      // Two people: the model follows one person, and can switch to the other from one frame to
      // the next. The shoulders cannot move that far that fast, so a jump throws the rep away
      // and the starting position has to be held again.
      if (landmarks !== null && allVisible(landmarks, SHOULDERS, settings.minVisibility)) {
        const width = shoulderWidth(landmarks, aspect);
        const x = ((landmarks[POSE.leftShoulder].x + landmarks[POSE.rightShoulder].x) / 2) * aspect;
        const y = (landmarks[POSE.leftShoulder].y + landmarks[POSE.rightShoulder].y) / 2;
        const before = lastSeen;
        lastSeen = { t, x, y };
        if (before && t - before.t <= settings.personJumpWindowMs && width > 0 && Math.hypot(x - before.x, y - before.y) / width > settings.maxPersonJump) {
          const wasInRep = rep !== null;
          signalSmoother.reset();
          startSmoother.reset();
          backToWaiting();
          return result(t, { discarded: wasInRep ? 'person_changed' : null });
        }
      }
      const head = frame.head ?? null;
      const usable = landmarks !== null && allVisible(landmarks, required, settings.minVisibility) && (!needsHead || head !== null);

      if (!usable) {
        signalSmoother.reset();
        startSmoother.reset();
        if (unseenSince === null) unseenSince = t;
        if (phase === 'waiting') {
          holdStart = null;
          for (const d of detectors) d.startReset?.();
        } else if (t - unseenSince >= settings.restartAfterNotVisibleMs) {
          // Gone for a while: the person may have moved. Wait for the starting position again.
          backToWaiting();
        } else if (rep) {
          rep.frames += 1;
          rep.unusable += 1;
          if (landmarks !== null) rep.trace?.add(t, landmarks, aspect, settings.minVisibility);
          // "On every frame for a while" starts again after a frame that could not be read.
          rep.pastSince.clear();
        }
        const unseen = landmarks === null ? [] : required.filter((i) => !allVisible(landmarks, [i], settings.minVisibility));
        return result(t, { headSeen: needsHead ? head !== null : null, ...(unseen.length > 0 ? { unseen } : {}) });
      }

      unseenSince = null;
      const signal = signalSmoother.push(t, signalMeasure.compute(landmarks, aspect, head));
      const sample: FrameSample = {
        t,
        landmarks,
        aspect,
        world: frame.world ?? null,
        head,
        signal,
        visible: (indices) => allVisible(landmarks, indices, settings.minVisibility),
      };

      if (phase === 'waiting') {
        const startValue = startSmoother.push(t, startMeasure.compute(landmarks, aspect, head));
        const { min, max } = exercise.start;
        const unmet = startMeasure.explain?.(landmarks, aspect) ?? null;
        const start: StartReading = unmet
          ? { value: startValue, reason: 'not_met', detail: unmet }
          : max !== undefined && startValue > max
            ? { value: startValue, reason: 'above_max', detail: `reads over ${max}` }
            : min !== undefined && startValue < min
              ? { value: startValue, reason: 'below_min', detail: `reads under ${min}` }
              : { value: startValue, reason: null, detail: null };
        if (!inStartRange(startValue)) {
          holdStart = null;
          for (const d of detectors) d.startReset?.();
        } else {
          if (holdStart === null) holdStart = t;
          for (const d of detectors) d.startFrame?.(sample);
          if (t - holdStart >= exercise.start.holdMs) {
            // A detector may refuse the start (for example a baseline it cannot judge against).
            const accepted = detectors.map((d) => d.startConfirmed?.()).every((answer) => answer !== false);
            holdStart = null;
            if (accepted) phase = 'idle';
            else for (const d of detectors) d.startReset?.();
          }
        }
        return result(t, { usable, headSeen: needsHead ? true : null, signal, start: phase === 'waiting' ? start : null });
      }

      if (phase === 'idle' && (rising ? signal >= enter : signal <= enter)) {
        phase = 'active';
        rep = { startT: t, frames: 0, unusable: 0, samples: [], peak: signal, pastSince: new Map(), seenBroken: new Map(), liveCue: null, trace: optedIn() ? createTraceRecorder(t, settings) : null };
        for (const d of detectors) d.repBegin?.(t);
        // The next rep has begun: the cue on screen goes, once it has had its minimum time.
        if (shown) shown.nextRepBegan = true;
      }

      for (const d of detectors) d.frame?.(sample, phase === 'active');

      if (phase === 'active' && rep) {
        rep.frames += 1;
        rep.samples.push({ t, signal });
        rep.trace?.add(t, landmarks, aspect, settings.minVisibility);
        rep.peak = rising ? Math.max(rep.peak, signal) : Math.min(rep.peak, signal);
        if (rising ? signal <= exit : signal >= exit) {
          const finished = finishRep(t);
          return result(t, { usable, headSeen: needsHead ? true : null, signal, ...finished });
        }
        const liveCue = seenDuringRep(t, rep);
        if (liveCue) return result(t, { usable, headSeen: needsHead ? true : null, signal, liveCue });
      }

      return result(t, { usable, headSeen: needsHead ? true : null, signal });
    },
  };
}

export type Pipeline = ReturnType<typeof createPipeline>;
