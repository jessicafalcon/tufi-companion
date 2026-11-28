import { describe, expect, it } from 'vitest';
import { allVisible, FRAME_MEASURES, frameMeasure, headAnglesFromMatrix, UnknownMeasureError } from './measures';
import { createSmoother } from './smooth';
import { seatedPose, SYNTHETIC_ASPECT } from './testing/synthetic';
import { createFpsMeter, createTimestamps } from './timing';
import { POSE } from './types';

const measure = (name: string, pose: Parameters<typeof seatedPose>[0], aspect = SYNTHETIC_ASPECT) =>
  FRAME_MEASURES[name].compute(seatedPose(pose, aspect), aspect);

describe('frame measures', () => {
  it('reads the arm raise as degrees away from hanging', () => {
    expect(measure('armRaiseDeg', { armDeg: 0 })).toBeCloseTo(0, 5);
    expect(measure('armRaiseDeg', { armDeg: 45 })).toBeCloseTo(45, 5);
    expect(measure('armRaiseDeg', { armDeg: 90 })).toBeCloseTo(90, 5);
    expect(measure('armRaiseDeg', { armDeg: 120 })).toBeCloseTo(120, 5);
  });

  it('does not depend on the shape of the image', () => {
    expect(measure('armRaiseDeg', { armDeg: 60 }, 4 / 3)).toBeCloseTo(60, 5);
    expect(measure('armRaiseDeg', { armDeg: 60 }, 1)).toBeCloseTo(60, 5);
  });

  it('reads the upper arm, so a bent elbow does not change the arm raise', () => {
    expect(measure('armRaiseDeg', { armDeg: 80, elbowBendDeg: -40 })).toBeCloseTo(80, 5);
  });

  it('reads wrist height against the shoulder: 90 is level, more is above', () => {
    expect(measure('wristRaiseDeg', { armDeg: 90 })).toBeCloseTo(90, 5);
    expect(measure('wristRaiseDeg', { armDeg: 110 })).toBeCloseTo(110, 5);
    // Upper arm level, forearm pointing up: the wrist is above the shoulder.
    expect(measure('wristRaiseDeg', { armDeg: 90, elbowBendDeg: 60 })).toBeGreaterThan(100);
  });

  it('reads the distance between the wrists in shoulder widths', () => {
    // Arms straight out to the sides: one shoulder width plus two arms of 1.4 widths.
    expect(measure('wristSpread', { armDeg: 90 })).toBeCloseTo(3.8, 5);
    expect(measure('wristSpread', { armDeg: 0 })).toBeCloseTo(1, 5);
  });

  it('reads head tilt from the line between the ears', () => {
    expect(measure('earLineTiltDeg', { headTiltDeg: 0 })).toBeCloseTo(0, 5);
    expect(measure('earLineTiltDeg', { headTiltDeg: 25 })).toBeCloseTo(25, 5);
    expect(measure('earLineTiltDeg', { headTiltDeg: -25 })).toBeCloseTo(-25, 5);
  });

  it('refuses a measure name it does not have', () => {
    expect(() => frameMeasure('kneeBend', 'rep signal')).toThrow(UnknownMeasureError);
  });

  it('treats a point below the visibility floor as not seen', () => {
    const pose = seatedPose({ wristVisibility: 0.2 });
    expect(allVisible(pose, [POSE.leftShoulder, POSE.leftElbow], 0.5)).toBe(true);
    expect(allVisible(pose, [POSE.leftShoulder, POSE.leftWrist], 0.5)).toBe(false);
  });
});

describe('head angles from the face model matrix', () => {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  // Column-major 4x4 for a rotation of `tilt` about the camera axis, times a scale.
  const tiltMatrix = (deg: number, scale = 1) => {
    const c = Math.cos(rad(deg)) * scale;
    const s = Math.sin(rad(deg)) * scale;
    return [c, s, 0, 0, -s, c, 0, 0, 0, 0, scale, 0, 0, 0, -40, 1];
  };
  const turnMatrix = (deg: number) => {
    const c = Math.cos(rad(deg));
    const s = Math.sin(rad(deg));
    return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, -40, 1];
  };
  const nodMatrix = (deg: number) => {
    const c = Math.cos(rad(deg));
    const s = Math.sin(rad(deg));
    return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, -40, 1];
  };

  it('reads a pure tilt, whatever the scale', () => {
    expect(headAnglesFromMatrix(tiltMatrix(20)).tilt).toBeCloseTo(20, 5);
    expect(headAnglesFromMatrix(tiltMatrix(-35, 7)).tilt).toBeCloseTo(-35, 5);
    expect(headAnglesFromMatrix(tiltMatrix(20)).turn).toBeCloseTo(0, 5);
    expect(headAnglesFromMatrix(tiltMatrix(20)).nod).toBeCloseTo(0, 5);
  });

  it('reads a pure turn and a pure nod', () => {
    expect(headAnglesFromMatrix(turnMatrix(30))).toMatchObject({ tilt: 0 });
    expect(headAnglesFromMatrix(turnMatrix(30)).turn).toBeCloseTo(30, 5);
    expect(headAnglesFromMatrix(nodMatrix(15)).nod).toBeCloseTo(15, 5);
    expect(headAnglesFromMatrix(nodMatrix(15)).tilt).toBeCloseTo(0, 5);
  });
});

describe('smoothing', () => {
  it('averages the values of the last window, by time', () => {
    const smoother = createSmoother(100);
    expect(smoother.push(0, 10)).toBe(10);
    expect(smoother.push(50, 20)).toBe(15);
    expect(smoother.push(100, 30)).toBe(20);
    // The value at t=0 is now older than the window.
    expect(smoother.push(150, 40)).toBe(30);
    smoother.reset();
    expect(smoother.push(160, 7)).toBe(7);
  });
});

describe('timestamps', () => {
  it('are strictly increasing, even when the source repeats or restarts', () => {
    const stamps = createTimestamps();
    const seen = [stamps.next(0), stamps.next(33.3), stamps.next(33.3), stamps.next(20)];
    stamps.startSegment();
    seen.push(stamps.next(0), stamps.next(0), stamps.next(40));
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]);
    expect(seen.every(Number.isInteger)).toBe(true);
  });
});

describe('frame rate', () => {
  it('is measured from the frame times', () => {
    const meter = createFpsMeter(2000);
    expect(meter.current()).toBeNull();
    for (let i = 0; i <= 60; i++) meter.tick(i * 40);
    expect(meter.current()).toBeCloseTo(25, 5);
    expect(meter.overall()).toBeCloseTo(25, 5);
  });
});
