// Skeleton overlay: lines and dots drawn on a canvas that sits exactly over the video.
// Only the upper body is drawn. The canvas is mirrored together with the video by the page's CSS.
import { POSE, type Landmark } from '../types';

const BONES: readonly [number, number][] = [
  [POSE.leftEar, POSE.rightEar],
  [POSE.leftShoulder, POSE.rightShoulder],
  [POSE.leftShoulder, POSE.leftElbow],
  [POSE.leftElbow, POSE.leftWrist],
  [POSE.rightShoulder, POSE.rightElbow],
  [POSE.rightElbow, POSE.rightWrist],
  [POSE.leftShoulder, POSE.leftHip],
  [POSE.rightShoulder, POSE.rightHip],
  [POSE.leftHip, POSE.rightHip],
];

const JOINTS: readonly number[] = [...new Set(BONES.flat())];

export type OverlayStyle = {
  /** Colour of the points the exercise needs. */
  accent: string;
  /** Points to draw in the accent colour. */
  highlight: readonly number[];
  minVisibility: number;
};

export function createOverlay(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw on a canvas.');

  return {
    /** Match the canvas to the video's size so the normalised points line up. */
    resize(width: number, height: number) {
      if (width > 0 && canvas.width !== width) canvas.width = width;
      if (height > 0 && canvas.height !== height) canvas.height = height;
    },

    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },

    draw(landmarks: Landmark[] | null, style: OverlayStyle) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!landmarks) return;
      const scale = Math.max(canvas.width, canvas.height) / 640;
      const seen = (i: number) => (landmarks[i]?.visibility ?? 1) >= style.minVisibility;
      const x = (i: number) => landmarks[i].x * canvas.width;
      const y = (i: number) => landmarks[i].y * canvas.height;

      ctx.lineCap = 'round';
      ctx.lineWidth = 3 * scale;
      for (const [a, b] of BONES) {
        if (!landmarks[a] || !landmarks[b]) continue;
        const solid = seen(a) && seen(b);
        ctx.strokeStyle = solid ? 'rgba(255, 255, 255, 0.9)' : 'rgba(160, 166, 176, 0.7)';
        ctx.setLineDash(solid ? [] : [6 * scale, 8 * scale]);
        ctx.beginPath();
        ctx.moveTo(x(a), y(a));
        ctx.lineTo(x(b), y(b));
        ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const i of JOINTS) {
        if (!landmarks[i] || !seen(i)) continue;
        ctx.fillStyle = style.highlight.includes(i) ? style.accent : '#ffffff';
        ctx.beginPath();
        ctx.arc(x(i), y(i), 5 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

export type Overlay = ReturnType<typeof createOverlay>;
