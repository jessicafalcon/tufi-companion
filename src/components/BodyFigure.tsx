// A figure of a body on a plain frame (task 3.8, D-219): filled shapes made from numbers, a faint
// copy behind them, and at most one dashed reference line. There is no image here: SVG ellipses,
// paths and one line, nothing else.
// Coordinates are in units of the frame's HEIGHT, as the scorer's trace gives them (D-323): y from 0
// (top) to 1 (bottom), x from 0 to `width`, the frame's width over its height. The drawing's own
// units are the same, so x and y have one factor, and it is fitted into its box whole: the figure
// is never stretched. The shapes are worked out by the screen that uses this; it only draws them.

export type FigurePoint = readonly [number, number];

/** An oval turned by `angle` degrees about its centre, or a closed path whose corners are rounded by `corner`. */
export type FigureShape =
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; angle: number }
  | { kind: "path"; d: string; corner?: number };

export type FigurePart = { part: string; shape: FigureShape; tinted?: boolean };

/** The part of the frame to show, in the frame's units: x, y of its top left corner, its width and height. */
export type FigureView = { x: number; y: number; width: number; height: number };

/** The camera panel's stick figure (D-071): its lines and its dots, in the figure's units. */
export type FigureSkeleton = { bones: readonly (readonly [FigurePoint, FigurePoint])[]; joints: readonly FigurePoint[] };

// The camera panel draws its lines 3 px wide and its dots with a radius of 5 px, per 640 px of the
// picture's longer side (src/scorer/camera/overlay.ts). Here the longer side is the width shown: the
// whole frame's, or the view's when only part of the frame is shown, so the sizes match the panel's.
const SKELETON_LINE_PER_SIDE = 3 / 640;
const SKELETON_DOT_PER_SIDE = 5 / 640;

/** A dashed reference line, as the reviewer's figure draws it. */
function GuideLine({ line }: { line: readonly [FigurePoint, FigurePoint] }) {
  return <line data-layer="guide" x1={line[0][0]} y1={line[0][1]} x2={line[1][0]} y2={line[1][1]} className="stroke-figure-guide" fill="none" strokeWidth={0.006} strokeDasharray="0.02 0.014" strokeLinecap="round" />;
}

function Shape({ part, tone }: { part: FigurePart; tone: string }) {
  const { shape } = part;
  if (shape.kind === "ellipse") {
    return <ellipse data-part={part.part} data-tinted={part.tinted ? "true" : undefined} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} transform={`rotate(${shape.angle} ${shape.cx} ${shape.cy})`} className={tone} strokeWidth={0} />;
  }
  return <path data-part={part.part} data-tinted={part.tinted ? "true" : undefined} d={shape.d} className={tone} strokeWidth={(shape.corner ?? 0) * 2} strokeLinejoin="round" />;
}

export function BodyFigure({
  width,
  ghost,
  parts,
  guide,
  guides = [],
  skeleton = null,
  mirrored = false,
  view = null,
  label,
  frame = "card",
  testId,
}: {
  /** The frame's width over its height: 16 / 9 for a 16 by 9 camera. */
  width: number;
  /** Drawn faint, behind everything else. Never tinted. */
  ghost: readonly FigurePart[];
  /** The figure, in order: a later part is drawn over an earlier one. */
  parts: readonly FigurePart[];
  /** A dashed reference line over the figure, or none. */
  guide: readonly [FigurePoint, FigurePoint] | null;
  /** More dashed reference lines, drawn like `guide` (the reference animation has one per checkpoint, D-071). */
  guides?: readonly (readonly [FigurePoint, FigurePoint])[];
  /** The camera panel's skeleton over the figure, white lines and dots (D-071), or none. */
  skeleton?: FigureSkeleton | null;
  /** Drawn mirrored, like the member's camera picture: the points stay the camera's, the drawing is flipped (D-071). */
  mirrored?: boolean;
  /** Only this part of the frame, scaled up to fill the box (the reference animation, D-072); the whole frame when none. Given in the camera's coordinates, before any mirroring. */
  view?: FigureView | null;
  label: string;
  /** `card`: white with a border (the reviewer's page); `plain`: on the paper colour, no border (the physician log, D-234); `column`: a card as wide as its column (the session's reference, D-072). */
  frame?: "card" | "plain" | "column";
  testId?: string;
}) {
  const side = view ? Math.max(view.width, view.height) : Math.max(width, 1);
  const skeletonLine = SKELETON_LINE_PER_SIDE * side;
  const skeletonDot = SKELETON_DOT_PER_SIDE * side;
  const look =
    frame === "plain" ? "aspect-video w-full rounded-xl bg-paper" : frame === "column" ? "aspect-video w-full rounded-card border border-border bg-background" : "aspect-video w-full max-w-xl rounded-card border border-border bg-background";
  return (
    <svg data-testid={testId} role="img" aria-label={label} viewBox={view ? `${mirrored ? Math.round((width - view.x - view.width) * 10000) / 10000 : view.x} ${view.y} ${view.width} ${view.height}` : `0 0 ${width} 1`} preserveAspectRatio="xMidYMid meet" className={look}>
      <g data-layer="drawing" transform={mirrored ? `matrix(-1 0 0 1 ${width} 0)` : undefined}>
      <g data-layer="first-frame">
        {ghost.map((part) => (
          <Shape key={part.part} part={{ ...part, tinted: false }} tone="fill-figure-ghost stroke-figure-ghost" />
        ))}
      </g>
      <g data-layer="figure">
        {parts.map((part) => (
          <Shape key={part.part} part={part} tone={part.tinted ? "fill-figure-tint stroke-figure-tint" : "fill-figure-body stroke-figure-body"} />
        ))}
      </g>
      {skeleton ? (
        <g data-layer="skeleton">
          {skeleton.bones.map(([a, b], i) => (
            <line key={`bone-${i}`} data-bone={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="stroke-figure-skeleton" fill="none" strokeWidth={skeletonLine} strokeLinecap="round" />
          ))}
          {skeleton.joints.map((p, i) => (
            <circle key={`joint-${i}`} data-joint={i} cx={p[0]} cy={p[1]} r={skeletonDot} className="fill-figure-joint" />
          ))}
        </g>
      ) : null}
      {guide ? <GuideLine line={guide} /> : null}
      {guides.map((line, i) => (
        <GuideLine key={`guide-${i}`} line={line} />
      ))}
      </g>
    </svg>
  );
}
