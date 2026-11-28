// The two MediaPipe models, in video mode. The wasm and model files come from this app's own
// static files (see modelFiles.ts). Each video frame is handed to the model inside the browser
// and nothing is sent anywhere.
import { FaceLandmarker, FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmark } from '../types';
import { loadError } from './errors';
import { MODEL_FILES } from './modelFiles';

export type Delegate = 'GPU' | 'CPU';

export type PoseModel = {
  delegate: Delegate;
  /** The 33 points of the first person found, or null. `timestampMs` must be greater than every earlier one. */
  detect(video: HTMLVideoElement, timestampMs: number): Landmark[] | null;
  /** The world landmarks (metres, z as depth) of the frame last given to detect(), or null. */
  lastWorld?(): Landmark[] | null;
  close(): void;
};

export type FaceResult = {
  /** The 4x4 transformation matrix of the face, column by column. See headAnglesFromMatrix. */
  matrix: number[];
};

export type FaceModel = {
  delegate: Delegate;
  detect(video: HTMLVideoElement, timestampMs: number): FaceResult | null;
  close(): void;
};

let fileset: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null;
const vision = (base: string) => (fileset ??= FilesetResolver.forVisionTasks(base + MODEL_FILES.wasmDir));

async function loading<T>(what: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (cause) {
    // Forget the failed files, so that a retry asks for them again.
    fileset = null;
    throw loadError(what, cause);
  }
}

/** Tries the GPU first and falls back to the CPU. */
async function withFallback<T>(preferred: Delegate, create: (delegate: Delegate) => Promise<T>): Promise<{ made: T; delegate: Delegate }> {
  try {
    return { made: await create(preferred), delegate: preferred };
  } catch (error) {
    if (preferred === 'CPU') throw error;
    console.warn('The GPU could not be used for the model; using the CPU.', error);
    return { made: await create('CPU'), delegate: 'CPU' };
  }
}

/** @param base prefix for the static files, '' when they are served from the site's root. */
export async function createPoseModel(options: { base?: string; delegate?: Delegate } = {}): Promise<PoseModel> {
  const base = options.base ?? '';
  const { made, delegate } = await loading('pose model', async () => {
    const files = await vision(base);
    return withFallback(options.delegate ?? 'GPU', (d) =>
      PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + MODEL_FILES.pose, delegate: d },
        runningMode: 'VIDEO',
        numPoses: 1,
      }),
    );
  });
  let world: Landmark[] | null = null;
  return {
    delegate,
    detect(video, timestampMs) {
      const result = made.detectForVideo(video, timestampMs);
      world = result.worldLandmarks[0] ?? null;
      return result.landmarks[0] ?? null;
    },
    lastWorld: () => world,
    close: () => made.close(),
  };
}

export async function createFaceModel(options: { base?: string; delegate?: Delegate } = {}): Promise<FaceModel> {
  const base = options.base ?? '';
  const { made, delegate } = await loading('face model', async () => {
    const files = await vision(base);
    return withFallback(options.delegate ?? 'GPU', (d) =>
      FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + MODEL_FILES.face, delegate: d },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
      }),
    );
  });
  return {
    delegate,
    detect(video, timestampMs) {
      const matrix = made.detectForVideo(video, timestampMs).facialTransformationMatrixes[0];
      return matrix ? { matrix: matrix.data } : null;
    },
    close: () => made.close(),
  };
}
