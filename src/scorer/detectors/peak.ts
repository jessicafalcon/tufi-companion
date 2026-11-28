// Range: the peak of a frame measure over the rep. A checkpoint asks for it by adding "Peak"
// to the measure's name, for example 'wristRaiseDegPeak'.
import type { Exercise } from '@/contract';
import { FRAME_MEASURES } from '../measures';
import { createSmoother } from '../smooth';
import type { Detector } from './types';

const SUFFIX = 'Peak';

const wanted = (exercise: Exercise) =>
  exercise.checkpoints
    .map((checkpoint) => checkpoint.measure)
    .filter((name) => name.endsWith(SUFFIX) && FRAME_MEASURES[name.slice(0, -SUFFIX.length)] !== undefined);

export const peakDetector: Detector = {
  provides: (measure, exercise) => wanted(exercise).includes(measure),

  create(exercise, settings) {
    const tracked = [...new Set(wanted(exercise))].map((name) => ({
      name,
      measure: FRAME_MEASURES[name.slice(0, -SUFFIX.length)],
      smoother: createSmoother(settings.smoothingMs),
      peak: null as number | null,
      now: null as number | null,
    }));

    return {
      // Not required: the hands may be out of the picture at rest. The peak is taken over the
      // frames where the points are seen, and the measurement is left out if there were none.
      required: [],
      repBegin() {
        for (const item of tracked) item.peak = null;
      },
      frame(sample, inRep) {
        for (const item of tracked) {
          if (!sample.visible(item.measure.needs) || (item.measure.needsHead && !sample.head)) {
            item.smoother.reset();
            item.now = null;
            continue;
          }
          const value = item.smoother.push(sample.t, item.measure.compute(sample.landmarks, sample.aspect, sample.head));
          item.now = value;
          if (inRep) item.peak = item.peak === null ? value : Math.max(item.peak, value);
        }
      },
      peakingNow() {
        const out: Record<string, number> = {};
        for (const item of tracked) if (item.now !== null) out[item.name] = item.now;
        return out;
      },
      repEnd() {
        const out: Record<string, number> = {};
        for (const item of tracked) if (item.peak !== null) out[item.name] = item.peak;
        return out;
      },
    };
  },
};
