// The one hint on the camera panel: "Sit a little further back" (D-314, wording approved by Jessica).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetLoadedModel, type CameraDeps } from './camera/cameraScorer';
import type { PoseModel } from './camera/models';
import { frameLoop } from './camera/source';
import { exerciseById } from './exercises';
import { createCameraScorerModule } from './index';
import type { StartReading } from './pipeline';
import { SETTINGS } from './settings';
import { seen } from './testing/lens';
import { seatedPose } from './testing/synthetic';
import { createStartHint, PANEL_TEXTS } from './transition';
import { POSE, type Landmark } from './types';

const pullApart = exerciseById('shoulder-band-pull-apart');
const lateralRaise = exerciseById('shoulder-band-lateral-raise');
const HINT = 'Sit a little further back';
const reading = (reason: StartReading['reason']): StartReading => ({ value: 3, reason, detail: reason });

describe('the wording', () => {
  it('is exactly what Jessica approved, kept with the panel\'s other words', () => {
    expect(PANEL_TEXTS.sitFurtherBack).toBe(HINT);
    expect(PANEL_TEXTS.next('Band pull-apart')).toBe('Next: Band pull-apart');
  });
});

describe('when the hint shows', () => {
  it('appears once "too wide" has held for the set time, not before', () => {
    const hint = createStartHint(pullApart, SETTINGS);
    expect(SETTINGS.startHintAfterMs).toBe(1500);
    expect(hint.update(0, reading('above_max'))).toBeNull();
    expect(hint.update(700, reading('above_max'))).toBeNull();
    expect(hint.update(1499, reading('above_max'))).toBeNull();
    expect(hint.update(1500, reading('above_max'))).toBe(HINT);
    expect(hint.update(4000, reading('above_max'))).toBe(HINT);
  });

  it('does not appear for the other reasons, however long they last', () => {
    for (const reason of ['below_min', 'not_met'] as const) {
      const hint = createStartHint(pullApart, SETTINGS);
      for (let t = 0; t <= 10000; t += 100) expect(hint.update(t, reading(reason))).toBeNull();
    }
  });

  it('goes at once when the start is accepted, when the reason changes, or when the frame has no reading', () => {
    for (const next of [reading(null), reading('not_met'), reading('below_min'), null]) {
      const hint = createStartHint(pullApart, SETTINGS);
      hint.update(0, reading('above_max'));
      expect(hint.update(2000, reading('above_max'))).toBe(HINT);
      expect(hint.update(2033, next)).toBeNull();
    }
  });

  it('does not flicker: a person passing through "too wide" on the way into position never sees it, and a break starts the wait again', () => {
    const hint = createStartHint(pullApart, SETTINGS);
    const shown: (string | null)[] = [];
    // Too wide for 1.2 s, accepted for a moment, too wide again for 1.2 s.
    for (let t = 0; t < 1200; t += 33) shown.push(hint.update(t, reading('above_max')));
    shown.push(hint.update(1200, reading(null)));
    for (let t = 1233; t < 2433; t += 33) shown.push(hint.update(t, reading('above_max')));
    expect(shown.every((line) => line === null)).toBe(true);
  });

  it('is only for a start measure that widens with nearness: the pull-apart, not the lateral raise', () => {
    // Over the maximum for the lateral raise means the arms are not down, which sitting back would not help.
    const raiseHint = createStartHint(lateralRaise, SETTINGS);
    for (let t = 0; t <= 5000; t += 100) expect(raiseHint.update(t, reading('above_max'))).toBeNull();
  });
});

describe('on the panel, through the camera scorer', () => {
  const square = { videoWidth: 720, videoHeight: 720 } as HTMLVideoElement;

  function mount(exercise = pullApart) {
    forgetLoadedModel(); // each mount has its own fake model
    let tick: (() => void) | null = null;
    let clock = 0;
    let landmarks: Landmark[] | null = null;
    const model: PoseModel = { delegate: 'CPU', detect: () => landmarks, close() {} };
    const deps: Partial<CameraDeps> = {
      startCamera: async () => () => {},
      loadPose: async () => model,
      frameLoop: (element, onFrame, options) => frameLoop(element, onFrame, { ...options, schedule: (t) => (tick = t), now: () => clock, ready: () => true }),
      after: () => () => {},
    };
    const mounted = createCameraScorerModule({ deps });
    const started = mounted.scorer.start(exercise, { status: () => {}, rep: () => {}, cue: () => {} });
    mounted.__attachForTests(square);
    /** Holds one posture in front of the camera for a time. */
    const hold = (points: Landmark[] | null, ms: number) => {
      for (const end = clock + ms; clock < end; ) {
        clock += 33;
        landmarks = points;
        const run = tick;
        tick = null;
        run?.();
      }
    };
    const html = () => renderToStaticMarkup(<mounted.Panel />);
    return { started, hold, html };
  }

  beforeEach(() => forgetLoadedModel());

  it('too near (0.9 m): no hint for the first second, the hint after a second and a half, in the "next" banner under the bar', async () => {
    const panel = mount();
    await panel.started;
    panel.hold(seen(0.9), 1000);
    expect(panel.html()).toContain('data-start-reason="above_max"');
    expect(panel.html()).not.toContain(HINT);
    panel.hold(seen(0.9), 700);
    const html = panel.html();
    expect(html).toContain(`<div data-testid="camera-hint" role="status"><strong>${HINT}</strong></div>`);
    expect(html.indexOf('camera-hint')).toBeGreaterThan(html.indexOf('camera-next'));
  });

  it('goes as soon as the person has sat back and the start is accepted, and stays away once counting', async () => {
    const panel = mount();
    await panel.started;
    panel.hold(seen(0.9), 2000);
    expect(panel.html()).toContain(HINT);
    panel.hold(seen(1.5), 200); // sat back: the reading is inside the range, the hold has begun
    expect(panel.html()).not.toContain(HINT);
    expect(panel.html()).toContain('camera-next');
    panel.hold(seen(1.5), 1200);
    expect(panel.html()).not.toContain('camera-next');
    expect(panel.html()).not.toContain(HINT);
  });

  it('no hint for hands too close together, hands too low, or a wrist not seen', async () => {
    const lowHands = seen(1.5, { below: 0.6, lens: 0.2 });
    const hidden = seen(1.5).map((p, i) => (i === POSE.leftWrist ? { ...p, visibility: 0.1 } : p));
    for (const [points, reason] of [[seen(2, { hands: 0.2 }), 'below_min'], [lowHands, 'not_met'], [hidden, 'not_met']] as const) {
      const panel = mount();
      await panel.started;
      panel.hold(points, 4000);
      expect(panel.html()).toContain(`data-start-reason="${reason}"`);
      expect(panel.html()).not.toContain('camera-hint');
    }
  });

  it('goes when the person leaves the picture', async () => {
    const panel = mount();
    await panel.started;
    panel.hold(seen(0.9), 2000);
    expect(panel.html()).toContain(HINT);
    panel.hold(null, 700);
    expect(panel.html()).not.toContain(HINT);
    expect(panel.html()).toContain('camera-next');
  });

  it('no hint for the lateral raise when its start reads over the maximum (arms held out)', async () => {
    const panel = mount(lateralRaise);
    await panel.started;
    // A 16:9 figure in a square picture is squeezed, which does not matter here: the arms are up either way.
    panel.hold(seatedPose({ armDeg: 80 }, 1), 4000);
    expect(panel.html()).toContain('data-start-reason="above_max"');
    expect(panel.html()).not.toContain('camera-hint');
  });
});
