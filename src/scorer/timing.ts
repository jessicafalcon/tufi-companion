// Time helpers for the frame loop. Pure: the caller passes the time in.

/**
 * The models need strictly increasing whole-millisecond timestamps for as long as they live,
 * while every frame source (camera, clip) counts from its own start. This maps one onto the other.
 */
export function createTimestamps() {
  let last = 0;
  let offset = 0;
  return {
    /** Call when a new frame source starts. */
    startSegment() {
      offset = last + 1000;
    },
    /** @param sourceMs time since the current source started. Returns a timestamp greater than every earlier one. */
    next(sourceMs: number): number {
      const ms = Math.max(last + 1, Math.round(offset + sourceMs));
      last = ms;
      return ms;
    },
  };
}

/** Frames per second over the last `windowMs`, so a poor measurement can be told from a poor rep. */
export function createFpsMeter(windowMs = 2000) {
  let times: number[] = [];
  let first: number | null = null;
  let count = 0;
  let last = 0;
  return {
    tick(t: number) {
      if (first === null) first = t;
      last = t;
      count += 1;
      times.push(t);
      times = times.filter((x) => t - x <= windowMs);
    },
    /** Rate over the window, or null until two frames have been seen. */
    current(): number | null {
      if (times.length < 2) return null;
      const span = times[times.length - 1] - times[0];
      return span > 0 ? ((times.length - 1) * 1000) / span : null;
    },
    /** Rate over everything since the first frame. This is the number stored with the set. */
    overall(): number | null {
      if (first === null || count < 2 || last <= first) return null;
      return ((count - 1) * 1000) / (last - first);
    },
  };
}
