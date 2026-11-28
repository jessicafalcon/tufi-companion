// Task 3.0: the page that measures the two models on this laptop. See spike.html.
// It runs a fixed sequence of phases, shows what to do in each, and ends with a text block to
// paste into the build log. The video is only ever handed to the models in this page.
import { frameError } from '../camera/errors';
import { createFaceModel, createPoseModel, type FaceModel, type PoseModel } from '../camera/models';
import { cameraSettings, frameLoop, startCamera, startClip, type StopSource } from '../camera/source';
import { allVisible, FRAME_MEASURES, headAnglesFromMatrix } from '../measures';
import { SETTINGS } from '../settings';
import { createFpsMeter, createTimestamps } from '../timing';
import { formatReport, hold, rate, sweep, type HoldResult, type RateResult, type SpikeReport, type TiltReading } from './spikeStats';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video');
const startButton = $<HTMLButtonElement>('start');
const copyButton = $<HTMLButtonElement>('copy');
const clipInput = $<HTMLInputElement>('clip');
const state = $('state');
const instruction = $('instruction');
const count = $('count');
const results = $('results');
const liveFace = $('live-face');
const liveEar = $('live-ear');
const liveFps = $('live-fps');

const earLine = FRAME_MEASURES.earLineTiltDeg;
const timestamps = createTimestamps();

// A shorter run for checking the page itself: spike.html?quick=1
const quick = new URLSearchParams(location.search).has('quick');
const seconds = (full: number) => (quick ? Math.min(full, 2) : full);

type Phase = { inferenceMs: number[]; readings: TiltReading[]; seconds: number };

/** Runs the chosen models on every frame for a fixed time, with an instruction on screen. */
function phase(text: string, durationS: number, models: { pose?: PoseModel; face?: FaceModel }): Promise<Phase> {
  instruction.hidden = false;
  instruction.textContent = text;
  count.hidden = false;
  const inferenceMs: number[] = [];
  const readings: TiltReading[] = [];
  const fps = createFpsMeter(1000);

  return new Promise((resolve, reject) => {
    let firstMs: number | null = null;
    const stop = frameLoop(video, (ms) => {
      if (video.videoWidth === 0) return;
      firstMs ??= ms;
      const elapsed = (ms - firstMs) / 1000;
      if (elapsed >= durationS) {
        stop();
        resolve({ inferenceMs, readings, seconds: elapsed });
        return;
      }
      const stamp = timestamps.next(ms);
      const before = performance.now();
      const landmarks = models.pose ? models.pose.detect(video, stamp) : null;
      const face = models.face ? models.face.detect(video, stamp) : null;
      inferenceMs.push(performance.now() - before);

      const aspect = video.videoWidth / video.videoHeight;
      const ear = landmarks && allVisible(landmarks, earLine.needs, SETTINGS.minVisibility) ? earLine.compute(landmarks, aspect) : null;
      const angles = face ? headAnglesFromMatrix(face.matrix) : null;
      readings.push({ t: ms - firstMs, face: angles, ear });

      fps.tick(ms);
      count.textContent = String(Math.max(0, Math.ceil(durationS - elapsed)));
      liveFace.textContent = angles ? angles.tilt.toFixed(1) : '–';
      liveEar.textContent = ear !== null ? ear.toFixed(1) : '–';
      liveFps.textContent = fps.current()?.toFixed(0) ?? '–';
    }, { maxFailures: SETTINGS.maxFrameFailures, onFailure: (error) => reject(frameError(error)) });
  });
}

async function measure(clip: Blob | null) {
  startButton.disabled = true;
  copyButton.disabled = true;
  clipInput.disabled = true;
  results.textContent = 'Running…';
  let stopSource: StopSource | null = null;

  try {
    state.textContent = clip ? 'Playing the clip…' : 'Asking for the camera…';
    try {
      stopSource = clip ? await startClip(video, clip, { loop: true }) : await startCamera(video);
    } catch {
      state.textContent = 'The camera could not be used. Allow it for this page and press start again.';
      results.textContent = 'Not run: the camera was refused or is missing.';
      return;
    }

    state.textContent = 'Loading the two models…';
    const pose = await createPoseModel();
    const face = await createFaceModel();
    timestamps.startSegment();
    state.textContent = 'Measuring. Follow the instruction on the picture.';

    // The first calls compile the models for the graphics card and are slow: not measured.
    await phase('Getting ready: sit still, facing the camera', seconds(3), { pose, face });

    const rates: RateResult[] = [];
    const still = 'Sit still, facing the camera';
    const poseAlone = await phase(`${still} (pose model alone)`, seconds(10), { pose });
    rates.push(rate('pose alone', poseAlone.inferenceMs, poseAlone.seconds));
    const faceAlone = await phase(`${still} (face model alone)`, seconds(10), { face });
    rates.push(rate('face alone', faceAlone.inferenceMs, faceAlone.seconds));
    const both = await phase(`${still} (both models)`, seconds(10), { pose, face });
    rates.push(rate('both together', both.inferenceMs, both.seconds));

    // Each hold: the first part is for getting into position, the last 4 seconds are measured.
    const holdS = seconds(7);
    const measuredFrom = quick ? 0 : 3000;
    const holds: HoldResult[] = [];
    const upright = await phase('Head upright. Keep still', seconds(6), { pose, face });
    holds.push(hold('upright', upright.readings, quick ? 0 : 2000));
    const right = await phase('Tilt your RIGHT ear towards your right shoulder, and hold', holdS, { pose, face });
    holds.push(hold('tilted to your right', right.readings, measuredFrom));
    await phase('Back to upright', seconds(3), { pose, face });
    const left = await phase('Tilt your LEFT ear towards your left shoulder, and hold', holdS, { pose, face });
    holds.push(hold('tilted to your left', left.readings, measuredFrom));
    const sweepPhase = await phase('Now tilt slowly from side to side, shoulders still', seconds(10), { pose, face });

    const camera = cameraSettings(video);
    const report: SpikeReport = {
      when: new Date().toISOString(),
      browser: navigator.userAgent,
      camera: `${camera.width}x${camera.height}${camera.frameRate ? `, the camera reports ${camera.frameRate.toFixed(0)} fps` : ''}`,
      delegates: `pose ${pose.delegate}, face ${face.delegate}${quick ? ' (quick run: short phases, numbers are rough)' : ''}`,
      source: clip ? 'clip' : 'camera',
      rates,
      holds,
      sweep: sweep(sweepPhase.readings),
    };
    results.textContent = formatReport(report);
    copyButton.disabled = false;
    state.textContent = 'Done. Press "Copy results" and paste the block back.';
  } catch (error) {
    results.textContent = `The measurement stopped with an error:\n${error instanceof Error ? error.message : String(error)}`;
    state.textContent = 'Stopped. See the error on the right.';
  } finally {
    stopSource?.();
    instruction.hidden = true;
    count.hidden = true;
    startButton.disabled = false;
    clipInput.disabled = false;
  }
}

startButton.addEventListener('click', () => void measure(null));
clipInput.addEventListener('change', () => {
  const file = clipInput.files?.[0];
  if (file) void measure(file);
});
copyButton.addEventListener('click', async () => {
  const text = results.textContent ?? '';
  try {
    await navigator.clipboard.writeText(text);
    copyButton.textContent = 'Copied';
  } catch {
    // No clipboard permission: select the block so it can be copied by hand.
    const range = document.createRange();
    range.selectNodeContents(results);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    copyButton.textContent = 'Selected: press Cmd+C';
  }
});
