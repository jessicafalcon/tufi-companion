// A cue clears when the next rep begins, after a minimum time (D-322). On made-up points for the
// three exercises; nobody was at the camera for any of this.
import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/contract';
import { exerciseById } from './exercises';
import { createSession } from './session';
import { SETTINGS, type ScorerSettings } from './settings';
import { run, testIds, type Run } from './testing/fixtures';
import { HANDS_FRONT, movement, nobody, pull, raise, startHold, tilt, type PoseParams, type Segment } from './testing/synthetic';
import type { Frame } from './types';

const MIN = SETTINGS.cueMinShowMs;
/** One frame at 30 frames a second, and a little. */
const FRAME = 35;

type Case = {
  exercise: Exercise;
  from?: Partial<PoseParams>;
  clean: () => Segment[];
  /** A rep whose fault is only known when it ends, followed by `restMs` of sitting still. */
  faulted: (restMs?: number) => Segment[];
  faultId: string;
  /** A rep with another fault, one that shows during the rep. */
  other: () => Segment[];
  otherId: string;
};

const CASES: [string, Case][] = [
  [
    'lateral raise',
    {
      exercise: exerciseById('shoulder-band-lateral-raise'),
      clean: () => raise(),
      faulted: (restMs) => raise({ downMs: 200, restMs }),
      faultId: 'tempo',
      other: () => raise({ shrug: 0.6 }),
      otherId: 'shrug',
    },
  ],
  [
    'pull-apart',
    {
      exercise: exerciseById('shoulder-band-pull-apart'),
      from: HANDS_FRONT,
      clean: () => pull(),
      faulted: (restMs) => pull({ outMs: 300, holdMs: 100, backMs: 300, restMs }),
      faultId: 'tempo',
      other: () => pull({ shrug: 0.6 }),
      otherId: 'shrug',
    },
  ],
  [
    'side tilt',
    {
      exercise: exerciseById('neck-side-tilt'),
      clean: () => tilt(),
      faulted: (restMs) => tilt({ holdMs: 500, restMs }),
      faultId: 'hold',
      other: () => tilt({ lift: { side: 'same', by: 0.2 } }),
      otherId: 'shoulder-lift-same-side',
    },
  ],
];

const textOf = (exercise: Exercise, id: string) => exercise.checkpoints.find((c) => c.id === id)!.cue.text;
const play = (c: Case, segments: Segment[], settings: ScorerSettings = SETTINGS) => run(c.exercise, movement([startHold(), ...segments], { from: c.from }), settings);
/** When the first rep with a fault ended. */
const faultEnd = (r: Run) => r.steps.find((s) => s.rep && !s.rep.metForm)!.t;
/** When each rep began: the first frame of it. */
const begins = (r: Run) => r.steps.filter((s, i) => s.repActive && !r.steps[i - 1].repActive).map((s) => s.t);

describe('the setting', () => {
  it('is 4,500 ms: longer than the longest cue takes to say', () => {
    expect(MIN).toBe(4500);
    expect(SETTINGS.version).toBe('scorer-settings-10');
    // The system voices took 1.5 to 3.9 s for these sentences (D-322); the longest has 59 letters.
    const longest = Math.max(...CASES.flatMap(([, c]) => c.exercise.checkpoints.map((checkpoint) => checkpoint.cue.text.length)));
    expect(longest).toBe(59);
  });
});

describe.each(CASES)('%s', (_name, c) => {
  const cue = textOf(c.exercise, c.faultId);

  it('the cue of a faulted rep is still up at the minimum time, though the next rep began before it, and goes when that time is reached', () => {
    const r = play(c, [...c.faulted(), ...c.clean(), ...c.clean()]);
    const t0 = faultEnd(r);
    const nextBegan = begins(r).find((t) => t > t0)!;
    expect(nextBegan - t0).toBeLessThan(MIN);

    const after = r.shown.filter((call) => call.t >= t0);
    expect(after[0]).toEqual({ t: t0, cue });
    // Nothing at the next rep's beginning. The first clear is at the minimum time, to the frame.
    expect(after[1].cue).toBeNull();
    expect(after[1].t - t0).toBeGreaterThanOrEqual(MIN);
    expect(after[1].t - t0).toBeLessThan(MIN + FRAME);
  });

  it('is gone once the next rep has begun after the minimum time: cleared on the frame the rep begins', () => {
    const r = play(c, [...c.faulted(MIN + 1500), ...c.clean()]);
    const t0 = faultEnd(r);
    const nextBegan = begins(r).find((t) => t > t0)!;
    expect(nextBegan - t0).toBeGreaterThan(MIN);

    const after = r.shown.filter((call) => call.t >= t0);
    expect(after.slice(0, 2)).toEqual([
      { t: t0, cue },
      { t: nextBegan, cue: null },
    ]);
    // The clean rep that follows then ends with nothing shown: one more clear, as before.
    expect(after.slice(2).map((call) => call.cue)).toEqual([null]);
  });

  it('is replaced at once by a new fault\'s cue, with no clear in between', () => {
    const r = play(c, [...c.faulted(), ...c.other(), ...c.clean()]);
    const t0 = faultEnd(r);
    const after = r.shown.filter((call) => call.t >= t0);
    const other = textOf(c.exercise, c.otherId);
    expect(after[0]).toEqual({ t: t0, cue });
    expect(after[1].cue).toBe(other);
    expect(after[1].t).toBeLessThan(t0 + MIN);
    expect(r.liveCues[0]).toMatchObject({ t: after[1].t, checkpointId: c.otherId });
    // The rep's end gives the same cue again; its time on screen runs from when it first showed.
    expect(after[2].cue).toBe(other);
    expect(after[3].cue).toBeNull();
    expect(after[3].t - after[1].t).toBeGreaterThanOrEqual(MIN);
    const thirdBegan = begins(r).filter((t) => t > t0)[1];
    expect(after[3].t).toBeGreaterThanOrEqual(thirdBegan);
  });

  it('stays when no next rep comes', () => {
    const r = play(c, [...c.faulted(), { ms: 12000, to: {} }]);
    const t0 = faultEnd(r);
    expect(r.shown.filter((call) => call.t >= t0)).toEqual([{ t: t0, cue }]);
    expect(r.last.t - t0).toBeGreaterThan(2 * MIN);
  });

  it('is cleared at once when counting goes back to waiting for a starting position, inside the minimum time too', () => {
    const moving = movement([startHold(), ...c.faulted(500)], { from: c.from });
    const gone = nobody(4000, { startT: moving[moving.length - 1].t + 1000 / 30 });
    const r = run(c.exercise, [...moving, ...gone]);
    const t0 = faultEnd(r);
    const after = r.shown.filter((call) => call.t >= t0);
    expect(after.map((call) => call.cue)).toEqual([cue, null]);
    expect(after[1].t - t0).toBeLessThan(MIN);
    const cleared = r.steps.find((s) => s.t === after[1].t)!;
    // The frame where the person has been gone for `restartAfterNotVisibleMs`.
    expect(cleared.t - gone[0].t).toBeGreaterThanOrEqual(SETTINGS.restartAfterNotVisibleMs);
    expect(cleared.t - gone[0].t).toBeLessThan(SETTINGS.restartAfterNotVisibleMs + FRAME);
    expect(r.steps.filter((s) => s.t < cleared.t).pop()!.repActive).toBe(false);
  });

  it('the next exercise starts with nothing shown and gets no call before its own first rep ends', () => {
    // The session screen stops the scorer and starts it with the next exercise: a new session.
    // The screen clears its own cue then (sessionRunner); nothing of the old exercise reaches the new one.
    const r = play(c, [...c.clean()]);
    expect(r.shown).toEqual([{ t: r.steps.find((s) => s.rep)!.t, cue: null }]);
  });

  it('the finished reps are the same whatever the minimum time is', () => {
    const segments = [...c.faulted(), ...c.other(), ...c.clean(), ...c.faulted(), ...c.clean()];
    const now = play(c, segments);
    for (const cueMinShowMs of [0, 60000]) {
      const then = play(c, segments, { ...SETTINGS, cueMinShowMs });
      expect(then.reps).toEqual(now.reps);
      expect(then.cues).toEqual(now.cues);
      expect(then.liveCues).toEqual(now.liveCues);
    }
    expect(now.reps.map((rep) => rep.metForm)).toEqual([false, false, true, false, true]);
  });

  it('with no minimum time, the cue goes on the frame the next rep begins', () => {
    const r = play(c, [...c.faulted(), ...c.clean()], { ...SETTINGS, cueMinShowMs: 0 });
    const t0 = faultEnd(r);
    expect(r.shown.filter((call) => call.t >= t0).slice(0, 2)).toEqual([
      { t: t0, cue },
      { t: begins(r).find((t) => t > t0)!, cue: null },
    ]);
  });
});

describe('a clean rep that ends while an earlier cue is inside its minimum time', () => {
  const [, c] = CASES[0];
  const long: ScorerSettings = { ...SETTINGS, cueMinShowMs: 60000 };

  it('does not clear it', () => {
    const r = play(c, [...c.faulted(), ...c.clean()], long);
    const t0 = faultEnd(r);
    expect(r.reps.map((rep) => rep.metForm)).toEqual([false, true]);
    expect(r.shown.filter((call) => call.t >= t0)).toEqual([{ t: t0, cue: textOf(c.exercise, 'tempo') }]);
  });

  it('and a fault seen during the rep after it: a clear and the new cue on the same frame, so the cue is taken as that rep\'s own', () => {
    const r = play(c, [...c.faulted(), ...c.clean(), ...c.other()], long);
    const t0 = faultEnd(r);
    const after = r.shown.filter((call) => call.t >= t0);
    const live = r.liveCues[0];
    expect(after).toEqual([
      { t: t0, cue: textOf(c.exercise, 'tempo') },
      { t: live.t, cue: null },
      { t: live.t, cue: textOf(c.exercise, 'shrug') },
      { t: r.steps.filter((s) => s.rep).pop()!.t, cue: textOf(c.exercise, 'shrug') },
    ]);
  });
});

describe('with a listener that speaks as the session screen\'s voice does', () => {
  /**
   * A stand-in for the session screen's voice (`cueVoice.ts`, which the scorer may not import),
   * with the same rules as that file had on 27 Nov 2026: a cue is said once per rep, so the same
   * cue arriving during a rep and again at its end is said once; the first call after a rep is
   * taken as that rep's own; a different cue replaces the one being said; null stops the voice.
   */
  function standInVoice(heard: { t: number; what: 'cancel' | string }[], clock: () => number) {
    let said: string | null = null;
    let repJustEnded = false;
    return {
      repEnded: () => void (repJustEnded = true),
      cue(cue: { checkpointId: string; text: string } | null) {
        const closesRep = repJustEnded;
        repJustEnded = false;
        if (cue === null) {
          said = null;
          heard.push({ t: clock(), what: 'cancel' });
          return;
        }
        const key = `${cue.checkpointId}\n${cue.text}`;
        const alreadySaid = key === said;
        said = closesRep ? null : key;
        if (alreadySaid) return;
        heard.push({ t: clock(), what: 'cancel' });
        heard.push({ t: clock(), what: cue.text });
      },
    };
  }

  /** The session and the listener joined as the session screen joins them. */
  function listen(exercise: Exercise, frames: Frame[], settings: ScorerSettings = SETTINGS) {
    let now = 0;
    const heard: { t: number; what: 'cancel' | string }[] = [];
    const voice = standInVoice(heard, () => now);
    const session = createSession(
      exercise,
      {
        status: () => {},
        rep: () => voice.repEnded(),
        cue: (cue) => voice.cue(cue),
      },
      { newId: testIds(), settings },
    );
    for (const frame of frames) {
      now = frame.t;
      session.frame(frame);
    }
    const said = heard.filter((h) => h.what !== 'cancel');
    /** For each time the voice was stopped without a new sentence: how long after the last sentence began. */
    const cuts = heard.flatMap((h, i) => {
      if (h.what !== 'cancel' || (heard[i + 1]?.t === h.t && heard[i + 1].what !== 'cancel')) return [];
      const last = said.filter((s) => s.t <= h.t).pop();
      return last ? [h.t - last.t] : [];
    });
    return { said: said.map((s) => s.what), cuts };
  }

  it.each(CASES)('%s: each cue is said once per rep, and the voice is never stopped inside the minimum time', (_name, c) => {
    const segments = [...c.clean(), ...c.faulted(), ...c.clean(), ...c.other(), ...c.other(), ...c.faulted(), ...c.clean(), ...c.clean()];
    const { said, cuts } = listen(c.exercise, movement([startHold(), ...segments], { from: c.from }));
    const [fault, other] = [textOf(c.exercise, c.faultId), textOf(c.exercise, c.otherId)];
    expect(said).toEqual([fault, other, other, fault]);
    expect(cuts.length).toBeGreaterThan(0);
    for (const afterMs of cuts) expect(afterMs).toBeGreaterThanOrEqual(MIN);
  });

  it('a clean rep inside the minimum time, then a fault seen during the next rep: said once, not twice', () => {
    const [, c] = CASES[0];
    const frames = movement([startHold(), ...c.faulted(), ...c.clean(), ...c.other(), ...c.clean()]);
    const { said } = listen(c.exercise, frames, { ...SETTINGS, cueMinShowMs: 60000 });
    expect(said).toEqual([textOf(c.exercise, 'tempo'), textOf(c.exercise, 'shrug')]);
  });
});
