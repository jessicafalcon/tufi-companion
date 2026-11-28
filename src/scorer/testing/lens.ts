// A person holding the band out in front, as a pinhole camera sees them. For tests of what the
// start measure reads at a distance. One body size; not a measurement of any real lens.
import { POSE, POSE_POINT_COUNT, type Landmark } from '../types';

export const SHOULDERS = 0.38; // metres between the shoulders
export const ARM = 0.57; // metres from shoulder to wrist, arm straight

/**
 * A person holding the band out in front, as a pinhole camera sees them.
 * @param distance  metres from the lens to the shoulders
 * @param hands     the hands' separation, in shoulder widths
 * @param below     how far the hands are below the shoulders, in metres (chest height is about 0.12)
 * @param lens      the height of the lens against the shoulders, in metres (negative: the lens is lower)
 */
export function seen(distance: number, { hands = 1, below = 0.12, lens = -0.3 } = {}): Landmark[] {
  const project = (x: number, y: number, z: number): Landmark => ({ x: 0.5 + (0.8 * x) / z, y: 0.5 - (0.8 * y) / z, visibility: 1 });
  const shoulderY = -lens;
  const points: Landmark[] = Array.from({ length: POSE_POINT_COUNT }, () => project(0, shoulderY + 0.2, distance));
  for (const side of [1, -1]) {
    const left = side === 1;
    points[left ? POSE.leftShoulder : POSE.rightShoulder] = project((side * SHOULDERS) / 2, shoulderY, distance);
    points[left ? POSE.leftWrist : POSE.rightWrist] = project((side * hands * SHOULDERS) / 2, shoulderY - below, distance - ARM);
    points[left ? POSE.leftElbow : POSE.rightElbow] = project((side * (1 + hands) * SHOULDERS) / 4, shoulderY - below / 2, distance - ARM / 2);
  }
  return points;
}
