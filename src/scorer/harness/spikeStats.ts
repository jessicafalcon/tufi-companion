// The arithmetic of the 3.0 spike, kept apart from the page so it is tested. Pure.

export type TiltReading = {
  t: number;
  /** Face Landmarker: tilt, turn and nod in degrees. Null when no face was found. */
  face: { tilt: number; turn: number; nod: number } | null;
  /** Pose model: the tilt of the line between the ears. Null when an ear was not seen. */
  ear: number | null;
};

export type Spread = { n: number; mean: number; sd: number; min: number; max: number };

export function spread(values: readonly number[]): Spread | null {
  if (values.length === 0) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  return { n: values.length, mean, sd, min: Math.min(...values), max: Math.max(...values) };
}

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

/** Pearson correlation. Null when it cannot be computed. -1 means the two read the same movement with opposite signs. */
export function correlation(a: readonly number[], b: readonly number[]): number | null {
  const sa = spread(a);
  const sb = spread(b);
  if (!sa || !sb || a.length !== b.length || sa.sd === 0 || sb.sd === 0) return null;
  const cov = a.reduce((sum, x, i) => sum + (x - sa.mean) * (b[i] - sb.mean), 0) / a.length;
  return cov / (sa.sd * sb.sd);
}

export type RateResult = { name: string; frames: number; seconds: number; fps: number; medianMs: number | null; p95Ms: number | null };

/** The frame rate of one phase, from the time each frame's model call took. */
export function rate(name: string, inferenceMs: readonly number[], seconds: number): RateResult {
  return {
    name,
    frames: inferenceMs.length,
    seconds,
    fps: seconds > 0 ? inferenceMs.length / seconds : 0,
    medianMs: percentile(inferenceMs, 50),
    p95Ms: percentile(inferenceMs, 95),
  };
}

export type HoldResult = {
  name: string;
  face: Spread | null;
  ear: Spread | null;
  turn: Spread | null;
  nod: Spread | null;
  faceLostPct: number;
  earLostPct: number;
};

/** How steady each reading was while the head was held still. Only readings at or after `fromT` count. */
export function hold(name: string, readings: readonly TiltReading[], fromT: number): HoldResult {
  const used = readings.filter((r) => r.t >= fromT);
  const faces = used.flatMap((r) => (r.face ? [r.face] : []));
  const ears = used.flatMap((r) => (r.ear !== null ? [r.ear] : []));
  const lost = (kept: number) => (used.length === 0 ? 100 : (100 * (used.length - kept)) / used.length);
  return {
    name,
    face: spread(faces.map((f) => f.tilt)),
    ear: spread(ears),
    turn: spread(faces.map((f) => f.turn)),
    nod: spread(faces.map((f) => f.nod)),
    faceLostPct: lost(faces.length),
    earLostPct: lost(ears.length),
  };
}

export type SweepResult = {
  face: Spread | null;
  ear: Spread | null;
  /** Between the two readings, over the frames that have both. */
  correlation: number | null;
  /** Mean difference between the sizes of the two readings, in degrees. */
  meanAbsDifference: number | null;
  faceLostPct: number;
  earLostPct: number;
};

/** How the two readings compare while the head tilts slowly from side to side. */
export function sweep(readings: readonly TiltReading[]): SweepResult {
  const both = readings.flatMap((r) => (r.face && r.ear !== null ? [{ face: r.face.tilt, ear: r.ear }] : []));
  const base = hold('sweep', readings, -Infinity);
  return {
    face: base.face,
    ear: base.ear,
    correlation: correlation(
      both.map((b) => b.face),
      both.map((b) => b.ear),
    ),
    meanAbsDifference: both.length === 0 ? null : both.reduce((sum, b) => sum + Math.abs(Math.abs(b.face) - Math.abs(b.ear)), 0) / both.length,
    faceLostPct: base.faceLostPct,
    earLostPct: base.earLostPct,
  };
}

const n1 = (value: number | null | undefined) => (value === null || value === undefined ? 'n/a' : value.toFixed(1));
const n2 = (value: number | null | undefined) => (value === null || value === undefined ? 'n/a' : value.toFixed(2));

export type SpikeReport = {
  when: string;
  browser: string;
  camera: string;
  delegates: string;
  source: 'camera' | 'clip';
  rates: RateResult[];
  holds: HoldResult[];
  sweep: SweepResult | null;
};

/** The short text block that is pasted back into the build log. */
export function formatReport(report: SpikeReport): string {
  const lines = [
    'TUFI SPIKE 3.0 RESULTS',
    `when: ${report.when}`,
    `source: ${report.source}${report.source === 'clip' ? ' (a recorded clip, NOT a person at the camera)' : ''}`,
    `camera: ${report.camera}`,
    `models run on: ${report.delegates}`,
    `browser: ${report.browser}`,
    '',
    'FRAME RATE (frames per second reached; time per frame for the model call, median / 95th percentile)',
    ...report.rates.map((r) => `  ${r.name.padEnd(14)} ${n1(r.fps).padStart(5)} fps   ${n1(r.medianMs)} / ${n1(r.p95Ms)} ms   (${r.frames} frames in ${n1(r.seconds)} s)`),
    '',
    'HEAD TILT, HELD STILL (degrees: mean, then sd = how much it jitters; lost = share of frames with no reading)',
    ...report.holds.flatMap((h) => [
      `  ${h.name}`,
      `    (a) face model  mean ${n1(h.face?.mean).padStart(6)}  sd ${n2(h.face?.sd)}  lost ${n1(h.faceLostPct)}%`,
      `    (b) ear line    mean ${n1(h.ear?.mean).padStart(6)}  sd ${n2(h.ear?.sd)}  lost ${n1(h.earLostPct)}%`,
      `    face model turn sd ${n2(h.turn?.sd)}  nod sd ${n2(h.nod?.sd)}`,
    ]),
  ];
  if (report.sweep) {
    const s = report.sweep;
    lines.push(
      '',
      'HEAD TILT, SLOWLY SIDE TO SIDE',
      `    (a) face model  from ${n1(s.face?.min)} to ${n1(s.face?.max)}  lost ${n1(s.faceLostPct)}%`,
      `    (b) ear line    from ${n1(s.ear?.min)} to ${n1(s.ear?.max)}  lost ${n1(s.earLostPct)}%`,
      `    agreement: correlation ${n2(s.correlation)}  mean difference in size ${n1(s.meanAbsDifference)} degrees`,
    );
  }
  return lines.join('\n');
}
