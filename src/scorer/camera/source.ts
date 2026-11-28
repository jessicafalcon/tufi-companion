// Frame sources. Each calls onFrame(ms) once per new video frame, with that frame showing in
// the video element. Everything downstream is the same for the camera and for a recorded clip.

export type StopSource = () => void;

/** Starts the camera. Rejects when the person refuses it or there is none. */
export async function startCamera(video: HTMLVideoElement): Promise<StopSource> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
    audio: false,
  });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  return () => {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };
}

/** Plays a recorded clip in the video element, as a stand-in for the camera. */
export async function startClip(video: HTMLVideoElement, file: Blob, options: { loop?: boolean } = {}): Promise<StopSource> {
  const url = URL.createObjectURL(file);
  video.srcObject = null;
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.loop = options.loop ?? false;
  await video.play();
  return () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };
}

/** What the camera says about itself, for the frame-rate report. */
export function cameraSettings(video: HTMLVideoElement): { width: number; height: number; frameRate: number | null } {
  const stream = video.srcObject instanceof MediaStream ? video.srcObject : null;
  const settings = stream?.getVideoTracks()[0]?.getSettings();
  return { width: video.videoWidth, height: video.videoHeight, frameRate: settings?.frameRate ?? null };
}

export type FrameLoopOptions = {
  /** After this many frames in a row that threw, the loop stops and calls onFailure. */
  maxFailures: number;
  /** The loop gave up. `error` is what the last frame threw. */
  onFailure(error: unknown): void;
  /** How the next frame is asked for, and the clock. Tests pass their own. */
  schedule?: (tick: () => void) => void;
  now?: () => number;
  /** Whether the video has a new frame to read. Tests pass their own. */
  ready?: () => boolean;
};

/**
 * One callback per new frame, timed by the page's clock, until the returned function is called.
 * `onFrame` gets the milliseconds since this loop started.
 *
 * A frame that throws does not stop the loop: the next frame is asked for whatever happens.
 * Only `maxFailures` failures in a row stop it, and then `onFailure` is called, so the page
 * never sits on "Counting" with nothing running.
 */
export function frameLoop(video: HTMLVideoElement, onFrame: (ms: number) => void, options: FrameLoopOptions): StopSource {
  const now = options.now ?? (() => performance.now());
  const started = now();
  let running = true;
  let lastTime = -1;
  let failures = 0;

  const perVideoFrame = options.schedule === undefined && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  const schedule =
    options.schedule ??
    ((tick: () => void) => {
      if (perVideoFrame) video.requestVideoFrameCallback(tick);
      else requestAnimationFrame(tick);
    });
  const ready =
    options.ready ??
    (() => {
      if (video.readyState < 2) return false;
      if (perVideoFrame) return true;
      if (video.currentTime === lastTime) return false;
      lastTime = video.currentTime;
      return true;
    });

  const tick = () => {
    if (!running) return;
    try {
      if (ready()) {
        onFrame(now() - started);
        failures = 0;
      }
    } catch (error) {
      failures += 1;
      if (failures >= options.maxFailures) {
        running = false;
        options.onFailure(error);
        return;
      }
    }
    schedule(tick);
  };
  schedule(tick);
  return () => {
    running = false;
  };
}
