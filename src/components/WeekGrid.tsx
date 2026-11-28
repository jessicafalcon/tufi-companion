import type { ReactNode } from "react";
import Link from "next/link";

// A week of days side by side on a vertical time axis (D-051, D-220, restyled in D-236): one SVG, blocks
// placed by numbers, so no element needs a style of its own. It draws what it is given: the screen works
// out each block's place as a share of its day, from 0 (the top of the column) to 1 (its bottom).
// Colours come from src/app/tokens.css. Blocks are drawn in the order given, the suggested slot last: the
// screen puts the hours of lower energy (D-053, D-223) after the free time and before the busy time.
// The suggested and planned blocks are drawn at least MIN_DRAWN high from their true start
// (D-221, D-236), the suggested one taller when it has more lines. A planned slot (D-054, D-225) is left
// out where the suggested slot is drawn over it. A block's words are written inside it, clipped to it.
// The hours outside a day's own window (D-064, D-242) are a block like the others, given first so they lie under everything.
// A block with an `href` is a link: the planned and the "Now" blocks open the session (D-076).

export type WeekGridKind = "offHours" | "busy" | "free" | "lowEnergy" | "planned" | "suggested";

/** `inside`: the block's words, one string per line, written from its top left where they fit. */
export type WeekGridBlock = { key: string; kind: WeekGridKind; top: number; height: number; label: string; inside?: readonly string[]; testId?: string; href?: string };
/** `current`: today's column, whose heading is green. */
export type WeekGridColumn = { key: string; heading: string; current?: boolean; blocks: readonly WeekGridBlock[]; testId?: string };

const fills: Record<WeekGridKind, string> = {
  offHours: "fill-calendar-off-hours",
  busy: "fill-calendar-busy",
  free: "fill-calendar-free",
  lowEnergy: "fill-calendar-low-energy",
  planned: "fill-calendar-planned stroke-calendar-planned-line",
  suggested: "fill-calendar-suggested",
};

const words: Record<WeekGridKind, string> = {
  offHours: "fill-muted",
  busy: "fill-nav font-medium",
  free: "fill-muted",
  lowEnergy: "fill-calendar-low-energy-text",
  planned: "fill-calendar-planned-text font-semibold",
  suggested: "fill-background font-semibold",
};

const swatches: Record<WeekGridKind, string> = {
  offHours: "bg-calendar-off-hours border-calendar-off-hours",
  busy: "bg-calendar-busy border-calendar-busy",
  free: "bg-background border-outline",
  lowEnergy: "bg-calendar-low-energy border-calendar-low-energy",
  planned: "bg-calendar-planned border-calendar-planned-line",
  suggested: "bg-calendar-suggested border-calendar-suggested",
};

// The drawing's own units: about one pixel each at 1280 wide (D-236).
const WIDTH = 888;
const AXIS = 56;
const RIGHT = 12;
const HEADER = 52;
const BODY = 640;
const BOTTOM = 12;
const GAP = 6;
const INSET = 3;

/** The least height a suggested or a planned block is drawn at (D-221, D-225, D-236). */
const MIN_DRAWN = 26;
/** One line of words in a block, and the padding above the first. */
const LINE = 15;
const PAD = 4;

type Range = { from: number; to: number };
const overlaps = (a: Range, b: Range) => a.from < b.to && a.to > b.from;

/** Where a block is drawn: its true top, and its height, grown for a suggested or planned block so its words fit. */
function drawn(block: WeekGridBlock): Range {
  const from = HEADER + block.top * BODY;
  const grown = block.kind === "suggested" || block.kind === "planned";
  const fit = PAD * 2 + LINE * (block.inside?.length ?? 0);
  const height = grown ? Math.max(block.height * BODY, MIN_DRAWN, fit) : block.height * BODY;
  return { from, to: from + height };
}

/** The blocks under the suggested slot, in the order given. A planned slot that the suggested slot would cover is left out (D-225). */
function underSuggested(blocks: readonly WeekGridBlock[]): WeekGridBlock[] {
  const rooms = blocks.filter((b) => b.kind === "suggested").map(drawn);
  return blocks.filter((b) => b.kind !== "suggested" && !(b.kind === "planned" && rooms.some((r) => overlaps(r, drawn(b)))));
}

function Block({ block, x, width }: { block: WeekGridBlock; x: number; width: number }) {
  const { from, to } = drawn(block);
  const height = to - from;
  // Only the lines that fit in the block's height. Screen readers have the block's label.
  const lines = (block.inside ?? []).filter((_, k) => PAD + LINE * (k + 1) <= height);
  const drawing = (
    <>
      <rect
        data-testid={block.testId}
        data-kind={block.kind}
        role="img"
        aria-label={block.label}
        x={x}
        y={from}
        width={width}
        height={height}
        rx={7}
        className={fills[block.kind]}
        strokeWidth={block.kind === "planned" ? 1 : 0}
      >
        <title>{block.label}</title>
      </rect>
      {lines.length > 0 ? (
        <svg aria-hidden="true" data-inside={block.kind} x={x} y={from} width={width} height={height} className="pointer-events-none">
          {lines.map((line, k) => (
            <text key={k} x={7} y={PAD + LINE * (k + 1) - 3} className={`text-xs ${words[block.kind]}`}>
              {line}
            </text>
          ))}
        </svg>
      ) : null}
    </>
  );
  return block.href ? (
    <Link href={block.href} aria-label={block.label} data-href-kind={block.kind} className="cursor-pointer">
      {drawing}
    </Link>
  ) : (
    <g>{drawing}</g>
  );
}

export function WeekGrid({
  columns,
  hours,
  legend,
  legendAside,
  label,
  testId,
}: {
  columns: readonly WeekGridColumn[];
  /** Hour labels at their share of the column's height. */
  hours: readonly { label: string; at: number }[];
  legend: readonly { kind: WeekGridKind; text: string }[];
  /** Beside the legend, on its right: the "sample data" label. */
  legendAside?: ReactNode;
  /** What a screen reader says for the whole grid. */
  label: string;
  testId?: string;
}) {
  const n = Math.max(columns.length, 1);
  const columnWidth = (WIDTH - AXIS - RIGHT - GAP * (n - 1)) / n;
  const x = (i: number) => AXIS + i * (columnWidth + GAP);
  const y = (share: number) => HEADER + share * BODY;
  const height = HEADER + BODY + BOTTOM;

  return (
    <div data-testid={testId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul aria-label="Legend" className="flex flex-wrap gap-x-5.5 gap-y-2.5 text-tag text-secondary">
          {legend.map((item) => (
            <li key={item.kind} className="flex items-center gap-2">
              <span aria-hidden="true" className={`inline-block size-4 rounded border ${swatches[item.kind]}`} />
              {item.text}
            </li>
          ))}
        </ul>
        {legendAside}
      </div>
      <div className="overflow-x-auto rounded-card border border-border">
        <svg role="group" aria-label={label} viewBox={`0 0 ${WIDTH} ${height}`} className="block h-auto w-full min-w-190">
          <g aria-hidden="true">
            {hours.map((hour) => (
              <text key={hour.label} x={AXIS - 10} y={y(hour.at)} textAnchor="end" dominantBaseline="middle" className="fill-ink-label text-xs">
                {hour.label}
              </text>
            ))}
            {columns.map((column, i) => (
              <g key={column.key}>
                <rect x={x(i)} y={HEADER} width={columnWidth} height={BODY} rx={10} className="fill-background stroke-divider" strokeWidth={1} />
                {hours.map((hour) => (
                  <line key={hour.label} x1={x(i)} x2={x(i) + columnWidth} y1={y(hour.at)} y2={y(hour.at)} className="stroke-grid-line" strokeWidth={1} />
                ))}
              </g>
            ))}
          </g>
          {columns.map((column, i) => (
            <g key={column.key} data-testid={column.testId}>
              <text x={x(i) + columnWidth / 2} y={HEADER / 2} textAnchor="middle" dominantBaseline="middle" className={`text-sm ${column.current ? "fill-accent font-semibold" : "fill-secondary"}`}>
                {column.heading}
              </text>
              {underSuggested(column.blocks).map((block) => (
                <Block key={block.key} block={block} x={x(i) + INSET} width={columnWidth - INSET * 2} />
              ))}
              {/* The suggested slot over everything else in the column, so it stays whole. */}
              {column.blocks
                .filter((block) => block.kind === "suggested")
                .map((block) => (
                  <Block key={block.key} block={block} x={x(i) + INSET} width={columnWidth - INSET * 2} />
                ))}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
