// A cue shows during the rep, as soon as a fault is seen that the rep can no longer end without
// (D-317). On made-up points; nobody was at the camera for any of this.
import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/contract';
import { judgeRep } from '@/domain/judge';
import { exerciseById } from './exercises';
import { createSession } from './session';
import { SETTINGS, type ScorerSettings } from './settings';
import { run, testIds } from './testing/fixtures';
import { movement, pull, raise, startHold, tilt, HANDS_FRONT, type Segment } from './testing/synthetic';
import type { Frame } from './types';

const lateralRaise = exerciseById('shoulder-band-lateral-raise');
const pullApart = exerciseById('shoulder-band-pull-apart');
const sideTilt = exerciseById('neck-side-tilt');

const SHOULDERS_LOW = 'Keep your shoulders low: only your head moves.';
const shrugCue = lateralRaise.checkpoints.find((c) => c.id === 'shrug')!.cue.text;
const rangeCue = lateralRaise.checkpoints.find((c) => c.id === 'range')!.cue.text;

/** The settings with the wait before a cue shows changed. Infinity is the scorer as it was before D-317. */
const waiting = (liveCueAfterMs: number): ScorerSettings => ({ ...SETTINGS, liveCueAfterMs });

/** Movements with every kind of rep in them: clean, each fault alone, and faults together. */
const MIXED: [string, Exercise, Frame[]][] = [
  ['lateral raise', lateralRaise, movement([startHold(), ...raise(), ...raise({ shrug: 0.6 }), ...raise({ peakDeg: 120 }), ...raise({ downMs: 200 }), ...raise({ shrug: 0.6, peakDeg: 120, downMs: 200 }), ...raise()])],
  ['lateral raise at 15 frames a second', lateralRaise, movement([startHold(), ...raise(), ...raise({ shrug: 0.6 }), ...raise()], { fps: 15 })],
  ['pull-apart', pullApart, movement([startHold(), ...pull(), ...pull({ shrug: 0.6 }), ...pull({ outMs: 300, holdMs: 100, backMs: 300 }), ...pull()], { from: HANDS_FRONT })],
  [
    'side tilt',
    sideTilt,
    movement([
      startHold(),
      ...tilt({ toDeg: 35 }),
      ...tilt({ toDeg: -35, lift: { side: 'same', by: 0.2 } }),
      ...tilt({ toDeg: 35, lift: { side: 'opposite', by: 0.2 } }),
      ...tilt({ toDeg: -35, holdMs: 500 }),
      ...tilt({ toDeg: 35, holdMs: 500, lift: { side: 'same', by: 0.2 } }),
      ...tilt({ toDeg: -35 }),
    ]),
  ],
];

describe('the setting', () => {
  it('is 250 ms, longer than the smoothing window', () => {
    expect(SETTINGS.liveCueAfterMs).toBe(250);
    expect(SETTINGS.liveCueAfterMs).toBeGreaterThan(SETTINGS.smoothingMs);
    expect(SETTINGS.version).toBe('scorer-settings-10');
  });
});

describe('a side tilt with a lifted shoulder', () => {
  it.each(['same', 'opposite'] as const)('shows the cue during the hold, before the head comes back (%s-side shoulder)', (side) => {
    // Starting position 1.5 s, a clean tilt (8.5 s), then the lifted one: over in 1 s, held 5 s, back in 1 s.
    const frames = movement([startHold(), ...tilt({ toDeg: 35 }), ...tilt({ toDeg: 35, lift: { side, by: 0.2 } }), ...tilt({ toDeg: 35 })]);
    const { steps, reps, cues, liveCues } = run(sideTilt, frames);

    expect(liveCues).toHaveLength(1);
    const [live] = liveCues;
    expect(live.text).toBe(SHOULDERS_LOW);
    expect(live.checkpointId).toBe(`shoulder-lift-${side}-side`);

    const liftedTiltStarts = 1500 + 8500;
    const headStartsBack = liftedTiltStarts + 1000 + 5000;
    const shown = steps.find((step) => step.liveCue)!;
    // The head was still over, well past the enter level of 20 degrees, and the rep was not finished.
    expect(shown.signal).toBeGreaterThan(30);
    expect(shown.repActive).toBe(true);
    expect(shown.rep).toBeNull();
    expect(shown.counted).toBe(1);
    expect(live.t).toBeGreaterThan(liftedTiltStarts);
    // Within the first two seconds of the tilt: more than four seconds before the head starts back.
    expect(live.t).toBeLessThan(liftedTiltStarts + 2000);
    expect(headStartsBack - live.t).toBeGreaterThan(4000);

    // The rep that ends is what it always was: counted, with its fault, not meeting the form.
    expect(reps.map((rep) => rep.metForm)).toEqual([true, false, true]);
    expect(reps[1].faults.map((fault) => fault.checkpointId)).toEqual([`shoulder-lift-${side}-side`]);
    expect(cues).toEqual([null, SHOULDERS_LOW, null]);
    const ended = steps.find((step) => step.rep?.repIndex === 1)!;
    expect(ended.t - live.t).toBeGreaterThan(5000);
  });
});

describe('a shrugged lateral raise', () => {
  it('shows the cue before the arms come down', () => {
    // Up in 1 s, held 0.4 s, down in 1.5 s. The second raise is shrugged.
    const frames = movement([startHold(), ...raise(), ...raise({ shrug: 0.6 }), ...raise()]);
    const { steps, reps, cues, liveCues } = run(lateralRaise, frames);

    expect(liveCues.map((cue) => [cue.checkpointId, cue.text])).toEqual([['shrug', shrugCue]]);
    const shruggedStarts = 1500 + 3600;
    const armsStartDown = shruggedStarts + 1000 + 400;
    expect(liveCues[0].t).toBeGreaterThan(shruggedStarts);
    expect(liveCues[0].t).toBeLessThan(armsStartDown);
    const shown = steps.find((step) => step.liveCue)!;
    expect(shown.repActive).toBe(true);
    expect(shown.rep).toBeNull();

    expect(reps.map((rep) => rep.faults.map((fault) => fault.checkpointId))).toEqual([[], ['shrug'], []]);
    expect(cues).toEqual([null, shrugCue, null]);
  });

  it('does the same at 15 frames a second', () => {
    const { liveCues } = run(lateralRaise, movement([startHold(), ...raise(), ...raise({ shrug: 0.6 }), ...raise()], { fps: 15 }));
    expect(liveCues.map((cue) => cue.checkpointId)).toEqual(['shrug']);
    expect(liveCues[0].t).toBeLessThan(1500 + 3600 + 1400);
  });
});

describe('a shrugged pull-apart', () => {
  it('shows the cue before the hands come back', () => {
    const frames = movement([startHold(), ...pull(), ...pull({ shrug: 0.6 }), ...pull()], { from: HANDS_FRONT });
    const { reps, liveCues } = run(pullApart, frames);
    expect(liveCues.map((cue) => cue.checkpointId)).toEqual(['shrug']);
    // Out in 1 s, held 1.3 s: the hands start back 2.3 s into the second pull, which starts at 1.5 + 4 s.
    expect(liveCues[0].t).toBeLessThan(1500 + 4000 + 2300);
    expect(reps[1].faults.map((fault) => fault.checkpointId)).toContain('shrug');
  });
});

describe('clean reps', () => {
  it.each([
    ['lateral raise', lateralRaise, movement([startHold(), ...Array.from({ length: 6 }, () => raise()).flat()])],
    ['pull-apart', pullApart, movement([startHold(), ...Array.from({ length: 6 }, () => pull()).flat()], { from: HANDS_FRONT })],
    ['side tilt', sideTilt, movement([startHold(), ...[35, -35, 35, -35, 35, -35].flatMap((toDeg) => tilt({ toDeg }))])],
  ] as const)('show nothing during the rep: %s', (_name, exercise, frames) => {
    const { reps, liveCues } = run(exercise, frames);
    expect(reps).toHaveLength(6);
    expect(liveCues).toEqual([]);
  });
});

describe('a fault that is only known when the rep ends', () => {
  it('a short hold shows nothing during the tilt, and its cue when the head is back', () => {
    const { reps, cues, liveCues } = run(sideTilt, movement([startHold(), ...tilt({ toDeg: 35, holdMs: 500 })]));
    expect(liveCues).toEqual([]);
    expect(reps[0].faults.map((fault) => fault.checkpointId)).toEqual(['hold']);
    expect(cues).toEqual(['Stay in the tilt a little longer.']);
  });

  it('arms dropped fast show nothing during the raise, and the tempo cue after', () => {
    const { reps, liveCues } = run(lateralRaise, movement([startHold(), ...raise({ downMs: 200 })]));
    expect(liveCues).toEqual([]);
    expect(reps[0].faults.map((fault) => fault.checkpointId)).toEqual(['tempo']);
  });
});

describe('one noisy frame over the line', () => {
  // A clean tilt, with the right shoulder point one whole shoulder width too high on a single frame of the hold.
  const noisy = () => {
    const frames = movement([startHold(), ...tilt({ toDeg: 35 })]);
    const index = frames.findIndex((frame) => frame.t >= 1500 + 3000);
    const wild = movement([{ ms: 40, to: {} }], { from: { faceTiltDeg: 35, liftRight: 1 }, startT: frames[index].t })[0];
    frames[index] = wild;
    return frames;
  };

  it('shows nothing during the rep', () => {
    const { steps, liveCues } = run(sideTilt, noisy());
    expect(liveCues).toEqual([]);
    // It did read past the same-side line of 0.045 while that frame was inside the smoothing window, for under 250 ms.
    const past = steps.filter((step) => (step.live.shoulderLiftRight ?? 0) > 0.045 && step.repActive);
    expect(past.length).toBeGreaterThan(1);
    expect(past[past.length - 1].t - past[0].t).toBeLessThan(SETTINGS.liveCueAfterMs);
  });

  it('would show at once without the wait, which is what the setting is for', () => {
    expect(run(sideTilt, noisy(), waiting(0)).liveCues).toHaveLength(1);
  });

  it('leaves the finished rep judged as before: its peak holds that frame, so the rep carries the fault', () => {
    const now = run(sideTilt, noisy());
    const before = run(sideTilt, noisy(), waiting(Infinity));
    expect(now.reps).toEqual(before.reps);
    expect(now.reps[0].faults.map((fault) => fault.checkpointId)).toEqual(['shoulder-lift-same-side']);
  });

  it('a frame that could not be read starts the wait again', () => {
    // A quick raise with a shrug at the top: past the shrug's line for a little over 250 ms.
    const frames = movement([startHold(), { ms: 400, to: { armDeg: 85, shrug: 0.6 } }, { ms: 400, to: { armDeg: 8, shrug: 0 } }, { ms: 700, to: {} }]);
    const whole = run(lateralRaise, frames);
    expect(whole.liveCues.map((cue) => cue.checkpointId)).toEqual(['shrug']);

    const past = whole.steps.filter((step) => step.repActive && (step.live.shrugRatio ?? 0) > 0.25);
    const [from, to] = [past[0].t, past[past.length - 1].t];
    expect(to - from).toBeLessThan(2 * SETTINGS.liveCueAfterMs);
    // The person is not seen on one frame in the middle of that: under 250 ms is left on either side.
    const middle = past[Math.floor(past.length / 2)].t;
    const { reps, liveCues, discarded } = run(lateralRaise, frames.map((frame) => (frame.t === middle ? { ...frame, landmarks: null } : frame)));
    expect(liveCues).toEqual([]);
    expect(discarded).toEqual([]);
    expect(reps[0].faults.map((fault) => fault.checkpointId)).toContain('shrug');
  });
});

describe('the finished rep', () => {
  it.each(MIXED)('is identical to what it was before, and so is the cue after it: %s', (_name, exercise, frames) => {
    const now = run(exercise, frames);
    const before = run(exercise, frames, waiting(Infinity));
    expect(before.liveCues).toEqual([]);
    expect(now.reps.length).toBeGreaterThanOrEqual(3);
    expect(now.reps).toEqual(before.reps);
    expect(now.cues).toEqual(before.cues);
    expect(now.discarded).toEqual(before.discarded);
    expect(now.steps.map((step) => [step.status, step.counted, step.repActive])).toEqual(before.steps.map((step) => [step.status, step.counted, step.repActive]));
  });

  it.each(MIXED)('agrees with what was seen during it, for every upper limit: %s', (_name, exercise, frames) => {
    // With no wait at all, the most a rep can show while it is in progress.
    for (const settings of [SETTINGS, waiting(0)]) {
      const pipelineRun = run(exercise, frames, settings);
      const upper = exercise.checkpoints.filter((checkpoint) => checkpoint.limit === 'max');
      let seen: string[] = [];
      const perRep: { seen: string[]; final: string[] }[] = [];
      for (const step of pipelineRun.steps) {
        if (step.liveCue) seen.push(step.liveCue.checkpointId);
        if (step.rep) {
          // The finished rep's faults are the shared judge's, on its stored measurements.
          expect(step.rep.faults).toEqual(judgeRep(step.rep.measurements, exercise).faults);
          const final = step.rep.faults.map((fault) => fault.checkpointId).filter((id) => upper.some((checkpoint) => checkpoint.id === id));
          perRep.push({ seen, final });
          seen = [];
        }
      }
      for (const rep of perRep) {
        // Nothing was shown during a rep that the finished rep does not carry.
        for (const id of rep.seen) expect(rep.final).toContain(id);
        // And a rep with an upper limit broken showed a cue for one of them before it ended.
        if (rep.final.length > 0) expect(rep.seen.length).toBeGreaterThan(0);
        if (rep.final.length === 0) expect(rep.seen).toEqual([]);
      }
    }
  });
});

describe('one cue at a time, by priority', () => {
  const twoFaults = (first: 'range' | 'shrug'): Segment[] => [
    startHold(),
    // Up, the first fault with it; then the second one while the arms stay up; then down.
    { ms: 1000, to: first === 'range' ? { armDeg: 120 } : { armDeg: 85, shrug: 0.6 } },
    { ms: 600, to: {} },
    { ms: 600, to: first === 'range' ? { shrug: 0.6 } : { armDeg: 120 } },
    { ms: 600, to: {} },
    { ms: 1500, to: { armDeg: 8, shrug: 0 } },
    { ms: 700, to: {} },
  ];

  it('a more important fault seen later in the rep replaces the cue', () => {
    const { liveCues, cues, reps } = run(lateralRaise, movement(twoFaults('range')));
    expect(liveCues.map((cue) => cue.text)).toEqual([rangeCue, shrugCue]);
    expect(reps[0].faults.map((fault) => fault.checkpointId)).toEqual(['shrug', 'range']);
    expect(cues).toEqual([shrugCue]);
  });

  it('a less important fault seen later does not', () => {
    const { liveCues, cues } = run(lateralRaise, movement(twoFaults('shrug')));
    expect(liveCues.map((cue) => cue.text)).toEqual([shrugCue]);
    expect(cues).toEqual([shrugCue]);
  });

  it('a more important fault found when the rep ends replaces the cue shown during it', () => {
    // The side tilt with the hold made the most important row: a lifted shoulder and a short hold.
    const holdFirst: Exercise = { ...sideTilt, checkpoints: sideTilt.checkpoints.map((c) => ({ ...c, priority: c.id === 'hold' ? 1 : 2 })) };
    const { liveCues, cues } = run(holdFirst, movement([startHold(), ...tilt({ toDeg: 35, holdMs: 500, lift: { side: 'same', by: 0.2 } })]));
    expect(liveCues.map((cue) => cue.text)).toEqual([SHOULDERS_LOW]);
    expect(cues).toEqual(['Stay in the tilt a little longer.']);
  });
});

describe('what the session screen receives', () => {
  const calls = (exercise: Exercise, frames: Frame[]) => {
    const seen: string[] = [];
    const session = createSession(
      exercise,
      {
        status: () => {},
        rep: (rep) => seen.push(`rep ${rep.repIndex} ${rep.metForm ? 'met' : 'not met'}`),
        cue: (cue) => seen.push(cue ? `cue ${cue.checkpointId}` : 'cue cleared'),
      },
      { newId: testIds() },
    );
    for (const frame of frames) session.frame(frame);
    return seen;
  };

  it('the cue, then the rep, then the same cue again: the rep ending does not clear it; the next tilt beginning does (D-322)', () => {
    const frames = movement([startHold(), ...tilt({ toDeg: 35 }), ...tilt({ toDeg: -35, lift: { side: 'opposite', by: 0.2 } }), ...tilt({ toDeg: 35 })]);
    expect(calls(sideTilt, frames)).toEqual([
      'rep 0 met',
      'cue cleared',
      'cue shoulder-lift-opposite-side',
      'rep 1 not met',
      'cue shoulder-lift-opposite-side',
      // The cue has been up since early in the faulted tilt's hold, longer than the minimum time: it goes as the next tilt begins.
      'cue cleared',
      'rep 2 met',
      'cue cleared',
    ]);
  });

  it('a rep with a lifted shoulder and a short hold keeps the shoulder cue: the hold is less important', () => {
    const frames = movement([startHold(), ...tilt({ toDeg: 35, holdMs: 500, lift: { side: 'same', by: 0.2 } })]);
    expect(calls(sideTilt, frames)).toEqual(['cue shoulder-lift-same-side', 'rep 0 not met', 'cue shoulder-lift-same-side']);
  });
});
