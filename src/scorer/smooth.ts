// Moving average over the values of the last `windowMs` milliseconds. Pure.
// The window is a time, not a number of frames, so it behaves the same at 15 and at 30 frames a second.

export type Smoother = {
  /** Add a value seen at time `t`; returns the mean of the values still inside the window. */
  push(t: number, value: number): number;
  reset(): void;
};

export function createSmoother(windowMs: number): Smoother {
  let samples: { t: number; value: number }[] = [];
  return {
    push(t, value) {
      samples.push({ t, value });
      samples = samples.filter((s) => t - s.t <= windowMs);
      return samples.reduce((sum, s) => sum + s.value, 0) / samples.length;
    },
    reset() {
      samples = [];
    },
  };
}
