// Tempo: how long each part of a rep took, from the rep signal alone. Shared by every exercise.
//
//   signal
//     peak ─────────╮  top band: within `topBandFraction` of the peak, measured from the exit level
//                ╭──┴──╮
//               ╱       ╲
//   enter ─────╱         ╲
//   exit  ────╱───────────╲────
//             │  │     │  │
//             │  │     │  └ rep ends
//             │  └hold─┘
//             └raise    └lower
//
//   raiseMs  from the start of the rep to first reaching the top band
//   holdMs   from first reaching the top band to last leaving it
//   lowerMs  from last leaving the top band to the end of the rep
//   repMs    the whole rep
import type { Detector, RepSummary } from './types';

export const TEMPO_MEASURES = ['raiseMs', 'holdMs', 'lowerMs', 'repMs'] as const;
export type Tempo = Record<(typeof TEMPO_MEASURES)[number], number>;

/** When the rep first reached its top band and when it last left it. Null for a rep with no frames. */
export function topBand(rep: RepSummary, topBandFraction: number): { first: number; last: number; peak: number } | null {
  if (rep.samples.length === 0) return null;
  const values = rep.samples.map((sample) => sample.signal);
  const peak = rep.rising ? Math.max(...values) : Math.min(...values);
  const level = rep.exit + topBandFraction * (peak - rep.exit);
  const atTop = rep.samples.filter((sample) => (rep.rising ? sample.signal >= level : sample.signal <= level));
  if (atTop.length === 0) return null;
  return { first: atTop[0].t, last: atTop[atTop.length - 1].t, peak };
}

export function tempo(rep: RepSummary, topBandFraction: number): Tempo | null {
  const band = topBand(rep, topBandFraction);
  if (!band) return null;
  const { first, last } = band;
  return {
    raiseMs: Math.round(first - rep.startT),
    holdMs: Math.round(last - first),
    lowerMs: Math.round(rep.endT - last),
    repMs: Math.round(rep.endT - rep.startT),
  };
}

export const tempoDetector: Detector = {
  provides: (measure) => (TEMPO_MEASURES as readonly string[]).includes(measure),
  create: (_exercise, settings) => ({
    required: [],
    repEnd: (rep) => tempo(rep, settings.topBandFraction) ?? {},
  }),
};
