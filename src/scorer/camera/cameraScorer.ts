// The 'camera' implementation of the contract's Scorer interface.
//
//   camera ──► video element ──► pose model ──► { t, landmarks, head } ──► session (pure) ──► status, rep, cue
//                           └──► face model ──┘   only for an exercise read from the head's angles
//
// The pose model runs for every exercise: it finds the person and the shoulders. The face model
// runs beside it only when the exercise's starting position or rep signal is a head measure
// (the side tilt, D-044), and is not loaded before such an exercise starts.
//
// It returns RepResult objects to whoever mounted it and sends nothing anywhere. No image leaves
// the browser: the video frame goes from the video element into the model, and only the points
// come out. A rep with a fault carries its joint positions (`trace`) only when `traceOptIn` says
// the member has opted in (D-323).
//
// What can go wrong, and what the caller sees:
//   - the camera is refused or missing: the status 'camera_refused', and start() resolves;
//   - a model or wasm file does not load: start() rejects with an Error whose message is a plain
//     sentence, the camera is released, and calling start() again tries again;
//   - one frame throws: it is skipped. Several in a row: the status 'failed' (D-048), the camera
//     is released, the loaded models are closed and forgotten, and `onError` is called. Calling
//     start() again begins from nothing: the camera, fresh models, a new session.
import type { Exercise, Scorer } from '@/contract';
import type { StepResult } from '../pipeline';
import { createSession, type ScorerCallbacks, type Session } from '../session';
import { SETTINGS, type ScorerSettings } from '../settings';
import { createFpsMeter, createTimestamps } from '../timing';
import { headAnglesFromMatrix } from '../measures';
import type { HeadAngles, Landmark } from '../types';
import { frameError } from './errors';
import type { Delegate, FaceModel, PoseModel } from './models';
import { createOverlay, type Overlay } from './overlay';
import { frameLoop, startCamera, startClip, type StopSource } from './source';

/** The parts that touch the browser and the model. Tests replace them. */
export type CameraDeps = {
  startCamera(video: HTMLVideoElement): Promise<StopSource>;
  startClip(video: HTMLVideoElement, clip: Blob): Promise<StopSource>;
  loadPose(base: string | undefined): Promise<PoseModel>;
  loadFace(base: string | undefined): Promise<FaceModel>;
  frameLoop: typeof frameLoop;
  /** Runs `fn` after `ms`; the returned function cancels it. */
  after(ms: number, fn: () => void): () => void;
};

const browserDeps: CameraDeps = {
  startCamera,
  startClip: (video, clip) => startClip(video, clip),
  // Imported only when the camera starts, so that nothing of the model library runs on the server.
  loadPose: async (base) => (await import('./models')).createPoseModel({ base }),
  loadFace: async (base) => (await import('./models')).createFaceModel({ base }),
  frameLoop,
  after: (ms, fn) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

export type CameraScorerOptions = {
  /** The element the camera plays in. It can also be given later with attach(). */
  video?: HTMLVideoElement;
  /** A canvas laid over the video, for the skeleton. Optional. */
  canvas?: HTMLCanvasElement;
  /** A recorded clip to play instead of the camera (tests, task 3.7). */
  clip?: Blob;
  setIndex?: number;
  settings?: ScorerSettings;
  /**
   * The member's opt-in to keeping the joint positions of a flagged rep (task 3.8, D-323): `true`,
   * or a function that says so now (asked at each rep, so it can be given before the answer is
   * known). Left out, or anything but `true`: no joint position is kept and no rep carries a `trace`.
   */
  traceOptIn?: boolean | (() => boolean);
  /** Prefix for the model files, '' when public/ is served from the site's root. */
  base?: string;
  /** Every frame, after the pipeline: for a live readout. */
  onStep?(step: StepResult, landmarks: Landmark[] | null): void;
  /** The scorer gave up after frames kept failing. The status is 'failed' by then. */
  onError?(error: Error): void;
  /** Colour of the points the exercise needs. */
  accent?: string;
  deps?: Partial<CameraDeps>;
};

export type CameraScorer = Scorer & {
  /** Gives the scorer its video element and overlay canvas, when they exist only after the page has rendered. */
  attach(video: HTMLVideoElement, canvas?: HTMLCanvasElement | null): void;
  /** Turns the camera off now. stop() alone keeps it on for a few seconds, for the next exercise. */
  release(): void;
  /** Frames per second since the exercise started, to store with the set (`frameRate`). Null before two frames. */
  frameRate(): number | null;
  /** 'GPU' or 'CPU', once the model has loaded. */
  delegate(): Delegate | null;
};

// One model for the page: loading it takes seconds, and its timestamps must keep increasing.
let poseModel: Promise<PoseModel> | null = null;
let faceModel: Promise<FaceModel> | null = null;
const timestamps = createTimestamps();

/** For tests: forget the model loaded by an earlier test. */
export function forgetLoadedModel() {
  poseModel = null;
  faceModel = null;
}

/**
 * After frames kept failing: the models may be what broke (a lost graphics context stays lost),
 * so they are closed and the next start() loads new ones.
 */
function discardModels() {
  for (const loaded of [poseModel, faceModel]) {
    // A model that is already broken may throw when closed, and a load that failed has nothing to close.
    loaded?.then((model) => model.close()).catch(() => {});
  }
  poseModel = null;
  faceModel = null;
}

export function createCameraScorer(options: CameraScorerOptions = {}): CameraScorer {
  const deps: CameraDeps = { ...browserDeps, ...options.deps };
  const settings = options.settings ?? SETTINGS;

  let video: HTMLVideoElement | null = options.video ?? null;
  let overlay: Overlay | null = options.canvas ? createOverlay(options.canvas) : null;
  let whenAttached: (() => void)[] = [];

  let camera: StopSource | null = null;
  let cancelRelease: (() => void) | null = null;
  let stopLoop: StopSource | null = null;
  let fps = createFpsMeter();
  let delegate: Delegate | null = null;
  let run = 0;

  function haltLoop() {
    run += 1;
    stopLoop?.();
    stopLoop = null;
    overlay?.clear();
  }

  function release() {
    cancelRelease?.();
    cancelRelease = null;
    haltLoop();
    camera?.();
    camera = null;
  }

  function stop() {
    haltLoop();
    if (!camera) return;
    // The session screen stops one exercise and starts the next a moment later. Keeping the
    // camera on in between avoids a black picture and a second wait at every exercise.
    cancelRelease?.();
    if (settings.releaseCameraAfterMs <= 0) release();
    else cancelRelease = deps.after(settings.releaseCameraAfterMs, release);
  }

  function attach(element: HTMLVideoElement, canvas?: HTMLCanvasElement | null) {
    video = element;
    overlay = canvas ? createOverlay(canvas) : null;
    for (const resolve of whenAttached) resolve();
    whenAttached = [];
  }

  async function start(exercise: Exercise, on: ScorerCallbacks): Promise<void> {
    haltLoop();
    cancelRelease?.();
    cancelRelease = null;
    const thisRun = run;

    // Built first, so a file naming a measure the scorer does not have fails before the camera turns on.
    const session: Session = createSession(exercise, on, {
      newId: () => crypto.randomUUID(),
      setIndex: options.setIndex,
      settings,
      traceOptIn: () => (typeof options.traceOptIn === 'function' ? options.traceOptIn() : options.traceOptIn) === true,
    });
    session.setStatus('loading');

    if (!video) await new Promise<void>((resolve) => whenAttached.push(resolve));
    if (thisRun !== run || !video) return;
    const element = video;

    if (!camera) {
      let started: StopSource;
      try {
        started = options.clip ? await deps.startClip(element, options.clip) : await deps.startCamera(element);
      } catch {
        if (thisRun === run) session.setStatus('camera_refused');
        return;
      }
      if (thisRun !== run) {
        started();
        return;
      }
      camera = started;
    }

    let model: PoseModel;
    try {
      poseModel ??= deps.loadPose(options.base);
      model = await poseModel;
    } catch (error) {
      // Forget the failed load, so that the next start() tries again, and let go of the camera.
      poseModel = null;
      release();
      throw error instanceof Error ? error : new Error(`The pose model could not be loaded. (${String(error)})`);
    }
    if (thisRun !== run) return;
    delegate = model.delegate;

    // The face model, only for an exercise that is read from the head's angles.
    let face: FaceModel | null = null;
    if (session.needsHead) {
      try {
        faceModel ??= deps.loadFace(options.base);
        face = await faceModel;
      } catch (error) {
        faceModel = null;
        release();
        throw error instanceof Error ? error : new Error(`The face model could not be loaded. (${String(error)})`);
      }
      if (thisRun !== run) return;
    }

    timestamps.startSegment();
    fps = createFpsMeter();

    stopLoop = deps.frameLoop(
      element,
      (ms) => {
        if (thisRun !== run || element.videoWidth === 0) return;
        // One timestamp for both models: each only needs its own to keep increasing.
        const stamp = timestamps.next(ms);
        const landmarks = model.detect(element, stamp);
        let head: HeadAngles | null = null;
        if (face) {
          const found = face.detect(element, stamp);
          head = found ? headAnglesFromMatrix(found.matrix) : null;
        }
        fps.tick(ms);
        const step = session.frame({ t: ms, landmarks, world: landmarks ? (model.lastWorld?.() ?? null) : null, head, aspect: element.videoWidth / element.videoHeight });
        if (overlay) {
          overlay.resize(element.videoWidth, element.videoHeight);
          overlay.draw(landmarks, { accent: options.accent ?? '#2f7df6', highlight: session.required, minVisibility: settings.minVisibility });
        }
        options.onStep?.(step, landmarks);
      },
      {
        maxFailures: settings.maxFrameFailures,
        onFailure(cause) {
          if (thisRun !== run) return;
          release();
          discardModels();
          delegate = null;
          // The error first, the status after: the session screen stops the scorer when it hears
          // 'failed', and that stop is what clears the error's sentence from the camera panel (D-211).
          options.onError?.(frameError(cause));
          // The scorer broke; the camera was not refused (D-048).
          session.setStatus('failed');
        },
      },
    );
  }

  return { start, stop, attach, release, frameRate: () => fps.overall(), delegate: () => delegate };
}
